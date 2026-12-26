// Background jobs that run on a timer inside the same process:
//   - one reminder when a customer has not replied, then a hand-off to the ops desk
//   - re-sending TMS writes whose result we never learned
import { isDeepStrictEqual } from 'node:util';
import { forTheCourier } from './agent/courier.ts';
import { withDeadline, withLock, type Ctx } from './app.ts';
import type { Conversation } from './types.ts';
import { closeForNewerChat, sendReminder, settledInTms } from './agent/contact.ts';
import { refused, resumeTurn, settle } from './agent/outcome.ts';
import { closeOptedOut, optOut, stopTheOthers } from './agent/stop.ts';
import { handoffSilent, seeTakeover, turnFor } from './agent/turn.ts';
import { addEvent, getConversation, getShipment, isGuessedOptOut, isOptedOut, recordOptOut, saveConversation } from './agent/store.ts';
import {
  lookBeforeReminder,
  isSilent,
  stillUnanswered,
  timeIsOver,
  unknownWrites,
  writeOutcome,
  type OutboxRow,
  type WritePayload,
} from './writeback/outbox.ts';
import { log } from './log.ts';

const WAITING = ['AWAITING_REPLY', 'COLLECTING', 'AWAITING_CONFIRM'];
const WAITING_STATES = `('${WAITING.join("', '")}')`;
/** A STOP that the TMS has not taken for this long goes on the desk's list. */
const STUCK_MS = 2 * 3600_000;

type Row = { id: string };

/**
 * The no-reply rule from the client: one reminder, then it goes to the desk. We do not spam.
 * "Silent" means that nobody has written for the configured time. Also when the last word is the customer's: "let me think", "take your
 * time", "ok" gets no answer, and waiting for us to speak would lose that chat for good.
 */
export async function reminderTick(ctx: Ctx): Promise<{ reminders: number; handoffs: number }> {
  const now = ctx.now().getTime();
  const remindBefore = new Date(now - ctx.config.reminderAfterSec * 1000).toISOString();
  const handoffBefore = new Date(now - ctx.config.handoffAfterSec * 1000).toISOString();
  // A message being handled right now is not in the database yet, so a locked conversation is not silent.
  const busy = (id: string) => ctx.locks.has('conv:' + id);
  // A restart in the middle of a yes loses the turn, and the chat looks silent. The write it left is the yes: the retry job goes on with it.
  const silent = `MAX(last_agent_at, COALESCE(last_customer_at, '')) < ?
    AND NOT EXISTS (SELECT 1 FROM outbox o WHERE o.shipment_id = conversations.shipment_id AND o.status IN ('pending', 'unknown'))`;

  const toRemind = (id: string | null = null) =>
    ctx.db
      .all<Row>(
        `SELECT id FROM conversations WHERE state IN ${WAITING_STATES} AND human = 0 AND reminder_count = 0 AND ${silent} AND id = COALESCE(?, id) LIMIT 200`,
        remindBefore,
        id,
      )
      .filter((r) => !busy(r.id));
  let reminders = 0;
  const silentTms = new Set<string>(); // asked once in this pass and got nothing: the other customers of that key do not wait for it again
  for (const { id } of toRemind()) {
    const conv = getConversation(ctx, id)!;
    if (closeForNewerChat(ctx, conv)) continue;
    const ship = getShipment(ctx, conv.shipment_id)!;
    // The desk may have settled it by phone, in the TMS itself. "Which day should we come?" would then only confuse. When the TMS
    // does not say, we remind as planned. Not on a tester's key: each call there is one less for their test.
    if (conv.source !== 'eval' && !silentTms.has(ship.tenant_id) && !isOptedOut(ctx, ship, conv.source)) {
      const { plan, stopped, silent: noAnswer } = await lookBeforeReminder(ctx, ship);
      if (noAnswer) silentTms.add(ship.tenant_id);
      if (!toRemind(id).length) continue; // they have written meanwhile, or somebody took the chat over
      if (stopped) {
        recordOptOut(ctx, ship, conv.source); // said to somebody else, and it binds us too: sendReminder closes the chat
        stopTheOthers(ctx, conv, ship);
      } else if (plan) {
        settledInTms(ctx, conv, plan);
        continue;
      }
    }
    sendReminder(ctx, conv);
    reminders++;
  }

  const toHandOff = ctx.db
    .all<Row>(
      `SELECT id FROM conversations WHERE state IN ${WAITING_STATES} AND human = 0 AND reminder_count >= 1 AND ${silent} LIMIT 200`,
      handoffBefore,
    )
    .filter((r) => !busy(r.id));
  let handoffs = 0;
  for (const r of toHandOff) {
    const conv = getConversation(ctx, r.id);
    if (!conv || closeForNewerChat(ctx, conv)) continue;
    handoffSilent(ctx, conv, 'no_reply');
    handoffs++;
  }
  return { reminders, handoffs };
}

/**
 * At a start: a customer's message that the last run saved and never answered. We cannot know how far it got, so nobody guesses: the desk
 * gets the chat. One whose write is still open is left to the retry job, which ends it with an answer.
 */
export function leftUnanswered(ctx: Ctx): number {
  const rows = ctx.db.all<{ id: string }>(
    `SELECT c.id FROM conversations c WHERE c.state IN ('AWAITING_REPLY', 'COLLECTING', 'AWAITING_CONFIRM') AND c.human = 0
        AND (SELECT sender FROM messages WHERE conversation_id = c.id ORDER BY id DESC LIMIT 1) = 'customer'
        AND NOT EXISTS (SELECT 1 FROM outbox WHERE shipment_id = c.shipment_id AND status IN ('pending', 'unknown'))`,
  );
  for (const r of rows) handoffSilent(ctx, getConversation(ctx, r.id)!, 'restart_unanswered');
  if (rows.length) log('warn', 'chats left without an answer by the last run', { chats: rows.length });
  return rows.length;
}

/** Finishes writes left in "unknown" or "pending" (for example after a restart mid-write). Same key, so no double booking. */
export async function retryUnknownWrites(ctx: Ctx): Promise<number> {
  let done = 0;
  const tried = new Set<number>();
  // A retry holds the chat's lock. A customer who writes meanwhile ends it at once: the write goes on with its key in a later round.
  // At first it gets half of their time. A write that has waited for a minute gets far more: the TMS may be slow and not down.
  // If it stays silent, it is down for this key, and the key's other rows wait for the next round: each would cost calls to learn the same.
  const down = new Set<string>();
  const pushed = new Set<string>();
  for (;;) {
    // Chosen anew after each one: a key that hangs takes ten seconds a row, and meanwhile a write of our own may have become due.
    const row = unknownWrites(ctx).find((r) => !tried.has(r.id) && !down.has(r.tenant_id));
    if (!row) return done;
    tried.add(row.id);
    // A look and a booking. In the minutes after an outage thirty of these would take every call from the customers who write now.
    // But an hour of steady traffic never leaves room, so one that has waited for five minutes goes all the same, one in each round.
    const waited = ctx.now().getTime() - Date.parse(row.created_at);
    const room = ctx.limiter.hasRoom(row.tenant_id, 2);
    if (!room && (waited < 5 * 60_000 || pushed.has(row.tenant_id))) {
      down.add(row.tenant_id);
      continue;
    }
    if (!room) pushed.add(row.tenant_id);
    const chat = 'conv:' + row.conversation_id;
    // Under the conversation's lock, so a customer message arriving now is not overwritten.
    const patient = waited > 60_000;
    const ms = ctx.config.tmsDeadlineMs * (patient ? 3 : 0.5);
    const hurry = new AbortController();
    const running = withLock(ctx, chat, () => retryOne(withDeadline(ctx, ms, room, hurry.signal), row));
    ctx.hurry.set(chat, hurry);
    const landed = await running.finally(() => ctx.hurry.delete(chat));
    if (landed) done++;
    else if (!hurry.signal.aborted && isSilent(ctx, row.id)) down.add(row.tenant_id);
  }
}

const sent = ({ notes, hours }: { notes?: unknown[]; hours?: unknown }) => ({ notes: notes ?? [], hours });

async function retryOne(ctx: Ctx, row: OutboxRow): Promise<boolean> {
  const ship = getShipment(ctx, row.shipment_id);
  if (!ship) return false;
  const payload = JSON.parse(row.payload) as WritePayload;
  const conv: Conversation | undefined = row.conversation_id ? getConversation(ctx, row.conversation_id) : undefined;
  const ref = conv ?? {
    id: row.conversation_id ?? '',
    shipment_id: ship.id,
    tenant_id: ship.tenant_id,
    trace_id: `${ship.tenant_id.slice(0, 8)}:${ship.ndr_id}`,
    source: 'live' as const,
  };
  // Closed while this job waited for the lock, for example because the customer took their yes back.
  if (!stillUnanswered(ctx, row.id)) return false;
  try {
    // A restart came between a STOP and its turn. The customer still waits for the one confirmation, and the chat is still open.
    if (conv && payload.action === 'opt_out' && conv.state !== 'OPTED_OUT') {
      if (isGuessedOptOut(ctx, ship, conv.source)) {
        await optOut(turnFor(ctx, conv));
        return !stillUnanswered(ctx, row.id);
      }
      // Said about another parcel of this customer, and confirmed there. This chat ends without a word.
      closeOptedOut(turnFor(ctx, conv));
      saveConversation(ctx, conv);
    }
    const r = await writeOutcome(ctx, ref, ship, payload, 'retry');
    // On its way back to the brand, a parcel needs no address and no payment link: that such a write landed is no news.
    const moot = conv?.outcome === 'rto' && (payload.action === 'address' || payload.action === 'prepaid');
    // Also when the chat is finished: then the desk has saved something else since, and the customer still waits for this answer.
    if (conv && conv.state !== 'OPTED_OUT' && payload.action !== 'opt_out' && !moot) {
      const byDesk = row.actor.startsWith('ops:');
      const t = byDesk ? turnFor(ctx, conv) : resumeTurn(turnFor(ctx, conv), payload);
      const flag = conv.flag; // what they asked for after the outcome was saved is still open
      seeTakeover(t);
      // It landed, but its time is over by now: "booked for this morning" helps nobody in the afternoon. The desk has the chat.
      if (r.status === 'applied' && timeIsOver(payload, ctx.now())) handoffSilent(ctx, conv, 'slot_passed_before_confirmed');
      else if (r.status === 'applied') {
        await settle(t, payload);
        // "Ask him to call me first", written while the TMS was silent: the booking went out as it was, so a person passes it on.
        if (payload.action === 'reattempt' && !byDesk && !isDeepStrictEqual(sent(forTheCourier(ctx, conv, payload.slot)), sent(payload)))
          conv.flag ||= 'note';
      } else if (r.status === 'conflict') handoffSilent(ctx, conv, 'outcome_already_recorded');
      // Only after a restart: otherwise the desk got the chat in the turn of the yes. No reminder will bring it to anybody.
      else if (r.status === 'unknown' && !byDesk && WAITING.includes(conv.state)) handoffSilent(ctx, conv, 'write_unconfirmed');
      else if (r.status === 'rejected') {
        t.quiet ||= byDesk; // the customer does not know that the desk tried
        refused(t, payload, r.error);
      }
      conv.flag ||= flag;
      if (r.extraRuns) conv.flag = 'tms_differs';
      saveConversation(ctx, conv);
    }
    // The customer is left in peace all the same. But the TMS does not know it, and only a person can find out why.
    if (conv && payload.action === 'opt_out' && r.status !== 'applied' && !conv.flag && ctx.now().getTime() - Date.parse(row.created_at) > STUCK_MS) {
      addEvent(ctx, conv, 'tms_checked', { action: 'opt_out', result: 'differs', why: 'write' });
      conv.flag = 'tms_differs';
      saveConversation(ctx, conv);
    }
    return r.status === 'applied';
  } catch (err) {
    log('error', 'retry of unknown write failed', { error: err instanceof Error ? err.message : String(err) });
    return false;
  }
}

/** Starts the timers. Returns a function that stops them. */
export function startScheduler(ctx: Ctx, extra: Array<{ everySec: number; run: () => Promise<unknown> | unknown; name: string }> = []): () => void {
  const jobs = [
    { everySec: 15, name: 'reminders', run: () => reminderTick(ctx) },
    { everySec: 30, name: 'retry-writes', run: () => retryUnknownWrites(ctx) },
    ...extra,
  ];
  const timers = jobs.map((job) => {
    let running = false;
    return setInterval(async () => {
      if (running) return; // never overlap a job with itself
      running = true;
      try {
        await job.run();
      } catch (err) {
        log('error', 'background job failed', { job: job.name, error: err instanceof Error ? err.message : String(err) });
      } finally {
        running = false;
      }
    }, job.everySec * 1000);
  });
  return () => timers.forEach(clearInterval);
}

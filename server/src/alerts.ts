// Tells the desk, in its own chat tool, that a chat needs a person: one POST of {"text": "..."} to a webhook the pilot
// sets up (Slack, Google Chat, Mattermost; Discord with /slack at the end of the address).
// Rule 5: the text holds codes and a link to the console. Never a name, a phone, an address, an AWB or a customer's words.
// An alert is a nudge and the desk's list is the record, so an alert that fails is counted and not sent again.
import type { Ctx } from './app.ts';
import { getConversation, getShipment } from './agent/store.ts';
import { throttle } from './http/throttle.ts';
import { log } from './log.ts';

/** Why a person is needed, read from a timeline event. Silence ("no_reply") and the desk's own share only join its list: nobody is waiting. */
function reasonFor(type: string, data: { reason?: unknown; result?: unknown }): string | undefined {
  if (type === 'handoff_to_ops') return ['no_reply', 'kept_for_desk'].includes(String(data.reason)) ? undefined : String(data.reason);
  if (type === 'change_requested_after_resolution' || type === 'wish_after_stop') return type;
  if (type === 'tms_checked' && data.result === 'differs') return 'tms_differs';
  return undefined;
}

/** Brand and reason code come from the TMS. A chat tool reads "<...>" and "@" as links and mentions, so only plain characters go out. */
const plain = (s: string | null) => (s ?? '').replace(/[^\p{L}\p{N} ._&'-]/gu, '').slice(0, 40);

async function post(ctx: Ctx, url: string, text: string): Promise<void> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
    signal: AbortSignal.timeout(5000),
  }).catch(() => null);
  if (res?.ok) {
    ctx.stats.alertsSent++;
    return;
  }
  ctx.stats.alertsFailed++;
  log('warn', 'desk alert not delivered', { status: res?.status ?? 'no answer' }); // the address is a secret and is never logged
}

/** Listens to the timeline. Does nothing unless DESK_ALERT_URL is set. */
export function startDeskAlerts(ctx: Ctx): void {
  const url = ctx.config.deskAlertUrl;
  if (!url) return;
  // Limited twice, like new demo chats: a TMS outage hands over many chats at once, and one chat can ask again and again.
  const inTotal = throttle(ctx, 20);
  const perChat = throttle(ctx, 1);
  ctx.bus.on('update', (m: { conversationId: string; kind: string; type?: string }) => {
    if (m.kind !== 'event' || !m.type) return;
    const event = ctx.db.get<{ data: string }>(
      'SELECT data FROM events WHERE conversation_id = ? AND type = ? ORDER BY id DESC LIMIT 1',
      m.conversationId,
      m.type,
    );
    const why = reasonFor(m.type, JSON.parse(event?.data ?? '{}'));
    const conv = why ? getConversation(ctx, m.conversationId) : undefined;
    if (!why || !conv || conv.source === 'eval') return; // the organisers' test chats are not the desk's work
    if (!inTotal.allowed('all') || !perChat.allowed(conv.id)) {
      ctx.stats.alertsHeldBack++;
      return;
    }
    inTotal.hit('all');
    perChat.hit(conv.id);
    const ship = getShipment(ctx, conv.shipment_id)!;
    const link = ctx.config.publicUrl ? ` ${ctx.config.publicUrl}/console/chat/${conv.id}` : '';
    void post(
      ctx,
      url,
      `NDR desk: a chat needs a person (${why.replaceAll('_', ' ')}). ${plain(ship.brand)}, ${plain(ship.reason_code)}, ${conv.language}.${link}`,
    );
  });
}

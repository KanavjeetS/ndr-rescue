// The simulated phone call: a menu of keys in front of the same engine.
// A key becomes the sentence a customer would type, so the read-back, the yes, the write and STOP are the chat's own.
// This file only decides which keys are offered and what is read out.
//
// There is no "call" in the database. Where the call stands follows from the chat. With each key the browser sends back
// `at`, for example "confirm:17": the step it was in and the newest chat message when we last spoke. If the chat has
// moved on since, the key does nothing and the call reads out where things stand now.
import { withLock, type Ctx } from '../app.ts';
import type { Conversation, Lang, Shipment } from '../types.ts';
import { bookable } from '../nlu/dates.ts';
import { currentQuestion, handle, handleInbound, route } from './engine.ts';
import { standing as whatIsSaved } from './smallTalk.ts';
import { addEvent, brandFor, getConversation, getShipment, isOptedOut, saveConversation } from './store.ts';
import { dateLabel, slotLabel } from './labels.ts';
import { render } from './templates.ts';
import { handoff, turnFor } from './turn.ts';

type Step = 'menu' | 'day' | 'slot' | 'confirm';
type Means = 'deliver' | 'return' | 'person' | 'day' | 'slot' | 'yes' | 'no' | 'stop' | 'repeat' | 'end';
/** `message` is what the key says to the engine. Keys without one only move the call. */
type Option = { key: string; means: Means; text: string; message?: string };

/** What the browser shows and reads aloud. `over`: the call ends after this. */
export type Prompt = { language: Lang; say: string; keys: { key: string; text: string }[]; at: string; over: boolean };

/** The customer's side of the call, in words the rules read without the model (tests/voice.test.ts tries every day and slot). */
const SAID = {
  day: {
    en: (d: string) => `Deliver it ${d}`,
    hinglish: (d: string) => `${d} ko bhej dijiye`,
    hi: (d: string) => `${d} को भेज दीजिए`,
    ta: (d: string) => `${d} அனுப்புங்கள்`,
  },
  return: {
    en: 'Cancel it, return the order',
    hinglish: 'Cancel kar do, wapas le jao',
    hi: 'रद्द कीजिए, वापस ले जाइए',
    ta: 'ரத்து செய்யுங்கள், திருப்பி அனுப்புங்கள்',
  },
  yes: { en: 'Yes, correct', hinglish: 'Haan sahi hai', hi: 'हाँ, सही है', ta: 'ஆம், சரி' },
  no: { en: 'No', hinglish: 'Nahi', hi: 'नहीं', ta: 'இல்லை' },
};

const silenced = (ctx: Ctx, conv: Conversation): boolean =>
  conv.state === 'OPTED_OUT' || isOptedOut(ctx, getShipment(ctx, conv.shipment_id)!, conv.source);
/** An address cannot be keyed in, and a new payment link belongs in writing. Those stay in the chat. */
const onlyInChat = (conv: Conversation): boolean => conv.pending?.action === 'address' || conv.pending?.action === 'prepaid';
const addressOpen = (conv: Conversation, ship: Shipment): boolean => ship.reason_code === 'ADDRESS_ISSUE' && !conv.outcome;

/** What this customer can still decide on the phone. The same brand settings as in the chat. */
function mayDecide(ctx: Ctx, conv: Conversation): { deliver: boolean; return: boolean } {
  const ship = getShipment(ctx, conv.shipment_id)!;
  const allowed = brandFor(ctx, ship, conv.source).allowed_actions;
  const open = !conv.human && conv.state !== 'RESOLVED' && !onlyInChat(conv);
  return {
    deliver: open && allowed.includes('reattempt') && !addressOpen(conv, ship) && bookable(ctx.now()).length > 0,
    return: open && allowed.includes('rto'),
  };
}

/** The step follows from the chat. Only "1 was pressed in the menu" is known to the call alone, so that comes from `wanted`. */
function stepNow(ctx: Ctx, conv: Conversation, wanted = 'menu'): Step {
  const p = conv.pending;
  if (!conv.human && conv.state === 'AWAITING_CONFIRM' && (p?.action === 'reattempt' || p?.action === 'rto')) return 'confirm';
  if (!conv.human && conv.state === 'COLLECTING' && p?.action === 'reattempt' && p.date && !p.slot && slotsOn(ctx, p.date).length) return 'slot';
  return wanted === 'day' && mayDecide(ctx, conv).deliver ? 'day' : 'menu';
}
const slotsOn = (ctx: Ctx, date?: string) => bookable(ctx.now()).find((d) => d.date === date)?.slots ?? [];

function options(ctx: Ctx, conv: Conversation, step: Step): Option[] {
  const lang = conv.language;
  const can = mayDecide(ctx, conv);
  const own: Option[] = [];
  if (step === 'menu') {
    if (can.deliver) own.push({ key: '1', means: 'deliver', text: render('voice_deliver', lang) });
    if (can.return) own.push({ key: '2', means: 'return', text: render('voice_return', lang), message: SAID.return[lang] });
    if (!conv.human) own.push({ key: '3', means: 'person', text: render('voice_person', lang) });
  } else if (step === 'day') {
    bookable(ctx.now()).forEach(({ date }, i) => {
      const [key, label] = [String(i + 1), dateLabel(lang, date, ctx.now())];
      own.push({ key, means: 'day', text: render('voice_day', lang, { date: label, key }), message: SAID.day[lang](label) });
    });
  } else if (step === 'slot') {
    const date = conv.pending?.action === 'reattempt' ? conv.pending.date : undefined;
    slotsOn(ctx, date).forEach((slot, i) => {
      const [key, label] = [String(i + 1), slotLabel(lang, slot)];
      own.push({ key, means: 'slot', text: render('voice_slot', lang, { slot: label, key }), message: label });
    });
  } else {
    own.push({ key: '1', means: 'yes', text: render('voice_yes', lang), message: SAID.yes[lang] });
    own.push({ key: '2', means: 'no', text: render('voice_no', lang), message: SAID.no[lang] });
  }
  return [
    ...own,
    { key: '8', means: 'stop', text: render('voice_stop', lang) },
    { key: '9', means: 'repeat', text: render('voice_repeat', lang) },
    { key: '0', means: 'end', text: render('voice_end', lang) },
  ];
}

/** The sentence in front of the keys: the open question, or why we call. */
function standing(ctx: Ctx, conv: Conversation, step: Step): string {
  const lang = conv.language;
  if (step === 'confirm' || step === 'slot') return questionNow(ctx, conv);
  if (step === 'day') return render('voice_ask_day', lang);
  if (conv.human) return render('voice_team', lang);
  if (conv.state === 'RESOLVED') return questionNow(ctx, conv);
  if (onlyInChat(conv)) return render('voice_open_in_chat', lang);
  return render(addressOpen(conv, getShipment(ctx, conv.shipment_id)!) ? 'voice_why_address' : 'voice_why', lang);
}

function ask(ctx: Ctx, conv: Conversation, step: Step, say = standing(ctx, conv, step)): Prompt {
  const keys = options(ctx, conv, step).map(({ key, text }) => ({ key, text }));
  return { language: conv.language, say, keys, at: `${step}:${newestMessage(ctx, conv.id)}`, over: false };
}
const end = (conv: Conversation, say: string): Prompt => ({ language: conv.language, say, keys: [], at: '', over: true });

/** It rings by itself once, while our reminder is the last word in the chat: nobody has answered it and no person has written since. */
export function ringsByItself(ctx: Ctx, conv: Conversation): boolean {
  if (conv.human || ['RESOLVED', 'CLOSED'].includes(conv.state) || silenced(ctx, conv)) return false;
  const last = ctx.db.get<{ template_key: string | null }>(
    'SELECT template_key FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 1',
    conv.id,
  );
  return (
    last?.template_key === 'reminder' && !ctx.db.get("SELECT 1 AS x FROM events WHERE conversation_id = ? AND type = 'voice_call_offered'", conv.id)
  );
}

/** The phone starts to ring. false: this customer said STOP, so it must not. */
export function placeCall(ctx: Ctx, conv: Conversation): boolean {
  if (silenced(ctx, conv)) return false;
  // Reloading the page while it rings is still the same call.
  const last = ctx.db.get<{ type: string }>(
    "SELECT type FROM events WHERE conversation_id = ? AND type LIKE 'voice_%' ORDER BY id DESC LIMIT 1",
    conv.id,
  );
  if (last?.type !== 'voice_call_placed') addEvent(ctx, conv, 'voice_call_placed', { after_reminder: ringsByItself(ctx, conv) });
  return true;
}

export function notTaken(ctx: Ctx, conv: Conversation, result: 'declined' | 'no_answer'): void {
  addEvent(ctx, conv, 'voice_call_offered', { answered: false, result });
}

export function answerCall(ctx: Ctx, conv: Conversation): Prompt {
  if (silenced(ctx, conv)) return end(conv, '');
  addEvent(ctx, conv, 'voice_call_offered', { answered: true, result: 'answered' });
  const step = stepNow(ctx, conv);
  const hello = render('voice_open', conv.language, { brand: getShipment(ctx, conv.shipment_id)!.brand });
  return ask(ctx, conv, step, `${hello} ${standing(ctx, conv, step)}`);
}

export async function pressKey(ctx: Ctx, conv: Conversation, key: string, at: string): Promise<Prompt> {
  if (silenced(ctx, conv)) return end(conv, '');
  const [wanted, heard] = at.split(':');
  const step = stepNow(ctx, conv, wanted);
  const option = options(ctx, conv, step).find((o) => o.key === key);
  const upToDate = at === `${step}:${newestMessage(ctx, conv.id)}`;
  // STOP, a person and hanging up count at any moment. Every other key answers the sentence it was pressed for.
  if (!upToDate && !['stop', 'person', 'end'].includes(option?.means ?? '')) return ask(ctx, conv, step);

  addEvent(ctx, conv, 'voice_key_pressed', { key, means: option?.means ?? 'not_offered' });
  if (!option) return ask(ctx, conv, step, `${render('voice_not_offered', conv.language)} ${standing(ctx, conv, step)}`);
  if (option.means === 'end') return end(conv, render('voice_bye', conv.language));
  if (option.means === 'repeat') return ask(ctx, conv, step);
  if (option.means === 'deliver') return ask(ctx, conv, 'day');
  if (option.means === 'stop') return end(conv, (await handleInbound(ctx, conv.id, 'STOP')).join(' '));
  if (option.means === 'person') {
    await askForPerson(ctx, conv.id);
    return end(conv, render('voice_team', conv.language));
  }

  const said = await handleKey(ctx, conv.id, option.message!, Number(heard));
  const now = getConversation(ctx, conv.id)!;
  const next = stepNow(ctx, now);
  if (!said) return ask(ctx, now, next);
  if (next !== 'menu') return ask(ctx, now, next, said.join(' '));
  // Back at the menu after a "no". Anything else that is not a next step is the end: booked, returned, or with the team.
  return option.means === 'no' && now.state === 'AWAITING_REPLY'
    ? ask(ctx, now, next, render('voice_unchanged', now.language))
    : end(now, said.join(' '));
}

// ---- the door to the engine ----

/** What the agent would ask or read back right now. The call reads this out, so there is one read-back, not two. */
const questionNow = (ctx: Ctx, conv: Conversation): string => (conv.state === 'RESOLVED' ? whatIsSaved : currentQuestion)(turnFor(ctx, conv));

const newestMessage = (ctx: Ctx, convId: string): number =>
  ctx.db.get<{ id: number | null }>('SELECT MAX(id) AS id FROM messages WHERE conversation_id = ?', convId)?.id ?? 0;

/** A key on the call, as the sentence it stands for. null and nothing done if the chat has moved on since the call last
 *  spoke: a 1 must never confirm something the customer has not heard. Checked under the lock, like the message itself. */
export function handleKey(ctx: Ctx, convId: string, text: string, heard: number): Promise<string[] | null> {
  return withLock(ctx, 'conv:' + convId, async () => (newestMessage(ctx, convId) === heard ? handle(ctx, convId, text) : null));
}

/** Key 3 on the call: a person takes over. */
function askForPerson(ctx: Ctx, convId: string): Promise<string[]> {
  return withLock(ctx, 'conv:' + convId, async () => {
    const t = turnFor(ctx, getConversation(ctx, convId)!);
    if (t.conv.human || ['OPTED_OUT', 'WITH_OPS'].includes(t.conv.state) || isOptedOut(ctx, t.ship, t.conv.source)) return [];
    if (t.conv.state === 'RESOLVED')
      await route(t, { intent: 'person', lang: null, source: 'rules' }); // a saved outcome stays saved
    else handoff(t, 'voice_call_requested_agent');
    saveConversation(ctx, t.conv);
    return t.out;
  });
}

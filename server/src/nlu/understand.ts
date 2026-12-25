// Turns one customer message into an Understanding: rules first, LLM only when the rules are unsure.
import { isOutcome, type DayRef, type Slot, type Topic, type Understanding } from '../types.ts';
import { isComplete } from './confirm.ts';
import { NO_ANSWER_BESIDE, type RuleContext } from './reading.ts';
import { ruleUnderstand } from './rules.ts';
import { HIDDEN, maskForLlm, mayLocateSomeone } from './mask.ts';
import { stillWantsUs } from './optout.ts';
import { tidy } from './tidy.ts';
import type { IntentModel, LlmUsage } from './llm.ts';

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

function dayFromLlm(day: string): DayRef | undefined {
  if (day === 'today') return { kind: 'offset', days: 0 };
  if (day === 'tomorrow') return { kind: 'offset', days: 1 };
  if (day === 'day_after') return { kind: 'offset', days: 2 };
  if (day === 'in_3_days') return { kind: 'offset', days: 3 };
  const wd = WEEKDAYS.indexOf(day);
  return wd >= 0 ? { kind: 'weekday', weekday: wd } : undefined;
}

export type UnderstandResult = {
  u: Understanding;
  /** What the LLM was shown, if it was called. Stored on the timeline as proof of masking. */
  llmSaw?: string;
  usage?: LlmUsage;
};

export async function understand(
  text: string,
  ctx: RuleContext & { customerName: string; lastQuestion: string },
  llm: IntentModel | null,
): Promise<UnderstandResult> {
  const rule = ruleUnderstand(text, ctx);
  // While an address is the subject, any message may hold a piece of it that no pattern recognises. None of them is sent.
  const aboutAddress = ctx.reason === 'ADDRESS_ISSUE' || ctx.pending?.action === 'address';
  if (rule.confident || rule.noLlm || !llm || aboutAddress || mayLocateSomeone(tidy(text))) return { u: rule.u };

  const maskedText = maskForLlm(text, ctx.customerName);
  // Nothing readable is left ("[word] ##", "??"): the model could only guess.
  if (!/[\p{L}\p{Extended_Pictographic}]/u.test(maskedText.replaceAll(HIDDEN, ''))) return { u: rule.u };
  const res = await llm.extract({ maskedText, reason: ctx.reason, state: ctx.state, lastQuestion: ctx.lastQuestion });
  if (!res) return { u: rule.u, llmSaw: maskedText };

  const o = res.output;
  let intent = o.intent as Understanding['intent'];
  // An opt-out that only the model hears is honoured and shown to the desk (engine.ts), but not next to a clear request.
  if (intent === 'opt_out' && stillWantsUs(tidy(text))) intent = 'unclear';
  // The model cannot see address text (it is masked), so it never decides an address outcome.
  if (intent === 'address') intent = 'unclear';
  // After a read-back the model never says yes: only confirm.ts opens the way to a write. What it took for a yes is read back once more.
  const modelYes = intent === 'yes' && isComplete(ctx.pending);
  if (modelYes) intent = 'unclear';
  // The rules heard a no. The model may find a request in the message, but small talk must not cover the no:
  // answering it would leave a read-back standing for the next "ok".
  if (intent === 'talk' && rule.u.intent === 'no') intent = 'no';
  // Talk needs a topic we have an answer for. Without one we steer back to the delivery.
  if (intent === 'talk' && o.topic === 'none') intent = 'off_topic';

  const u: Understanding = {
    intent,
    // Day and slot words found by the rules are exact; the model fills in only what the rules missed.
    day: rule.u.day ?? dayFromLlm(o.day),
    slot: rule.u.slot ?? (o.slot === 'none' ? undefined : (o.slot as Slot)),
    // The model found the request the rules had missed; the question they did see still gets its answer.
    topic:
      intent === 'talk' ? (o.topic as Topic) : isOutcome(intent) && !NO_ANSWER_BESIDE.includes(rule.u.topic ?? 'greeting') ? rule.u.topic : undefined,
    ...(intent === 'unclear' && (modelYes || rule.u.yesHeard) ? { yesHeard: true as const } : {}),
    lang: rule.u.lang ?? null,
    source: 'llm',
  };
  return { u, llmSaw: maskedText, usage: res.usage };
}

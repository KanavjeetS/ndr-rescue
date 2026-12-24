// Turns one timeline event into a sentence a desk agent can read. The raw data stays one click away.
import { ACTION, day, REASON } from '../labels.ts';

const INTENT: Record<string, string> = {
  opt_out: 'stop messaging me', abuse: 'abuse', promise: 'asks for a refund, discount or promise', reschedule: 'wants a day or time', address: 'gives an address',
  prepaid: 'wants to pay online', rto: 'does not want it', yes: 'yes', no: 'no', person: 'wants a person', off_topic: 'something else', unclear: 'not understood',
  talk: 'everyday talk',
};
// What the customer asked, for the questions the agent answers itself (server: nlu/talk.ts).
const TOPIC: Record<string, string> = {
  greeting: 'said hello', thanks: 'said thanks', who: 'asked who is writing', safe: 'asked whether this is genuine', order: 'asked which order this is', amount: 'asked how much to pay',
  status: 'asked where the order is', window: 'asked about delivery hours', product: 'asked about the product', missed: 'said sorry for missing the delivery', later: 'will answer later', upset: 'is unhappy with the delivery',
};
const HANDOFF: Record<string, string> = {
  no_reply: 'no reply after the reminder', unclear: 'the agent could not follow the customer', going_in_circles: 'the same question came up a third time', customer_asked: 'the customer asked for a person',
  voice_call_requested_agent: 'the customer pressed 3 on the call', action_not_allowed: 'the brand does not allow this outcome', no_bookable_date: 'no date can be booked',
  outcome_already_recorded: 'another outcome is already recorded', write_rejected: 'the TMS refused the write', write_unconfirmed: 'the TMS has not confirmed the write yet, it is retried on its own',
  changed_mind_before_answer: 'the customer changed their mind before the TMS answered. Check the shipment before you record anything',
};
const PROBLEM: Record<string, string> = { sunday: 'no Sunday deliveries', too_far: 'more than 3 days ahead', past: 'in the past', slot_passed: 'that slot is over today' };
const when = (d: any) => (d.date ? ` for ${day(d.date)}, ${d.slot}` : '');
const who = (actor: unknown) => (String(actor).startsWith('ops:') ? String(actor).slice(4) : actor === 'retry' ? 'the retry job' : 'the agent');

export function describe(type: string, d: any): { text: string; tone?: 'green' | 'yellow' | 'pink' } {
  switch (type) {
    case 'ndr_received': return { text: `Courier reported a failed delivery${d.reason ? `: ${(REASON[d.reason] ?? d.reason).toLowerCase()}` : ''}` };
    case 'message_in': return { text: 'Customer wrote' };
    case 'message_out': return { text: `Agent sent "${String(d.template ?? 'message').replaceAll('_', ' ')}"` };
    case 'ops_message': return { text: 'Desk wrote' };
    case 'suppressed_opted_out': return { text: 'Nothing sent, this customer opted out earlier', tone: 'pink' };
    case 'understood': return { text: `Read as "${INTENT[d.intent] ?? d.intent}" by ${d.source === 'llm' ? 'the language model' : 'the rules'}` };
    case 'date_not_bookable': return { text: `${day(d.requested)} cannot be booked (${PROBLEM[d.problem] ?? d.problem})${d.offered ? `, offered ${day(d.offered)}` : ''}` };
    case 'pincode_rejected': return { text: d.reason === 'not_serviceable' ? 'Pincode is not served, asked for another' : 'Pincode is not valid, asked again' };
    case 'question_answered': return { text: `Customer ${TOPIC[d.topic] ?? 'asked a question'}: the agent answered` };
    case 'attempt_disputed': return { text: 'Customer says nobody came. Noted here; worth a word with the courier', tone: 'yellow' };
    case 'customer_confirmed': return { text: 'Customer said yes', tone: 'green' };
    case 'customer_declined_echo': return { text: 'Customer said no to the read-back, nothing written' };
    case 'tms_write_requested': return { text: `Writing to the TMS: ${(ACTION[d.action] ?? d.action).toLowerCase()}${when(d)}, by ${who(d.actor)}${d.call_first ? '. Note to the courier: call before arrival' : ''}` };
    case 'tms_write_result': return d.status === 'applied' ? { text: 'TMS has it', tone: 'green' } : { text: d.status === 'unknown' ? 'TMS did not answer, will be retried with the same key' : `TMS refused it${d.error ? ` (${d.error})` : ''}`, tone: 'yellow' };
    case 'tms_checked': return d.result === 'ok' ? { text: 'Checked again later: the TMS holds exactly this', tone: 'green' } : { text: `Checked again later: the TMS differs (${d.why === 'bookings' ? `${d.bookings} bookings, we made ${d.expected}` : 'it does not show this write'})`, tone: 'yellow' };
    case 'tms_write_skipped_duplicate': return { text: 'Same write already done, not sent again', tone: 'green' };
    case 'tms_write_cancelled': return { text: 'Customer took it back before the TMS answered, not sent again', tone: 'yellow' };
    case 'tms_write_blocked': return d.reason === 'customer_opted_out' ? { text: 'Not written, the customer has opted out', tone: 'pink' } : { text: `Not written, the shipment already has an outcome (${(ACTION[d.recorded] ?? d.recorded).toLowerCase()})`, tone: 'yellow' };
    case 'resolved': return { text: `Resolved: ${(ACTION[d.outcome] ?? d.outcome).toLowerCase()}`, tone: d.outcome === 'rto' ? 'pink' : 'green' };
    case 'reminder_sent': return { text: 'Sent the one reminder' };
    case 'handoff_to_ops': return { text: `Passed to the desk: ${HANDOFF[d.reason] ?? String(d.reason).replaceAll('_', ' ')}`, tone: 'yellow' };
    case 'human_takeover': return { text: `${d.by} took over, the agent is silent`, tone: 'yellow' };
    case 'handed_back_to_agent': return { text: `${d.by} handed the chat back to the agent` };
    case 'ops_action': return { text: `${d.by} recorded an outcome${d.supersedes ? `, replacing "${(ACTION[d.supersedes] ?? d.supersedes).toLowerCase()}"` : ''}` };
    case 'opted_out': return { text: d.by ? `${d.by} stopped all messages` : 'Customer opted out, all messages stopped', tone: 'pink' };
    case 'closed_politely': return { text: 'Closed politely after abuse, nothing written', tone: 'pink' };
    case 'promise_request_declined': return { text: 'Asked for a refund, discount or promise: declined' };
    case 'change_requested_after_resolution': return { text: 'Customer wants something else after the outcome was saved', tone: 'yellow' };
    case 'voice_call_offered': return { text: d.answered ? `Call answered, customer pressed ${d.digit}` : 'Call declined' };
    case 'pii_revealed': return { text: `${d.by} opened the customer's full details` };
    default: return { text: type.replaceAll('_', ' ') };
  }
}

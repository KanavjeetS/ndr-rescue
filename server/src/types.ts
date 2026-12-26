// Shared types. Kept in one file so the vocabulary of the system is readable in one place.

export type Lang = 'en' | 'hinglish' | 'hi' | 'ta';
export type Slot = 'morning' | 'afternoon' | 'evening';
/** The hours a customer names, on a 24-hour clock: "after 6" is { from: 18 }, "7 to 8" is { from: 19, to: 20 }. */
export type HourWish = { from?: number; to?: number; around?: true };

export type ReasonCode = 'CUSTOMER_NOT_REACHABLE' | 'ADDRESS_ISSUE' | 'FUTURE_DELIVERY_REQUESTED' | 'CUSTOMER_REFUSED' | 'COD_NOT_READY';

/** The four outcome writes plus opt-out. Exactly the write endpoints the TMS exposes. */
export type Action = 'reattempt' | 'address' | 'prepaid' | 'rto' | 'opt_out';

/** One NDR as the TMS gives it, flattened. */
export type Ndr = {
  ndr_id: string;
  awb: string;
  brand: string;
  reason_code: ReasonCode | string;
  courier_remark: string;
  attempt_no: number;
  attempted_at: string;
  payment_mode: string;
  cod_amount: number;
  customer_name: string;
  customer_phone: string;
  preferred_language: string | null;
  line1: string;
  city: string;
  pincode: string;
  item_name: string;
};

export type ConvState =
  | 'AWAITING_REPLY' // opener sent, nothing actionable yet
  | 'COLLECTING' // we asked for a missing detail (slot, pincode, landmark, ...)
  | 'AWAITING_CONFIRM' // we echoed an outcome and wait for yes / no
  | 'RESOLVED' // outcome written to the TMS
  | 'CLOSED' // closed politely (abuse); no write
  | 'OPTED_OUT' // customer said STOP
  | 'WITH_OPS'; // handed to the ops desk (no reply, unclear twice, or failed write)

/**
 * A delivery time named beside an address or a payment wish. `read`: it was part of the read-back, so the same yes covers it.
 * `waits`: it was open before the address came up. It is not read back until the address is saved or dropped.
 */
export type Visit = { date?: string; slot?: Slot; read?: true; waits?: true; told?: true };

/** What we are about to write, held until the customer confirms it. */
export type Pending =
  // `refused` is the date and slot they just said no to. If they then name only a new time, the day still stands.
  // `notSlots`: "Thursday, but not in the morning". We do not ask for the morning again. `notDay`: "nobody will be home" about the day we read back.
  // `hours`: they named an hour inside the slot and have been told that we cannot fix one.
  | { action: 'reattempt'; date?: string; slot?: Slot; hours?: HourWish; notSlots?: Slot[]; notDay?: string; refused?: { date: string; slot: Slot } }
  | {
      action: 'address';
      line1?: string;
      landmark?: string;
      pincode?: string;
      awaiting?: AddressPart;
      pinChecked?: boolean;
      /** Parts the customer called wrong or tried to correct. The order's own value is not used for these again. */
      wrong?: AddressPart[];
      also?: Visit;
      /** They told us that there is no landmark. We do not ask for one again. */
      noLandmark?: true;
      /** "Only the pincode is wrong": the house line on the order stands, also when the new pincode is of another city. */
      rest?: true;
      /** The landmark is a name that stood alone, so it may be the area: "Kothrud". */
      lone?: true;
      /** What we read back and they said "no" to. "The landmark is wrong", said next, changes that piece of it. */
      dropped?: { line1?: string; landmark?: string; pincode?: string };
      /** The house line they called wrong. "18" after "the house number is wrong" goes into it, and the street stays. */
      oldLine?: string;
    }
  | { action: 'prepaid'; also?: Visit }
  // `before`: what was open when we understood that they want to send it back. A "no" goes back to it.
  // `notOrdered`: "I never ordered this". The brand reads it as the reason of the return.
  // `theirWish`: "send it back" were their own words, so "yes, send it" can only mean that.
  // `insists`: they said "I don't want it" to "deliver or return?" as well.
  | { action: 'rto'; before?: Pending; notOrdered?: true; theirWish?: true; insists?: true };

export type Shipment = Ndr & {
  id: number;
  tenant_id: string;
  landmark: string | null;
  received_at: string;
};

export type Conversation = {
  id: string;
  shipment_id: number;
  tenant_id: string;
  source: 'eval' | 'live' | 'demo';
  state: ConvState;
  language: Lang;
  pending: Pending | null;
  unclear_count: number;
  reminder_count: number;
  human: boolean;
  /** Who at the desk has the chat, by the name they signed in with. Null while the agent has it. */
  owner: string | null;
  /** The chat is finished, but the customer has asked for something since. The desk sees it under "Needs a person". */
  flag: '' | 'wrote_again' | 'paid' | 'wish_after_stop' | 'stopped_elsewhere' | 'complaint' | 'note' | 'quiet' | 'tms_differs' | 'pincode_region';
  outcome: string | null;
  chat_token: string;
  trace_id: string;
  opened_at: string;
  last_customer_at: string | null;
  last_agent_at: string | null;
  resolved_at: string | null;
};

export type DayRef =
  | { kind: 'offset'; days: number } // today = 0, tomorrow = 1, ...
  | { kind: 'weekday'; weekday: number; next?: true } // 0 = Sunday ... 6 = Saturday; next: "next Monday", never today
  | { kind: 'date'; iso: string }; // an explicit calendar date

export type Intent =
  | 'opt_out'
  | 'abuse'
  | 'promise'
  | 'reschedule'
  | 'address'
  | 'prepaid'
  | 'rto'
  | 'yes'
  | 'no'
  | 'off_topic'
  | 'person' // asks to talk to a human
  | 'talk' // a greeting, a thank-you, a question about the order: answered, nothing written
  | 'unclear';

/** What everyday talk is about. Each topic has one answer in `agent/templates.ts`. */
export const TOPICS = [
  'greeting',
  'thanks',
  'who',
  'safe',
  'order',
  'amount',
  'status',
  'window',
  'product',
  'not_attempted',
  'missed',
  'later',
  'upset',
  'explain',
  'why',
  'limits',
  'door_pay',
  'charges',
  'price',
  'link',
  'paid',
  'receiver',
  'note',
  'change',
  'return_cost',
  'relative',
  'complaint',
  'rider',
  'pickup',
  'keep',
  'wrong_person',
  'received',
  'nudge',
  'no_cash',
  'location',
] as const;
/** Heard by the rules only. The model is not told of them: its list stays short, and for these the phrase itself is what counts. */
export const RULE_TOPICS = [
  'secret',
  'ill',
  'doubt',
  'reason',
  'today',
  'sure',
  'if_not',
  'apps',
  'chat',
  'quality',
  'away',
  'other_day',
  'pay_how',
  'how_to_stop',
  'other_order',
] as const;
export type Topic = (typeof TOPICS)[number] | (typeof RULE_TOPICS)[number];

/** The four outcomes that end in a write. */
export const isOutcome = (i: Intent): boolean => i === 'reschedule' || i === 'address' || i === 'prepaid' || i === 'rto';

export type AddressPart = 'line1' | 'landmark' | 'pincode';

export type ParsedAddress = {
  line1?: string;
  landmark?: string;
  pincode?: string;
  pincodeCandidate?: string;
  /** Named as wrong ("the house number is wrong"), or corrected in a sentence we cannot read. We ask for that part. */
  wrong?: AddressPart;
  /** "We moved": nothing on the order can be trusted any more. */
  moved?: true;
  /** "There is no landmark here." */
  noLandmark?: true;
  /** The landmark is a name that stood alone. */
  lone?: true;
  /** Only the area so far, "Lakshmi Nagar". The house number is still to come and goes in front of it. */
  area?: string;
  /** "Only the pincode is wrong", "rest is same": the house line on the order stands, and we ask for no landmark either. */
  rest?: true;
};

export type Understanding = {
  intent: Intent;
  day?: DayRef;
  slot?: Slot;
  /** With a day or slot: it is said against the open address or payment ("no, cash. Come tomorrow"), so it replaces it. */
  instead?: true;
  /** Beside a yes, an address or a time: they also want to pay online. It comes up once this one is saved. */
  pay?: true;
  /** "Ok Thursday, but not in the morning": what they speak against in the time that stands open. The rest of it stays. */
  not?: { day: boolean; slots: Slot[] };
  /** The customer said any time is fine, so we pick the first open slot and echo it. */
  anySlot?: boolean;
  address?: ParsedAddress;
  /** With intent `talk`: what it is about. With an outcome: what they asked or said beside it ("how much is it? come tomorrow"). */
  topic?: Topic;
  /** "Only the address, the day later": the delivery time that was read back beside it goes. */
  noVisit?: true;
  /** Beside a yes: they ask for a discount or their money as well. The outcome is saved, and we say no to the rest. */
  money?: true;
  /** After a read-back: a yes was in it, but not all of the rest could be read. We say so and ask once more. */
  yesHeard?: true;
  /** "Bhej do" after "shall we send it back?": to them or back to the brand. We ask which. */
  either?: true;
  /** It ends or opens like a question. After the booking, "tomorrow evening, right?" gets an answer and "see you tomorrow evening" does not. */
  asks?: true;
  /** null when the message carries no language signal (a bare STOP, a number, "ok"). */
  lang: Lang | null;
  source: 'rules' | 'llm';
};

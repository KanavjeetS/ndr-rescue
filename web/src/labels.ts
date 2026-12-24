// The words the screens use for the codes the server uses. One name per thing, on every screen.
export const REASON: Record<string, string> = {
  CUSTOMER_NOT_REACHABLE: 'Not reachable',
  ADDRESS_ISSUE: 'Address problem',
  COD_NOT_READY: 'Cash not ready',
  CUSTOMER_REFUSED: 'Refused',
  FUTURE_DELIVERY_REQUESTED: 'Asked for later',
};
export const LANGUAGE: Record<string, string> = { en: 'English', hinglish: 'Hinglish', hi: 'Hindi', ta: 'Tamil' };
export const ACTION: Record<string, string> = {
  reattempt: 'Re-attempt booked',
  address: 'Address corrected',
  prepaid: 'Switched to online payment',
  rto: 'Returning to the brand',
  opt_out: 'Messages stopped',
};
export const STATE: Record<string, string> = {
  AWAITING_REPLY: 'Waiting for a reply',
  COLLECTING: 'Collecting details',
  AWAITING_CONFIRM: 'Waiting for a yes',
  WITH_OPS: 'Needs a person',
  RESOLVED: 'Resolved',
  OPTED_OUT: 'Opted out',
  CLOSED: 'Closed',
};

/** The five groups every chat falls into, in the order a delivery moves through them. The server counts them (metrics.ts, STAGE). */
export const STAGE: [key: string, name: string][] = [
  ['open', 'Agent is talking'], ['desk', 'Needs a person'], ['rescued', 'Rescued'], ['returning', 'Going back'], ['stopped', 'Stopped or closed'],
];

/** One status per chat, with the waybill colour that goes with it. */
export function statusOf(c: { state: string; outcome: string | null; human: boolean | number; flag?: string }): { text: string; tone: 'white' | 'green' | 'yellow' | 'pink' } {
  if (c.state === 'OPTED_OUT' || c.state === 'CLOSED') return { text: STATE[c.state], tone: 'pink' };
  if (c.flag) return { text: c.flag === 'tms_differs' ? 'TMS differs' : 'Wrote again', tone: 'yellow' };
  if (c.state === 'RESOLVED') return { text: ACTION[c.outcome ?? ''] ?? STATE.RESOLVED, tone: c.outcome === 'rto' ? 'pink' : 'green' };
  if (c.human) return { text: 'With a person', tone: 'yellow' };
  if (c.state === 'WITH_OPS') return { text: STATE.WITH_OPS, tone: 'yellow' };
  return { text: STATE[c.state] ?? c.state, tone: 'white' };
}

export const rupees = (n: number) => '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: n < 100 ? 2 : 0 });
export const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
/** A calendar date such as 2026-12-25, which has no time zone: "Fri, 25 Dec". */
export const day = (iso: string) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
export function ago(iso: string | null): string {
  if (!iso) return '';
  const min = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} h ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}
export const minutes = (n: number | null) => (n === null ? 'none yet' : n < 60 ? `${n} min` : `${(n / 60).toFixed(1)} h`);

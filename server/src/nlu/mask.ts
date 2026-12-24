// PII masking for anything that leaves our process: LLM prompts and logs.
// Legal constraint from the client: no customer phone numbers or addresses in third-party AI logs.
//
// Two layers:
//   1. maskForLlm() removes every digit run, the customer's name and any email.
//   2. looksLikeAddress() marks messages that contain address text. Those are never sent
//      to the LLM at all; the address is parsed locally by address.ts.

const ADDRESS_WORDS =
  /\b(flat|house|plot|h\.?\s?no|door\s?no|street|road|nagar|colony|apartments?|society|sector|lane|cross|floor|block|tower|building|bldg|villa|pin\s?code|pincode|pin|landmark|address|gali|mohalla|makaan|makan)\b/i;
const ADDRESS_WORDS_NATIVE = /(पता|पिनकोड|पिन कोड|मकान|गली|मोहल्ला|முகவரி|பின்கோடு|வீடு|தெரு)/;
const EXPLICIT_ADDRESS = /\b(address|pin\s?code|pincode|landmark)\b|पता|पिनकोड|முகவரி|பின்கோடு/i;

/** True when the text contains a word that only shows up in addresses (flat, sector, pincode, ...). */
export function hasAddressWord(text: string): boolean {
  return ADDRESS_WORDS.test(text) || ADDRESS_WORDS_NATIVE.test(text);
}

/** True when the text carries address content: an address word plus a number, or an explicit address word. */
export function looksLikeAddress(text: string): boolean {
  const hasWord = ADDRESS_WORDS.test(text) || ADDRESS_WORDS_NATIVE.test(text);
  if (!hasWord) return /(?<!\d)\d{6}(?!\d)/.test(text) && text.includes(',');
  return /\d/.test(text) || EXPLICIT_ADDRESS.test(text);
}

/** The only form of customer text the LLM is ever shown. */
export function maskForLlm(text: string, customerName = ''): string {
  let out = text.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[EMAIL]');
  for (const part of customerName.split(/\s+/).filter((p) => p.length >= 3)) {
    out = out.replace(new RegExp(part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '[NAME]');
  }
  // Every digit run goes, in every script: phones, pincodes, house numbers, amounts.
  out = out.replace(/[\d\u0966-\u096F\u0BE6-\u0BEF]+/g, '#');
  return out.slice(0, 500);
}

/** For the ops console: show the shape of a value without the value. */
export function maskPhone(phone: string): string {
  return phone.length >= 4 ? '•'.repeat(phone.length - 2) + phone.slice(-2) : '••••';
}

export function maskName(name: string): string {
  return name
    .split(/\s+/)
    .map((p) => (p ? p[0] + '•'.repeat(Math.max(1, p.length - 1)) : ''))
    .join(' ');
}

export function maskAddress(line: string): string {
  return line ? line.replace(/[^\s,]/g, '•') : '';
}

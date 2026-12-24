// The Groq call: what is sent, and that every kind of failure falls back to the rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GroqIntentModel } from '../server/src/nlu/llm.ts';
import { setLogSink } from '../server/src/log.ts';

const INPUT = { maskedText: '[NAME] ko ## tareekh ko', reason: 'CUSTOMER_UNAVAILABLE', state: 'AWAITING_REPLY', lastQuestion: 'When should we come?' };
const LABEL = { intent: 'reschedule', topic: 'none', day: 'tomorrow', slot: 'evening', language: 'hinglish' };
const answer = (content: string) => Response.json({ choices: [{ message: { content } }], usage: { prompt_tokens: 700, completion_tokens: 60 } });
const model = (reply: typeof fetch, timeoutMs = 1000) => new GroqIntentModel('test-key', 'test-model', timeoutMs, reply);

test('Groq: the message goes as data under a strict schema, and the label comes back', async () => {
  let sent: any;
  const res = await model(async (url, init) => {
    assert.equal(String(url), 'https://api.groq.com/openai/v1/chat/completions');
    sent = JSON.parse(String(init!.body));
    return answer(JSON.stringify(LABEL));
  }).extract(INPUT);
  assert.deepEqual(res!.output, LABEL);
  assert.equal(res!.usage.inputTokens, 700);
  assert.equal(sent.response_format.json_schema.strict, true);
  assert.equal(sent.response_format.json_schema.schema.additionalProperties, false);
  assert.match(sent.messages[1].content, /\[NAME\] ko ## tareekh ko/);
  assert.doesNotMatch(sent.messages[0].content, /tareekh/); // the customer's words never reach the instructions
});

test('Groq: a refusal, a bad label, broken JSON, no network or a slow answer all mean "use the rules"', async () => {
  const lines: string[] = [];
  setLogSink((l) => lines.push(l));
  // The timer stands for the open connection of a real call: without it Node sees nothing to wait for and stops early.
  const slow: typeof fetch = (_u, init) =>
    new Promise((_ok, no) => {
      const open = setTimeout(() => undefined, 5000);
      init!.signal!.addEventListener('abort', () => { clearTimeout(open); no(init!.signal!.reason); });
    });
  const failures: [string, IntentReply][] = [
    ['used up', async () => new Response('{}', { status: 429 })],
    ['wrong key', async () => new Response('{}', { status: 401 })],
    ['unknown intent', async () => answer(JSON.stringify({ ...LABEL, intent: 'give_refund' }))],
    ['broken JSON that quotes the customer', async () => answer('secret words of the customer')],
    ['no network', async () => { throw new TypeError('fetch failed'); }],
    ['slow', slow],
  ];
  for (const [name, reply] of failures) assert.equal(await model(reply, 50).extract(INPUT), null, name);
  assert.equal(lines.length, failures.length, 'each failure is logged once');
  assert.doesNotMatch(lines.join(), /secret words|test-key|tareekh/);
});

type IntentReply = typeof fetch;

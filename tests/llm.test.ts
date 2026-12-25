// The model: what it is shown (everyday words and nothing else), what is sent to Groq, and that every kind of failure
// falls back to the rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GroqIntentModel } from '../server/src/nlu/llm.ts';
import { maskForLlm } from '../server/src/nlu/mask.ts';
import { VOCABULARY } from '../server/src/nlu/vocabulary.ts';
import { setLogSink } from '../server/src/log.ts';
import { TOPICS } from '../server/src/types.ts';
import { FakeLlm, rig } from './helpers.ts';

const INPUT = {
  maskedText: '[word] ko ## tareekh ko',
  reason: 'CUSTOMER_UNAVAILABLE',
  state: 'AWAITING_REPLY',
  lastQuestion: 'When should we come?',
};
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
  assert.match(sent.messages[1].content, /\[word\] ko ## tareekh ko/);
  assert.doesNotMatch(sent.messages[0].content, /tareekh/); // the customer's words never reach the instructions
  // The schema offers every topic we have an answer for. Unexplained, the model could only guess what "limits" means.
  const explained = sent.messages[0].content.split('topic: only with')[1];
  assert.deepEqual(
    TOPICS.filter((topic) => topic !== 'note' && !new RegExp(`\\b${topic}\\b`).test(explained)),
    [],
  );
});

test('Groq: a refusal, a bad label, broken JSON, no network or a slow answer all mean "use the rules"', async () => {
  const lines: string[] = [];
  setLogSink((l) => lines.push(l));
  // The timer stands for the open connection of a real call: without it Node sees nothing to wait for and stops early.
  const slow: typeof fetch = (_u, init) =>
    new Promise((_ok, no) => {
      const open = setTimeout(() => undefined, 5000);
      init!.signal!.addEventListener('abort', () => {
        clearTimeout(open);
        no(init!.signal!.reason);
      });
    });
  const failures: [string, IntentReply][] = [
    ['used up', async () => new Response('{}', { status: 429 })],
    ['wrong key', async () => new Response('{}', { status: 401 })],
    ['unknown intent', async () => answer(JSON.stringify({ ...LABEL, intent: 'give_refund' }))],
    ['broken JSON that quotes the customer', async () => answer('secret words of the customer')],
    [
      'no network',
      async () => {
        throw new TypeError('fetch failed');
      },
    ],
    ['slow', slow],
  ];
  for (const [name, reply] of failures) assert.equal(await model(reply, 50).extract(INPUT), null, name);
  assert.equal(lines.length, failures.length, 'each failure is logged once');
  assert.doesNotMatch(lines.join(), /secret words|test-key|tareekh/);
});

type IntentReply = typeof fetch;

// ---- rule 5: what the model is shown ----

test('masking: a name, a handle, a place or a number in words never passes, in any script or spelling', () => {
  const cases: [string, string][] = [
    ['Suresh Yadav this time, my wife ordered', '[word] this time, my wife ordered'],
    ['mera naam suresh yadav hai', 'mera naam [word] hai'],
    ['मेरे पति राजेश वर्मा से पूछ लीजिए', 'मेरे पति [word] से पूछ लीजिए'],
    ['என் கணவர் செந்தில்குமார் வாங்கினார்', 'என் கணவர் [word]'],
    ['id hai suresh.yadav@ybl', 'id hai [word]'],
    ['write to priya.sharma@gmail.com', '[word] to [word]'],
    ['main abhi indiranagar me hu', 'main abhi [word] me hu'],
    ['நான் இப்போ மயிலாப்பூர்ல இருக்கேன்', 'நான் இப்போ [word] இருக்கேன்'],
    ['my number is nine eight seven six five', 'my number is [word]'],
    ['number is nine8seven6five', 'number is [word]#[word]#[word]'],
    ['मेरा नंबर नौ आठ सात छह है', 'मेरा नंबर [word] है'],
    ['my number is ９８７６５ ৯৮৭৬', 'my number is ##### ####'],
    ['my pan is ABCDE1234F', 'my [word] is [word]####[word]'],
  ];
  for (const [text, shown] of cases) assert.equal(maskForLlm(text), shown);
  // The customer's own name goes even when it is an everyday word, and so it does in the other script.
  assert.equal(maskForLlm('i am Will Rao, bring it', 'Will Rao'), 'i am [word], bring it');
  assert.equal(maskForLlm('गलत नंबर है, मैं आशा नहीं हूँ', 'Asha Rao'), 'गलत नंबर है, मैं [word] नहीं हूँ');
});

test('masking: the vocabulary holds no common name, place or number word', () => {
  const mustStayOut =
    `aarti ajay akash ali amit anand anil anita anjali anna arjun arun asha ashok bala deepa deepak devi divya ganesh geeta gupta hari jain jyoti kamal karan khan khushi kiran krishna kumar kumari lakshmi lal lucky mala mani manoj maya
    meena meera mohan murugan neha nisha pooja prem priya raj raja rajesh ram rani ravi rekha rohit sagar sandhya sanjay shah shanti sharma shiv singh sita sona soni sunil sunita sunny suresh tara uma usha varma vijay yadav
    andheri bangalore bengaluru chennai delhi indiranagar koramangala mumbai nagar pune whitefield temple mandir masjid church hospital
    आशा किरण ज्योति खुशी सोना राम मीरा गीता रवि राज सुरेश लक्ष्मी शर्मा यादव कुमार देवी लाल मणि மணி முருகன் செல்வி லட்சுமி ராஜா ரவி மாலா உமா தேவி சென்னை
    zero one two three four five six seven eight nine ten double triple ek teen char chaar paanch chhe che saat sat aath nau das शून्य एक तीन चार पाँच छह सात आठ नौ दस ஒன்று இரண்டு மூன்று நான்கு ஐந்து ஆறு ஏழு எட்டு ஒன்பது பத்து ரெண்டு`.split(
      /\s+/,
    );
  assert.deepEqual(
    mustStayOut.filter((w) => VOCABULARY.has(w)),
    [],
  );
});

test('masking: an ordinary message stays whole, so the model can still tell what it is about', () => {
  for (const t of [
    'Delivery wale ne jhooth bola, maine mana nahi kiya tha! Mujhe chahiye parcel',
    'who said i refused?? nobody even came to my door. i do want it',
    'can i pay half now and half on delivery',
    'भेज दीजिए',
    'पैकेट फटा हुआ था इसलिए नहीं लिया',
    'நான் வேண்டாம்னு சொல்லவே இல்லை. எனக்கு வேணும்',
    'வேண்டாம், இப்பவே ஆன்லைன்ல கட்டிடுறேன், லிங்க் அனுப்புங்க',
    "What's the weather like?",
    'yesss pleaseee',
    '😡😡😡',
  ])
    assert.equal(maskForLlm(t), t);
});

test('the timeline keeps the text the model was shown, and a message with nothing left to read is not sent at all', async () => {
  const llm = new FakeLlm(() => ({ intent: 'unclear' }));
  const r = await rig({ llm });
  const c = await r.start(await r.newNdr({ customer_name: 'Lakshmi Iyer' }));
  await r.say(c.id, 'lakshmi iyer here, mail is lakshmi.iyer@okaxis, who won the match');
  assert.deepEqual(
    llm.seen.map((i) => i.maskedText),
    ['[word] here, mail is [word], who won the match'],
  );
  const shown = r.ctx.db.all<{ data: string }>("SELECT data FROM events WHERE type = 'understood'").map((e) => JSON.parse(e.data).llm_saw);
  assert.deepEqual(shown, [llm.seen[0].maskedText]);
  await r.say(c.id, 'lakshmi iyer 98765');
  assert.equal(llm.seen.length, 1);
  await r.close();
});

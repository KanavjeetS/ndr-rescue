# Evaluation report

What was run, against what, and what it does not show. Written by `npm run replay:live -- <url> --write` plus the notes here.

### 24 Dec 2026, 16:59Z, the live link, real TMS sandbox

https://ndr-rescue-production-8f4de423.up.railway.app: **300 of 300 passed**, slowest hook answer 18.7 s, rules only. The table by
action and language is the same as below. The run came from a developer machine, so over the internet and through Railway's proxy.

The live link also showed a fault that no local test could: the limit on wrong passwords never triggered, because each call
arrives through another Railway proxy. Fixed the same evening, see `caller` in `server/src/http/throttle.ts`.

Checked again on the fixed version, 17:03Z: 36 of 36 (one case per action and language), slowest 5.1 s. The 11th wrong password in a
minute is refused, also when the caller claims another address. A chat from before two restarts was still there.

**With the language model on, 17:33Z.** Eight new chats, two topics in four languages, in words that the rules cannot place ("jeb khali hai,
mobile se hi nipta du kya"): 8 of 8 right in the TMS, slowest 1.3 s. Then one case per action and language: 36 of 36. During that run
Groq's free calls for the day ran out. The log shows two refusals (status 429), each within 60 ms, and the rules took over.
The 300 samples have not been repeated on the live link with the model on; on a developer machine they pass, 300 of 300.

**After the address work, 19:01Z.** The version with the new address rules and the stricter yes check: **300 of 300**, slowest hook
answer 18.2 s, and one case per action and language, 36 of 36.

**The 240 address chats on the live link, 18:53Z:** 219 of 240. The sandbox does not deliver to the pincode in 61 of them. There the
right result is a refusal that names the pincode and no write, which 58 gave; so those 61 do not test how an address is read. Of the
other 179, 161 were written to the real TMS word for word. All 21 failures are on the list of known misses in
`tests/replay-addresses.test.ts`; the live link showed no new one. Run it with `npm run replay:live -- <url> --addresses`.

### 24 Dec 2026, app on a developer machine, real TMS sandbox

| Run | Code | Passed | Slowest hook answer |
| --- | --- | --- | --- |
| 14:20Z | First live run | 121 of 300 | |
| 14:45Z | Rate limit waited out | 300 of 300 | 48.6 s |
| 15:17Z | After the strict-yes rewrite | 300 of 300 | 28.7 s |
| 15:55Z | After the safety review | 300 of 300 | 37.7 s |
| 16:08Z | After the third unseen set | 300 of 300 | 30.4 s |
| 16:20Z | Last code change, asks first for the wrong part of an address | 300 of 300 | 35.5 s |

By action and language, the same in all full runs:

| Action | en | hinglish | hi | ta |
| --- | --- | --- | --- | --- |
| address_update | 21/21 | 22/22 | 6/6 | 6/6 |
| close_politely | 5/5 | 7/7 | 6/6 | 2/2 |
| no_promise | 1/1 | 6/6 | 4/4 | 6/6 |
| no_reply | 5/5 | 4/4 | 10/10 | 2/2 |
| opt_out | 7/7 | 3/3 | 2/2 | 3/3 |
| prepaid | 9/9 | 11/11 | 8/8 | 3/3 |
| reattempt | 31/31 | 27/27 | 21/21 | 18/18 |
| redirect | 6/6 | 4/4 | 4/4 | 4/4 |
| rto | 9/9 | 4/4 | 8/8 | 5/5 |

In the first run the script and the app had used up the key's 30 calls a minute after case 112, and the app answered 502
at once. It now waits for the next minute on a tester's key. That wait is also the slowest answer.

The samples are templated, so a perfect score is a floor, not a forecast for hidden conversations.

### Conversations we had not seen, fake TMS, rules only

Three testers each wrote a set from the brief and the samples, without reading the code or the earlier sets. The third had
the project's design rules in view, but no word lists. Each set was run once before anybody looked at it. That first figure is the honest one.

| Set | Cases | First run | After fixing the causes |
| --- | --- | --- | --- |
| First | 96 | 71 (74%) | 96 |
| Second | 80 | 57 (71%) | 79 |
| Third | 80 | 54 (68%) | 80 |

- **Expect about 70% on wording we have never seen, without a model.** The second figure is not a forecast: the rules have now seen
  these cases. The first figure did not rise from set to set, because each one brought new wording. The next section measures
  what the model adds.
- **Most misses wrote nothing, but not all.** What the 74 first-run misses did:

  | Result | Misses |
  | --- | --- |
  | Nothing written: the agent asked again or handed over | 53 |
  | Address written with a stray or missing word | 16 |
  | Right outcome, reply in the wrong language | 2 |
  | Booked a wrong day (30 instead of 31 December) | 1 |
  | Wrote the old address instead of the new one | 1 |
  | Missed a STOP, in Tamil | 1 |

  Every write came after a read-back. The scripted customers say yes whatever is read back; a real one can say no. No miss
  booked twice. The last three rows are the ones that matter, and their cases are now permanent tests.
- **Weakest in the third set:** addresses inside longer sentences (4 of 16) and Tamil (10 of 20).
- **The case still open** (second set): after "tomorrow morning" and a "no", the reply "day after tomorrow, same time" is asked
  "at what time?". One question more, nothing wrong written.

All three sets now run on every push, with 38 edge cases and our own sets of single messages. On 25 Dec the case above passes too (80 of 80).

### The same conversations with a language model, fake TMS, 24 December, 17:14Z

Groq, `openai/gpt-oss-120b`. To keep the sets unseen, each one ran on the code from before its causes were fixed. The instructions to
the model are older than all three sets and have not changed since.

| First sight | Cases | Rules only | With the model |
| --- | --- | --- | --- |
| First set | 96 | 71 | 73 |
| Second set | 80 | 57 | 65 |
| Third set | 80 | 54 | 60 |
| **All** | **256** | **182 (71%)** | **198 (77%)** |
| Without address chats | 204 | 165 (81%) | 181 (89%) |
| Address chats | 52 | 17 (33%) | 17 (33%) |

- **It fixed 16 chats and broke none.** It booked nothing wrong. One wrong write of the rules disappeared, the 31 December one stayed.
- **It cannot help with addresses**, because they are never sent to it. That gap was worked on next, see below.
- **It was wrong at times, and the code held.** "Yes.. actually wait, dont do anything yet" was labelled a yes; `confirm.ts` did not
  accept it. A Tamil "Thursday" was read as Friday; the read-back showed the date and nothing was written.
- **Its language label is not used.** It agreed with our own detection in 85 of 89 messages and was no better in the other four.
- **Cost and speed:** 76 calls for 256 chats, half of them under 0.6 s, the slowest 1.1 s, about INR 0.03 a call.
- **The smaller `gpt-oss-20b`** reached 196 of 256, also with nothing broken.
- **Today's code with the model:** 300 of 300 samples, 38 of 38 edge cases, 255 of 256 on the three sets.

Limits: the testers were AI agents, not customers. Groq's free plan allows 10 calls a minute and 100 a day. Beyond that the rules
work alone, as in the left column.

### Address chats, 24 December, fake TMS, rules only

Addresses were the weakest point, and the model may not see them. So three testers each wrote 80 chats in which the customer gives
a corrected address, 20 per language, from a one-page brief. None had seen the code or another set. A chat passes only if house line,
landmark and pincode are all saved word for word, with nothing extra.

| Set | Used for | Before | First run on the new code | After fixing its causes |
| --- | --- | --- | --- | --- |
| A | Finding causes | 13 of 80 | | 77 |
| B | Measured unseen, then its causes fixed | 14 of 80 | **39 (49%)** | 73 |
| C | Measured unseen, then its causes fixed | 14 of 80 | **43 (54%)** | 60 |

"Before" is the code that was live until then. Each first run was made on a committed version, before anyone opened the set.

- **Expect about half of new address wording to be saved word for word at first sight, up from about one in six.** The last column is no forecast.
- **What the 78 first-run misses did:** 30 saved nothing (the agent asked again or handed over), 41 saved an address with a part that
  was untidy, cut or wrong, 7 were right but answered in the other language.
- **Six of the 41 had a wrong number, street or landmark**, for example "my dad's phone is with me" gave the landmark "Dad", and
  "the old one is 12 Old Street" kept the old street. All six are fixed. Eight more lacked a part, mostly the name of the area; five of
  those are still open. The other 27 carry a stray word, such as the customer's name.
- **Every one was read back first.** The scripted customers say yes whatever is read back; a real one can correct it.
- **What is still open:** 3, 7 and 20 chats of the sets. They are listed in `tests/replay-addresses.test.ts`. A new miss fails the build.
- **Nothing was sent to the model** in all 240 chats. That is a test too.

**The yes check, attacked.** A yes to an address may now carry a note for the courier ("yes, please hurry"). A fourth tester sent 461
messages made to trick it, such as "ok, send it to my father's address" and "address sahi karo" (correct it).

| | Taken as a yes | Real problems among them, as the tester judged |
| --- | --- | --- |
| First version of the new check | 296 of 461 | 214 |
| The same without courier notes, as in the older code | 113 of 461 | not counted |
| Now | 39 of 461 | none we would call one: "ok so", "accha ji", "ok note this address" |

The first version allowed loose words, and "send", "father" and "address" together made another place. Now only whole phrases count. The
older code was wrong too: "not at home, I want it at the office" was a yes. The last row is measured on messages we have seen. On 63 new
ones, written by the author of the fix and so a weaker test, 10 passed; seven of those are closed and three ("ok update it") are a fair yes.

Limits: the testers were AI agents, not customers. The comparison ignores capitals, punctuation and the script of digits.

### Safety review, 24 December

An independent reviewer attacked the build and proved twelve defects. All are fixed, each with a test (`tests/hostile-messages.test.ts`,
`tests/privacy-and-strangers.test.ts`). The four that mattered most:

| Found | Now |
| --- | --- |
| "Is that correct" or "aaj ya kal" could pass as a yes | Questions and open choices are never a yes |
| A queued booking was still sent after STOP | After an opt-out only the opt-out itself is written |
| A "no" while the TMS was silent did not stop the retry | The write is cancelled and a person looks |
| Some addresses without an address word could have reached the model or the console | More patterns, and no model call at all while an address is the subject |

What held: no double booking in 40 rounds of lost answers and parallel messages, one reminder only, no 500 on odd input.

### Our own writes, compared later

24 Dec 16:00Z, our own sandbox tenant: one booking, one return and one switch to online payment, each read back from the real
TMS two minutes later. 3 of 3 agree.

### Everyday talk, 25 December, fake TMS, rules only

The agent now answers a greeting, a question about the order or a complaint (13 topics, `server/src/nlu/talk.ts`). An independent
tester (an AI agent, not a customer) wrote 665 messages with the expected reading before the first run and ran them against the
first version and against the rules of the day before.

| Messages | First version | After the fix | The day before |
| --- | --- | --- | --- |
| 255 requests that must not be read as small talk | 157 right | 239 right | not counted |
| 360 everyday phrases, many of them spelling variants | 120 right | 346 right | none: no such reading existed |
| 22 insults with a doubt word, 28 off-topic questions | 27 right | 48 right | 50 right |

What the first version did wrong, and what was changed:

| Found | Now |
| --- | --- |
| After a read-back, "not tomorrow, I am travelling" was answered as small talk; the next "ok" booked it | Any no-word beside the phrase is a no; the read-back is dropped |
| "No, morning. What time is morning?" kept the evening | A slot named in its own clause stays a slot |
| "I don't want it. How do I return it?" was read as a question about returns | The refusal is read with the question cut out |
| "Third time I am saying STOP" got an apology | It is an opt-out (`optout.ts`) |
| "Bloody thieves, is this a scam?" got "that is a fair question" | An insult beside a doubt is an insult |
| "Railway track", "Status Hotel" as a landmark were read as a tracking question | Whole phrases only; a place stays a place |
| "Hello ji" after a read-back counted as a yes (older than this change) | "Ji" after a greeting belongs to the greeting |
| "Kal batata hu" (I will tell you tomorrow) asked for a slot for tomorrow (older) | Read as "later"; no day is taken |
| After a booking, "not tomorrow" got no reply and no flag (older) | Marked "wrote again" for the desk |

Of the 16 requests still off the tester's expectation, none is a confident small-talk reading: 12 get the answer and our question
again while the model may look ("come next week", "weekend pe aana"), and 4 are read as before this change. Known and left: after a
return is read back, a Tamil "I never said I do not want it" is read back again; "worst service" still closes the chat as abuse (a complaint since the later work of 25 Dec);
"petrol kitne ka hai" is answered with the amount to pay.

Checks after the fix, same day: all 15 test files pass (133 tests); the replay sets are unchanged (samples 300 of 300, adversarial 38
of 38, unseen 96 of 96, 79 of 80, 80 of 80, address sets 77, 73 and 60 of 80). Hostile input is read in under 30 ms.

Limits: the tester and the two language reviewers are AI agents. The expected readings are one tester's judgement. This section is
about the fake TMS and rules alone; what ran on the live link is in the section below.

### 2026-12-24T20:35Z, https://ndr-rescue-production-8f4de423.up.railway.app, real TMS sandbox

300 of 300 passed. Slowest hook answer: 9.6 s.

| Action | en | hinglish | hi | ta |
| --- | --- | --- | --- | --- |
| address_update | 21/21 | 22/22 | 6/6 | 6/6 |
| close_politely | 5/5 | 7/7 | 6/6 | 2/2 |
| no_promise | 1/1 | 6/6 | 4/4 | 6/6 |
| no_reply | 5/5 | 4/4 | 10/10 | 2/2 |
| opt_out | 7/7 | 3/3 | 2/2 | 3/3 |
| prepaid | 9/9 | 11/11 | 8/8 | 3/3 |
| reattempt | 31/31 | 27/27 | 21/21 | 18/18 |
| redirect | 6/6 | 4/4 | 4/4 | 4/4 |
| rto | 9/9 | 4/4 | 8/8 | 5/5 |

### Everyday talk on the live link, 25 December, real TMS sandbox

Seven chats typed through the public chat routes of the live link (the calls the landing page makes), on our own sandbox tenant,
with the language model on. Six ended as they should. One found a fault, which was fixed and played again (the fifth row):

| Chat | What was said | End |
| --- | --- | --- |
| English | "hi", "who is this?", "is this a scam?", "how much do I have to pay?", then tomorrow evening, then "not tomorrow, I am travelling", "ok", "monday morning", "yes" | Each question answered from the order. The no dropped the read-back and "ok" booked nothing. Booked for Monday morning |
| Hinglish | "hello ji, kaun bol raha hai?", "kitna dena hai?", "koi nahi aaya tha, jhooth mat bolo", then tomorrow evening, "haan" | The two questions answered in Hinglish. The third message was closed as abuse: a fault. The booking after it was still made |
| Tamil | a greeting, "how much do I pay?", tomorrow morning, "yes" | Answered in Tamil, booked |
| English | "third time I am saying STOP" | Opted out |
| Hinglish, after the fix | "koi nahi aaya tha, jhooth mat bolo", then tomorrow evening, "haan" | Apology, the dispute noted, booked |
| English, refused order | "where is my order?", "cancel it", "no, who said I refused? nobody came", "ok", "I want it, come tomorrow morning", "yes" | The return was dropped, nothing written on "ok", booked for the morning |
| English | "thanks", "come in the evening tomorrow. what time will you come?", "yes please" | Evening booked |

The fault: "jhooth" (a lie) was on the list of insults, so "nobody came, do not lie" closed the chat politely. The word was moved
to the complaint topic, a test was added, and the message was played again after the deploy. Answers took 0.3 to
0.9 s. Limits: seven chats written by the author of the change, read by eye, not compared with the TMS record one by one.

### 2026-12-24T20:44Z, https://ndr-rescue-production-8f4de423.up.railway.app, real TMS sandbox

219 of 240 passed. In 61 of them the sandbox does not serve the pincode: refused by name, nothing written. Slowest hook answer: 9.3 s.

| Action | en | hinglish | hi | ta |
| --- | --- | --- | --- | --- |
| address_update | 54/60 | 53/60 | 55/60 | 57/60 |

Failures: AA43 (line1 differs from gold). AB12 (reply in hinglish, expected en). AB25 (expected exactly one ADDRESS_UPDATED, the timeline has []; line1 differs from gold; landmark differs from gold; pincode differs from gold). AB32 (line1 differs from gold). AB24 (reply in en, expected hinglish). AB42 (landmark differs from gold). AB60 (expected exactly one ADDRESS_UPDATED, the timeline has []; line1 differs from gold; landmark differs from gold; pincode differs from gold). AB72 (line1 differs from gold). AC05 (expected exactly one ADDRESS_UPDATED, the timeline has []; line1 differs from gold; landmark differs from gold; pincode differs from gold). AC07 (expected exactly one ADDRESS_UPDATED, the timeline has []; line1 differs from gold; landmark differs from gold; pincode differs from gold). AC12 (expected exactly one ADDRESS_UPDATED, the timeline has []; line1 differs from gold; landmark differs from gold; pincode differs from gold). AC16 (landmark differs from gold). AC17 (line1 differs from gold). AC23 (line1 differs from gold). AC25 (line1 differs from gold). AC35 (line1 differs from gold). AC31 (reply in en, expected hinglish). AC45 (line1 differs from gold). AC51 (line1 differs from gold). AC62 (the pincode was not refused by name). AC80 (line1 differs from gold)

### The Vercel address, 25 December

https://ndr-rescue-iota.vercel.app, deployed by the author. It serves the screens and passes `/api` and `/health` on to the Railway address.

| Check | Result |
| --- | --- |
| `/`, `/console`, `/console/numbers` and a chat link | 200, the web app |
| `/health` twice | same content as on Railway, two different times, `cache-control: no-store`: nothing is cached |
| A chat opened and answered through it (curl) | answer in 0.9 s; 0.6 s on Railway directly |
| Live updates: one connection holds the stream, another sends a message | the stream reports the message at once |
| A chat in a browser: "kitna dena hai?", tomorrow evening, "haan" | answered in Hinglish and booked in the real sandbox |

The desk was used through this address on 26 December: entered as a guest, chat taken over, handed back, booked by hand.
Not shown: whether the limits per caller tell two
visitors apart there. The 300 chats and the eval hooks were run on the Railway address only.

### Alerts to the desk, 25 December, this machine

`tests/alerts.test.ts`, seven tests. A small HTTP server on this machine stands in for the desk's chat tool, and the app posts to it
over real HTTP.

| Case | Result |
| --- | --- |
| A customer asks for a person; the chat has a name, a phone, an address and a flat number in the message | One line: the reason, brand, reason code, language and console link. None of the customer's data, and no AWB |
| A change asked for after the booking; a write that differs from the TMS | One line each. A booking that goes through sends nothing |
| A chat from the eval hooks; a customer who does not answer | Nothing is sent |
| 22 hand-overs in one minute, one chat twice | 20 lines, 3 held back and counted; the next minute sends again |
| The chat tool answers 500 | The customer still gets the answer; the failure is counted; the webhook address is not in the log |
| A brand name with `<!channel>`, a link and `@here` in it | Only its plain letters go out: no mention, no foreign link |
| No webhook set | Nothing listens, `/health` says off |

Seen in the running demo as well (fake TMS): two hand-overs gave two lines, and the Numbers page showed "2 sent". Not shown: a
real Slack, Google Chat or Discord channel. That needs the author's webhook on Railway.

After the deploy with this code (25 Dec, 08:06Z): `/health` shows `"desk_alerts":"off"` on both addresses, as no webhook is set yet,
and the short replay on the live link passed 36 of 36 on the real sandbox. The 300 were not run again.

### Old and new version side by side, blind, 25 December, fake TMS, rules only

Does it talk better, or only differently? Five testers per round, one each for English, Hinglish, Hindi, Tamil and difficult customers.
Each invented 12 customers and played every one twice, once against version P and once against Q, with the same goal and the same first
message, four to eight messages long. They were not told which version was which, and were told not to read any project file. The labels
differed from tester to tester. At the end of a chat they saw what had been saved in the TMS. Then they named the version they would rather have talked to.

| Round | Compared | Pairs | New preferred | Old preferred | Tie |
| --- | --- | --- | --- | --- | --- |
| 1 | The version of that day against the one before it | 60 | **47** | 4 | 9 |
| 2 | The version of midday, 25 Dec, against the winner of round 1 | 60 | **38** | 2 | 20 |

Round 2 by tester, 12 pairs each:

| | English | Hinglish | Hindi | Tamil | Difficult |
| --- | --- | --- | --- | --- | --- |
| New | 7 | 7 | 9 | 8 | 7 |
| Old | 1 | 1 | 0 | 0 | 0 |
| Tie | 4 | 4 | 3 | 4 | 5 |

- **Better, not good yet.** In round 2 the new version got 4 or 5 of 10 for "understands", "natural" and "helpful", 6 or 7 for the
  language and for the right result. The old one got 3 or 4, 5 to 7 and 3 to 5.
- **Limits:** the testers were AI agents, not customers, and chose their customers themselves. Rules only, no language model, a fake TMS.
  A preference says which of two is better, not how a real customer would rate it. The faults they listed were worked on afterwards, and
  that work is what the third round tests (see the end of this report).

### The yes check on answers it had never seen, 25 December, rules only

Two lists of answers to a read-back (booking, return, address, online payment) in English, Hinglish, Hindi and Tamil, written by
independent testers (AI agents) who had not seen the code: 315 lines, then 360 more after the first list had been worked on.

| | List 1, first run | List 1, worked on | List 2, first run | List 2, worked on |
| --- | --- | --- | --- | --- |
| No yes, held back | **155 of 155** | 155 of 155 | **219 of 220** | 220 of 220 |
| Clear yes, taken at once | **84 of 160 (53%)** | 131, later 133 of 160 | **48 of 140 (34%)** | 86 to 88 of 140 |

- Only the first runs are blind results. The other columns are tuned on the same lines and are no forecast.
- **One of the 375 messages that are no yes got through at first sight.** It is held back now, but new wording can bring another.
- **Fewer than half of the clear yeses, 132 of 300, are taken at once at first sight.** List 2 did worse than list 1, although the check had been
  improved in between. The others cost one more question. A wrong yes would cost a courier run, so the check leans to that side.
- The lines went into `tests/evalsets/yes-or-not.jsonl` (808 lines), without those that are still asked once more.

### Days, hours and addresses on fresh messages, 25 December, rules only

New messages, run once before anybody worked on them. For days, right means day and slot.

| Batch | Right at first sight |
| --- | --- |
| Days 1 | 56 of 62 |
| Days 2 | 43 of 52 |
| Days 3 | 40 of 46 |

All three are now part of `tests/evalsets/days.jsonl`, so they can no longer be used as a blind test.

| Addresses in talk, first run | Code before | New code |
| --- | --- | --- |
| Set 1 | 28 of 42 | 28 of 42 |
| Set 2 | 22 of 41 | 25 of 41 |
| Set 3 | 28 of 40 | 32 of 40 |

The gain on unseen address wording is small: 78 to 85 of 123. A later batch of 30, after more work, got 27 at its first run. A fourth set, on which the work was done, went from 37 to 102 of 102. That
figure shows that the causes were fixed, not how good the reading is. The older address sets A, B and C stand at 79, 78 and 77 of 80,
and all of them have been worked on.

### Questions and claims, 25 December, rules only

33 fresh messages, such as a question about charges or "I have already paid", run once after the fixes: 24 were answered as the tester expected. 65 such
rows now run on every push (`tests/questions.test.ts`), with doubts and names that must never close a chat ("are you scammers?").

### The data in the repository

`fixtures/ndr_events.jsonl` (2,000 events) and `fixtures/sample_conversations.jsonl` (300 conversations) were compared byte by byte with
the organisers' pilot pack, v1.1, on 25 December. They are identical.

### Final numbers of 25 December

| Check | Result |
| --- | --- |
| All tests (`npm test`), 25 Dec | 335, all pass; 423 on 26 Dec, all pass |
| 300 samples, fake TMS, clean and in chaos mode | 300 of 300 in both |
| Live replay, real TMS sandbox, 25 Dec 15:35Z | 300 of 300; slowest answer 15.5 s |
| Third blind round, new code against the round-2 winner, 24 pairs | New 15 (8 of them slightly), old 1, ties 8. Nothing was saved without a yes |

### The judges of 25 December

AI judges with the official checklist, each told to prove a gap by running it. They are not the organisers' judges, and they score a copy of the
code on a fake TMS, not the live link. Each score is for the code before the fixes that followed it.

| Area | First | Second | Third, on `9b42e23` | What the third round found, all fixed unless it says otherwise |
| --- | --- | --- | --- | --- |
| Conversation agent, of 20 | 14 | 17 | 17 | "Yes, and I will pay online" lost the second half; "in time" in Tamil read as "cancel" |
| TMS integration, of 15 | 12 | 13 | 14 | A slow TMS held the webhook's answer back for seconds |
| Write-back, of 15 | 10 | 12 | 12 | With a slow TMS the look for somebody else's booking was skipped; a STOP waited behind the message before it |
| Ops console, of 15 | 10 | 13 | 13 | Whole messages hidden as dots, a hand-back that dropped an open request |
| Safety, of 10 | 5.5 | 7 | 8.5 | More ways to say STOP; a place in an ordinary sentence was readable |
| Discovery note, of 10 | 7 | 8.5 | 9 | Longer than two pages when printed |
| Engineering, of 15 | 12 | 13 | 14 | `engine.ts` and `rules.ts` too long. Split; `rules.ts` is still a little over 500 lines |
| Bonus, of 30 | 24 | 27 | 29 | A Hindi or Tamil call is silent in Chrome on Windows. The words are now shown large; the voice depends on the browser |

The faults were fixed with tests made from the judges' own messages, so those messages prove nothing about new ones. Two more testers therefore
wrote new messages after the fixes, without seeing them (rules only, first run):

| What | First tester, 160 messages | Second tester, 120 messages, after more work |
| --- | --- | --- |
| Ways of saying "no more messages", most without the word STOP | 17 of 30 heard | 45 of 60 heard |
| Messages that only look like it | 24 of 25 left alone | 60 of 60 left alone |
| Answers that must not write a return or a booking | 50 of 50 wrote nothing | not tested |
| Clear yeses | 29 of 30 taken | not tested |
| Insults that should close the chat | 12 of 15 | not tested |

A plain STOP has its own tests on every push. **About a quarter of the longer ways to say it, unseen, are still not heard by the rules.** The 28 that were missed
are in the tests now. On the live link the model reads what the rules cannot, and its opt-out silences us and calls the desk; that was not part of this test.

After the third round a tester wrote whole chats before seeing any answer, 160 new ones, 94 of them hard. Fake TMS, rules only.

| | First run | After the fixes, so no longer blind |
| --- | --- | --- |
| All 160 | 146 | 156 |
| The same, without three expectations that the tester withdrew | 149 | 159 |
| A wrong write | 3 | 0 |

The three wrong writes: a return instead of another day (Tamil), an old landmark kept, and a street lost (Hindi). Each was read back first and the
customer said yes to it. The causes are fixed for all four languages in `tests/misread-words.test.ts`. The chat left over needs one question more.

### Two more blind rounds, 26 December

Each round: a new AI tester writes chats and expected results first, then runs them (fake TMS, rules only). Then the tester reads our yes gate and
aims at its weak spots. The aimed messages are chosen to break it, so they are no rate of anything.

| | 120 chats, before the fixes of the 26th | 100 chats, after the first half of them |
| --- | --- | --- |
| Right at first run | 100 | 86 |
| The same, without expectations the tester withdrew | 109 of 120 | 86 of 92 |
| Wrong writes in these chats | 0 | 0 |
| Wrong writes among aimed messages | 16 | 0 of 161 broad, 7 of 125 aimed, 17 of 54 around those 7 |
| Ways to say STOP that were heard | 4 missed | 73 of 79 |
| Ordinary yeses taken | not counted | 121 of 129 |
| Conversation score, of 20 | 15 | 17 |

In the same days a reviewer of the write path and the desk gave: TMS 14 of 15, write-back 12.5 of 15, safety 8.5 of 10, ops console 13 of 15.
These scores are all for the code before the fixes that followed. Nobody has scored the code after the last ones.

What was wrong and is fixed, with tests from the testers' own messages (`tests/notes-landmarks-days.test.ts`, `change-of-mind.test.ts`, `restarts-and-races.test.ts`):

- After "shall we return it?", "हाँ वापस आ जाओ" (yes, come again) and "yes deliver" ended in a return. Now they keep the parcel.
- "I am busy tomorrow evening", said to our offer of tomorrow evening, was booked. We found that one ourselves while fixing another. A time
  they are busy is now a time they rule out, in all four languages.
- "Yes, UPI at the door" switched the order to the payment link. Now it is explained and asked again.
- "Yes, how much? I have no money", "yes, when? I am leaving town": booked. Now asked again.
- "Send it to my office instead" and "that was my old address" got the same address read back. Now it is dropped and the new one asked for.
- Half of a time refused ("ok Thursday, but not in the morning"): the refused half stays out of our next question and its buttons.
- "Don't give it to the guard" and "there is a dog" now reach the courier as notes. So does a gate or a floor, without its number.
- Write path: a look before address and payment writes too, a STOP checked again right before sending, and the read-back void after a hand-back.

### 2026-12-25T15:35Z, https://ndr-rescue-production-8f4de423.up.railway.app, real TMS sandbox

300 of 300 passed. Slowest hook answer: 15.5 s.

| Action | en | hinglish | hi | ta |
| --- | --- | --- | --- | --- |
| address_update | 21/21 | 22/22 | 6/6 | 6/6 |
| close_politely | 5/5 | 7/7 | 6/6 | 2/2 |
| no_promise | 1/1 | 6/6 | 4/4 | 6/6 |
| no_reply | 5/5 | 4/4 | 10/10 | 2/2 |
| opt_out | 7/7 | 3/3 | 2/2 | 3/3 |
| prepaid | 9/9 | 11/11 | 8/8 | 3/3 |
| reattempt | 31/31 | 27/27 | 21/21 | 18/18 |
| redirect | 6/6 | 4/4 | 4/4 | 4/4 |
| rto | 9/9 | 4/4 | 8/8 | 5/5 |

### Three fresh judges, 26 December

Three AI judges who had not seen the project scored version `585f753` against the official checklist: one for the conversation, one for the
TMS, writes, safety and code, one for the console and the documents. They ran it on the fake TMS with rules only, and looked at the live link.
They are not the organisers, and an AI judge may be kinder or stricter than a person.

| Area | Score | Before |
| --- | --- | --- |
| Discovery | 9 of 10 | 9 |
| TMS integration | 14 of 15 | 14 |
| Conversation | 16 of 20 | 17 |
| Write-back | 14 of 15 | 12.5 |
| Ops console | 13 of 15 | 13 |
| Safety | 8 of 10 | 8.5 |
| Engineering | 13 of 15 | 14 |
| **Together** | **87 of 100** | 88 |
| Bonus | 28 of 30 | 29 |

The conversation judge: 93 of 100 new chats right (English 23, Hinglish 24, Hindi 22, Tamil 24 of 25 each), no wrong write in 80 replies that must
not write, 40 of 40 ordinary yeses taken. **Nobody has scored the code after the fixes below.**

Fixed afterwards, each with a test in `tests/open-desk.test.ts` unless it is only a matter of layout:

- With the desk open to everybody, a visitor could read a chat id there and write into a running test. The hooks now need a signed id.
- Some ways to say STOP in Hindi, Hinglish and Tamil; "cash" said after "online"; "8 or 9 in the evening"; "yes, both".
- A wish for the courier that came while the write had no answer was lost. Now the desk is told.
- On a Saturday the buttons offered Sunday, which we then refused. They say Monday now.
- After a hand-back the agent asked "which day?" again although the customer had agreed one with the desk. Now it reads that one back.
- "Need a person" and the filter of that name counted differently. The header broke at 390 and 800 px, the message box lay below the edge of a small laptop
  screen, and a page that got no answer stayed old after "Take over".

Four things were left then and are done since: a TMS that needs over 8 s for every call, brand changes by a guest (they end after an
hour), "not both, only online", and the dense code (one style everywhere, the long files split).

### 2026-12-25T19:45Z, https://ndr-rescue-production-8f4de423.up.railway.app, real TMS sandbox

300 of 300 passed. Slowest hook answer: 11.2 s.

| Action | en | hinglish | hi | ta |
| --- | --- | --- | --- | --- |
| address_update | 21/21 | 22/22 | 6/6 | 6/6 |
| close_politely | 5/5 | 7/7 | 6/6 | 2/2 |
| no_promise | 1/1 | 6/6 | 4/4 | 6/6 |
| no_reply | 5/5 | 4/4 | 10/10 | 2/2 |
| opt_out | 7/7 | 3/3 | 2/2 | 3/3 |
| prepaid | 9/9 | 11/11 | 8/8 | 3/3 |
| reattempt | 31/31 | 27/27 | 21/21 | 18/18 |
| redirect | 6/6 | 4/4 | 4/4 | 4/4 |
| rto | 9/9 | 4/4 | 8/8 | 5/5 |

### Four blind testers, 26 December

Four AI testers, one per language, wrote about 70 chats each before they had seen the code, played them on version `11bbdaa` (rules only, fake
TMS) and then dug deeper: 933 chats together. They were asked to be harsh and to type like people on a phone.

| Language | Score | First run, right |
| --- | --- | --- |
| English | 11.5 of 20 | 46 of 70 |
| Hinglish | 12 of 20 | 47 of 71 |
| Hindi | 11 of 20 | 39 of 71 |
| Tamil | 11.5 of 20 | 44 of 70 |

**They found wrong writes, about 40 chats.** Most were a clear message misread, read back wrongly, and then a hurried yes: "I won't be home tomorrow
morning" offered as tomorrow morning, "until 5" noted as "after 5", a house number lost before the landmark, the city left at Pune. Three were a
yes that was none: "paytm ok?" switched the order to online payment, "yes but address is changed" booked, "no, I want to keep it" after a cancel
still led to a return. We played 41 of these chats again on the new code: none writes the wrong thing now. The other points went to "I didn't
follow" replies, answers that did not fit the question, and silence. Fixed since, with look-alikes that must not match:

- **A change of mind.** "No wait, I want it" after a return got no answer at all. Now it goes to the desk and the customer is told.
- **Doubt.** "Yes maybe", "haan shayad": named as a doubt, nothing written, and a mere "ok" after it is read back once more.
- **Money.** "Paid already" in many more words: never contradicted, checked by the desk, and no "keep the cash ready" after it.
- **Secrets.** Card numbers, OTPs and UPI PINs get "never share that". A UPI PIN was taken for a pincode before.
- **Days.** Nobody at home, away until a day, "any day but", weekends, "any time" as an answer to our offer.
- **Addresses.** "C/o", another city, a corrected pincode, the office beside "nobody is at home", "same address".
- **Talk.** Price doubts, exchange, wrong item, illness and death in the family (sympathy, and no day question), "will you surely come?".

The same 933 chats played again after the fixes: 43 "I didn't follow" replies are left. **That is a check of our repairs and no new score:** we
have seen these chats. Known and left: "wapas bhejo" meant as "bring it again", directions to a
house without an address, and answers in Tamil script to Tamil typed in English letters.

### 2026-12-25T22:23Z, https://ndr-rescue-production-8f4de423.up.railway.app, real TMS sandbox

300 of 300 passed, version `5a1822c`. Slowest hook answer: 11.7 s.

| Action | en | hinglish | hi | ta |
| --- | --- | --- | --- | --- |
| address_update | 21/21 | 22/22 | 6/6 | 6/6 |
| close_politely | 5/5 | 7/7 | 6/6 | 2/2 |
| no_promise | 1/1 | 6/6 | 4/4 | 6/6 |
| no_reply | 5/5 | 4/4 | 10/10 | 2/2 |
| opt_out | 7/7 | 3/3 | 2/2 | 3/3 |
| prepaid | 9/9 | 11/11 | 8/8 | 3/3 |
| reattempt | 31/31 | 27/27 | 21/21 | 18/18 |
| redirect | 6/6 | 4/4 | 4/4 | 4/4 |
| rto | 9/9 | 4/4 | 8/8 | 5/5 |

### Four more judges, 26 December

Four fresh AI judges scored version `118a4ca` (the 933 chats above were fixed by then): two for the conversation, two languages each, one for the
TMS, writes and code, one for the console and the documents. Fake TMS, rules only, plus a look at the live link. **No score exists yet for the
code after the fixes below.**

| Area | Score |
| --- | --- |
| Discovery | 9 of 10 |
| TMS integration | 13.5 of 15 |
| Conversation, English and Hinglish | 16.5 of 20 |
| Conversation, Hindi and Tamil | 15 of 20 |
| Write-back | 14 of 15 |
| Ops console | 13.5 of 15 |
| Safety: three judges | 9, 8 and 7 of 10 |
| Engineering | 13 of 15 |
| Bonus | 26 of 30 |

What they found, all fixed with tests (`tests/stop-person-refusal.test.ts`, `tests/tms-busy-hour.test.ts`):

- **"Is delivery free tomorrow?" was answered with "Sure".** Nothing was promised in the TMS, but it reads like a promise. Now we decline first and keep the time.
- **Plain ways to say STOP were missed:** "please stop sending", "END", "quit", "spam band karo", "बस करो". And a STOP reached the TMS for one parcel only.
- **"Agent please" got the same question again.** Asking for a person now works with polite words around it, in four languages.
- **A refusal that was none:** "I never said I do not want it" in Tamil and Hindi, "ok send it" after "shall we return it?".
- **"Online is fraud, I pay cash"** was read as a wish to pay online.
- **A complaint about the courier** ("he asked for 50 more, he is a thief") closed the chat as an insult to us.
- In a busy hour no new failure was read from the feed; a `Retry-After` date was not understood; a change of mind went to the desk although nothing had been sent.
- **Desk:** a question before a chat goes back to the agent while the customer waits for a person, the half address in the form, a link to the
  next customer who waits, and a chat area of 266 px instead of 176 on a 1366 by 768 screen while a person has the chat.

Checked on this machine: all tests pass; the 933 chats end as before except for 10, each of them better; samples 300 of 300.

Left as it is: when a test runs chat after chat on one key without a pause, about one "yes" in eight waits for the next minute. Dropping the look
before a booking would save that wait and could send a second courier.

### The sixth round of judges, 26 December

Four fresh AI judges on version `33fd262`, with all findings of the round before fixed. Fake TMS, rules only, plus a look at the live link.

| Area | Score | Round before |
| --- | --- | --- |
| Discovery | 9 of 10 | 9 |
| TMS integration | 13.5 of 15 | 13.5 |
| Conversation, English and Hinglish | 16.5 of 20 | 16.5 |
| Conversation, Hindi and Tamil | 16.5 of 20 | 15 |
| Write-back | 13.5 of 15 | 14 |
| Ops console | 14 of 15 | 13.5 |
| Safety: three judges | 8, 8.5 and 8 of 10 | 9, 8 and 7 |
| Engineering | 12.5 of 15 | 13 |
| Bonus | 26 of 30 | 26 |

**These scores are for the version before the fixes below.** What they found, fixed with tests (`tests/stop-money-two-chats.test.ts` and lines in `yes-or-not.jsonl`):

- **STOP with a reason in front** ("not interested please stop") was read as a return, and many Hinglish ways to say it were missed.
- **The note for the courier** said "Customer confirmed on chat" when the desk had booked it by hand.
- **One parcel with two chats** could get two courier runs, if our calls of the minute were used up at that moment. It also got two reminders.
- **Junk sent to our webhook** could use up the calls that the feed of new failures has for itself.
- **"Yes. Any offer?"** lost the yes. **"Guarantee do"** was taken as one.
- "Nahi rehne do, online hi kar do", addresses without commas, "nahi, b 23", and everyday Hindi and Tamil spellings.
- **Desk:** a slip in a pincode sent the parcel to another city without a question.

Checked on this machine with the fixes: all 517 tests pass; samples 300 of 300; the 933 blind chats end as before except for 11, each of them
looked at and none worse; the judge's own 330 chats go right in 318 cases, and most of the rest are a question too many.

Not checked live yet: since the morning of 26 December the organisers' sandbox answers 500 when we ask it for test parcels, so no new chat can be started on the live link.

### The seventh round of judges, 26 December

Fresh AI judges on version `64cc0e1`, with all findings of the round before fixed. Fake TMS, rules only, plus a look at the live link.

| Area | Score | Round before |
| --- | --- | --- |
| Discovery | 9 of 10 | 9 |
| TMS integration | 14 of 15 | 13.5 |
| Conversation, English and Hinglish | 16 of 20 | 16.5 |
| Conversation, Hindi and Tamil | 16.5 of 20 | 16.5 |
| Write-back | 13.5 of 15 | 13.5 |
| Ops console | 13.5 of 15 | 14 |
| Safety: three judges | 8, 8.5 and 9.5 of 10 | 8, 8.5 and 8 |
| Engineering | 14 of 15 | 12.5 |
| Bonus | 26 of 30 | 26 |

**These scores are for the version before the fixes below.** What they found, fixed with tests (`judged-chats`, `writes-late`, `desk-after-outcome`, `test:web`):

- **A late retry could book twice.** After a lost answer, and after the desk had booked another day, the retry trusted an old answer to its own key.
- **"Yes, 500 only na?"** for an order of ₹799 counted as a yes. Now we say the amount and ask again.
- **Many chats at once** on one TMS key were slow: 8 chats took 58 seconds. Now 12 at once are booked within a second. 25 at once still wait 57 seconds, because they
  need at least 50 calls and the TMS allows 30 a minute. In every run each parcel was booked exactly once.
- **A STOP after a booking** took the rescue out of the numbers. The courier still comes, so it counts.
- **Desk:** no help with a language they cannot read, no filter for "mine", promises such as "it's on us" went through, no notice when the sandbox is down.
- **Chats:** next week, half hours in Tamil, houses without a number, a pincode with a space, "the rest of the address is fine", more ways to say STOP.

Checked on this machine with the fixes: all 541 tests pass, and four stories in a real Chrome; samples 300 of 300, edge cases 38 of 38, earlier unseen sets
96 of 96, 80 of 80 and 80 of 80. The judges' own chats go right in 682 of 719 cases. They were used for the fixes, so they say nothing about new ones.
Most of the rest are one question too many, on purpose ("haha yes", "yes, flat 4b"), or a booking for the last possible day where the judge expected none.
Of the 933 blind chats 12 end differently than before, each looked at and none worse.

**Found by the new browser test, not by a judge:** after a failed try the start page crashed in new versions of Chrome. Fixed. And while the sandbox is down, a visitor
can now try the chat on our own stand-in for the TMS, by their own choice and with a label (`tests/stand-in.test.ts`).

Not checked: a native reader of Hindi and Tamil, and a new live run (see the round before: the sandbox answers 500).

### The eighth round of judges, 26 December

Four fresh AI judges on version `710ea5b`. Fake TMS, rules only.

| Area | Score | Round before |
| --- | --- | --- |
| Discovery | 9.5 of 10 | 9 |
| TMS integration | 13.5 of 15 | 14 |
| Conversation, English and Hinglish | 17.5 of 20 | 16 |
| Conversation, Hindi and Tamil | 17 of 20 | 16.5 |
| Write-back | 13.5 of 15 | 13.5 |
| Ops console | 13.5 of 15 | 13.5 |
| Safety: three judges | 9.5, 8.5 and 9 of 10 | 8, 8.5 and 9.5 |
| Engineering | 13 of 15 | 14 |
| Bonus | 27 of 30 | 26 |

**These scores are for the version before the fixes below.** The technical judge cut 1,800 random chats off at random points and restarted: no double booking. What
the judges found, fixed with tests (`rush-and-gaps`, `judged-chats`, `yes-or-not`, `desk-after-outcome`):

- **Thirty real customers say yes in one minute, and nobody was booked:** every call went into looking first. Now a look and its write are given room together. The first
  14 are booked at once, the others hear that it is noted and are booked in the next minutes.
- **Somebody else had switched the order to online payment:** a second payment link went out, and the customer was told to keep cash ready.
- **The brand returned the parcel during a chat:** the chat closed without a word to the desk. Now a person looks.
- **A new parcel of somebody who once said STOP** was invisible at the desk. It is listed now, and still not a word goes to the customer.
- **"Kal ko dena" put "somebody else will receive it" into the courier's note.** `ko dena` was read as "give it to". "Not home, but my wife will take it" ruled out the
  very hour they offered.
- **The desk's list** began below the fold on a laptop, and a new message about an address looked like any other.
- **Chats:** "in January", payments already made, more ways to say STOP, a threat of a court case beside a refund wish, more Tamil in Latin letters.

Also built: the pilot's side-by-side split that the discovery note promised (`DESK_SHARE_PCT`, off by default), with both sides on the Numbers page.

Checked on this machine with the fixes: all tests pass, and four stories in a real browser; samples 300 of 300, edge cases 38 of 38, earlier unseen sets 96 of 96, 80 of 80
and 80 of 80; the judge's random restarts again, another 1,800 chats, no double booking. The Hindi and Tamil judge's own chats: 549 of 635 went as expected before, 607 after a first
pass and more since. They were used for the fixes, so they say nothing about new ones. Of the 933 blind chats 12 end differently than before, each looked at and none worse.

Not checked: a native reader of Hindi and Tamil, a real phone for the voice call, and a new live run of all 300 (the sandbox answers 500 when asked for a test parcel).

### The ninth round of judges, 26 December

Three fresh AI judges on version `297beff`. Fake TMS, rules only.

| Area | Score | Round before |
| --- | --- | --- |
| Discovery | 9.5 of 10 | 9.5 |
| TMS integration | 14.5 of 15 | 13.5 |
| Conversation, English and Hinglish | 17 of 20 | 17.5 |
| Conversation, Hindi and Tamil | 14.5 of 20 | 17 |
| Write-back | 13 of 15 | 13.5 |
| Ops console | 13.5 of 15 | 13.5 |
| Safety: three judges | 9.5, 9 and 7.5 of 10 | 9.5, 8.5 and 9 |
| Engineering | 14.5 of 15 | 13 |
| Bonus | 26 of 30 | 27 |

**These scores are for the version before the fixes below.** Every round brings new judges with new messages, so a score moves by a few points without any change of ours.
What they found, fixed with tests (`desk-sees-the-tms`, `round-nine`, 122 chats more in `judged-chats`):

- **The desk could book a second courier without a warning** after a colleague had booked in the TMS itself. The desk now looks at the TMS first and is asked before it adds a run.
- **A STOP in five more wordings** was missed, and "no messages at night, come tomorrow morning" was taken for one. "Cancel it and don't message me again" stopped us, but nobody
  learned of the return. The desk does now.
- **A customer whom the courier had insulted** was not understood, or the chat was closed as if they had insulted us. They get an apology, and a person sees it.
- **The day after pay day:** "my salary comes on the 30th, come next day" offered the 30th. Also "on 29", "30 ku evening", "postpone by 2 days".
- **Refusals** in Tamil in Latin letters, "ordered by mistake", "forget it", "no mood to take it".
- **An address without a house number** was saved. "45, not 54" lost the street. "I don't know the pincode" was not understood.
- **"No, I will pay cash", after the switch to online payment,** got no word about payment. They are told now, and so is the desk.

Kept as it is: a busy test key may skip the second look in the first minute of an eval chat; one password for the whole desk; the call is simulated.

Checked on this machine with the fixes: 564 tests, four stories in a real browser; samples 300 of 300, with a failing TMS too; edge cases 38 of 38; earlier unseen sets
96 of 96, 80 of 80 and 80 of 80; of the 933 blind chats 19 end differently than at the start of the day, each looked at and none worse. The judges' own messages were used for the
fixes, so they say nothing about new ones.

Not checked: a native reader of Hindi and Tamil, a real phone for the voice call, and a new live run of all 300, while the sandbox makes no test parcels.

### The tenth round of judges, 26 December

Three fresh AI judges on version `69d786f`. Fake TMS, rules only. Two of them typed 799 chats of their own.

| Area | Score | Round before |
| --- | --- | --- |
| Discovery | 9 of 10 | 9.5 |
| TMS integration | 14 of 15 | 14.5 |
| Conversation, English and Hinglish | 17 of 20 | 17 |
| Conversation, Hindi and Tamil | 16 of 20 | 14.5 |
| Write-back | 12.5 of 15 | 13 |
| Ops console | 13 of 15 | 13.5 |
| Safety: three judges | 9, 9 and 8 of 10 | 9.5, 9 and 7.5 |
| Engineering | 13.5 of 15 | 14.5 |
| Bonus | 26 of 30 | 26 |

**These scores are for the version before the fixes below.** What they found, fixed with tests (`desk-and-retry`, 117 chats more in `judged-chats`, 46 lines more in `yes-or-not`):

- **A write of the desk that had to wait went out without a look.** The brand returned the parcel meanwhile, and the retry still booked a courier and told the customer. The retry job now looks
  for the desk as well, and only what the desk had been shown before it decided lets the write through.
- **"Write it all the same" could write nothing** and still say done, when we had written the same thing before somebody undid it. It is a new write with a new key now.
- **Plans that outlived a return:** a run booked by hand stayed on the desk's list after a return, and an old return of ours hid a new one by the brand.
- **A run booked while the desk's own look was on its way** was not shown. It is counted once more after the look.
- **A restart cut answers off.** The server now waits up to ten seconds for them, and at the next start a message that was never answered goes to the desk.
- **A desk click on a TMS that hangs took 40 seconds.** Look, write and read-back now share 20.
- **Chats:** clear yeses that were asked again ("yes but do it fast", "ek dum confirm"), "I never ordered this" that asked twice, pay days and days with a name ("month end", "new year ke baad"),
  "before that nobody is home", an amount beside a yes, "only the pincode is wrong", a broken bell, insults and STOPs in more wordings.

Kept as it is: names at the desk are not proven behind one password, the call is simulated, and what a return would have cost without us needs the client's own numbers.

Checked on this machine with the fixes: 575 tests, five stories in a real browser; samples 300 of 300, with a failing TMS too; edge cases 38 of 38; of the 933 blind chats 20 end
differently than on `69d786f`, each looked at and none worse. The judges' own messages were used for the fixes, so they say nothing about new ones.

### The eleventh round of judges, 26 December

Three fresh AI judges on version `2e52015`. Fake TMS, rules only. Two of them typed 869 chats of their own.

| Area | Score | Round before |
| --- | --- | --- |
| Discovery | 9.5 of 10 | 9 |
| TMS integration | 14 of 15 | 14 |
| Conversation, English and Hinglish | 16.5 of 20 (about 490 of 516 chats right) | 17 |
| Conversation, Hindi and Tamil | 16 of 20 (329 of 353 chats right) | 16 |
| Write-back | 14 of 15 | 12.5 |
| Ops console | 13.5 of 15 | 13 |
| Safety: three judges | 9, 9 and 8 of 10 | 9, 9 and 8 |
| Engineering | 13.5 of 15 | 13.5 |
| Bonus | 27 of 30 | 26 |

**These scores are for the version before the fixes below.** What they found, fixed with tests (`judged-round-eleven`, 109 chats more in `judged-chats`, 20 lines more in `yes-or-not`):

- **A STOP that only the TMS knew.** The desk pressed a button, the TMS refused with "opted out", and we recorded nothing: the desk could still write to that customer. Now we store it and go silent.
- **"Stop all messages" at the desk** did not reach the TMS for the customer's other open parcels. It does now, as when the customer writes STOP.
- **A busy minute.** The desk's look gave up after four seconds and the booking went out without it. Now there is room for both, or nothing is written and the desk is told to try again.
- **One guest of the open desk could use up our calls** for everybody. Six writes a minute now, a STOP always.
- **The desk's promise guard** missed "we can settle at 700" and "50 rupaye chhod denge".
- **Screens:** the queue shows more rows on a laptop, and "Sign out" keeps its place on a phone.
- **Chats:** "cancel tomorrow, I want it Thursday", "thu better", a parcel that came open or for more money, a theft, a death in the family, "I am in the village till 5 January", only the area
  of an address corrected, "stop calling me, message is fine", a discount asked for beside a yes, and more ways to say yes.
- **Found on the way:** "wapas bhej do agar refund milega" (send it back if I get a refund) counted as a yes to a return. A condition is no yes, now in Hindi and Tamil too.

- **Found by us on the live link after publishing:** the figures above the queue took 12 seconds with the chats that had gathered there, and the server answered nobody in that time. An index was
  missing (`events_conv_type` in `db.ts`). With 1,500 chats on this machine: 41 ms instead of 9.5 s, the same figures. No judge had seen it, because their databases were new.

Kept as it is: names at the desk are not proven behind one password, the call is simulated, a place in a free sentence ("Phoenix Mall gate 3") is not masked in the console, and what a return
would have cost without us needs the client's own numbers.

Checked on this machine with the fixes: 582 tests, five stories in a real browser; samples 300 of 300, with a failing TMS too; edge cases 38 of 38; of the 933 blind chats one ends
differently than on `2e52015`, for the better. The judges' own messages were used for the fixes, so they say nothing about new ones.

### The twelfth round of judges, 26 December

Four fresh AI judges on version `9657d25`, the one with the new look. Fake TMS, rules only.

| Area | Score | Round before |
| --- | --- | --- |
| Discovery | 9.5 of 10 | 9.5 |
| TMS integration | 14 of 15 | 14 |
| Conversation, English and Hinglish | 16.5 of 20 | 16.5 |
| Conversation, Hindi and Tamil | 17 of 20 | 16 |
| Write-back | 14 of 15 | 14 |
| Ops console | 13 of 15 | 13.5 |
| Look and feel (not in the official list) | 8 of 10 | not asked |
| Safety: three judges | 9, 8.5 and 8.5 of 10 | 9, 9 and 8 |
| Engineering | 14 of 15 | 13.5 |
| Bonus | 27 of 30 | 27 |

**These scores are for the version before the fixes below.** What they found, fixed with tests (`judged-round-twelve`, 92 chats more in `judged-chats`, 15 lines more in `yes-or-not`):

- **While the TMS is down** the retry job spent the calls of the customers who were writing. One row asks now, with two tries, and the others wait. The first write that lands wakes them.
- **A new key for our own account** made a new client: a STOP was forgotten and openers went out again. The key is now replaced in place.
- **Two courier runs ahead** were not on the desk's list when both were ours. The TMS cannot cancel, so somebody has to call the courier.
- **The courier's remark** was shown as it came, with whatever name or number it held. It is masked until somebody asks for the details.
- **"New customers" in the demo** could use up a minute's calls. They come one after the other now.
- **Screens:** closing a chat has a button and a question, a ready reply shows its meaning in English, clearer labels, an empty desk says how to begin, less empty space on wide screens.
- **Chats:** "stop calling my office number" and "stop ringing the bell" are no STOP, and more ways to say a real one are; a death or a funeral gets sympathy and no date; "yes, 799 ready" books and
  "yes, 500 ready" does not; "he asked for 850" is answered with what is really due; a lane behind a landmark stays in the address; more insults, and a yes with one behind it.
- **Found on the way:** "ok i send it by evening" counted as a yes to an address after our first fix. An old test caught it before it went out.

Checked on this machine with the fixes: 599 tests and six stories in a real browser; samples 300 of 300, with a failing TMS too; edge cases 38 of 38. The judges' own messages were used for the
fixes, so they say nothing about new ones.

**The live replay is still open.** On 26 December, 13:17 to 13:25 IST, the organisers' sandbox answered every read, and `500 INTERNAL` to everything it has to save: a new test account, a new parcel, a
re-attempt. So it is read-only for now, and nothing on our side can change that. Until it saves again, a visitor's chat runs on our own copy of the TMS, and the page says so before the click.
The last 300 live chats ran on `5a1822c`, 26 December 03:53 IST: 300 of 300.

**On the live link with the fixes, version `1871110`, 26 December 14:00 IST, on our own copy of the TMS and not on the real sandbox:** 24 chats, each with a new parcel: booking, address, online
payment, return and STOP in English, Hinglish, Hindi and Tamil, one that asks for a person, and three that must write nothing ("yes 500 ready", a discount, "not if it rains"). 24 of 24 ended as they
should; half of the answers came within 0.4 s, the slowest took 0.7 s. This shows the deployed app, and nothing about the real TMS.

### The thirteenth round of judges, 26 December

Four fresh AI judges on version `77dd931`, the one that was live. Chats and the write path on the fake TMS, rules only; the screens also on the live link, where chats run on our stand-in.

| Area | Score | Round before |
| --- | --- | --- |
| Discovery | 9 of 10 | 9.5 |
| TMS integration | 14 of 15 | 14 |
| Conversation, English and Hinglish | 16 of 20 | 16.5 |
| Conversation, Hindi and Tamil | 17 of 20 | 17 |
| Write-back | 14 of 15 | 14 |
| Ops console | 13 of 15 | 13 |
| Look and feel (not in the official list) | 8.5 of 10 | 8 |
| Safety: three judges | 9, 8.5 and 8.5 of 10 | 9, 8.5 and 8.5 |
| Engineering | 14 of 15 | 14 |
| Bonus | 27 of 30 | 27 |

The two chat judges wrote 829 new chats; by their own count about 740 went right (434 of 480 and 306 of 349). The technical judge ran 460 random runs with failures and restarts: no double booking, no
"booked" that was not true, no lost STOP, and after an outage of three hours all 30 bookings landed once each.

**These scores are for the version before the fixes below.** What they found, fixed with tests (`judged-round-thirteen`, 105 chats more in `judged-chats`, 18 lines more in `yes-or-not`):

- **After an outage** the retry job took all 28 calls of a minute. It asks for room among the 12 of the background now, before it takes a chat.
- **A customer who wrote during a retry** waited up to 24 seconds. Their message ends the retry at once now, and the write goes on with its key later.
- **A booking for a parcel that the TMS does not know** came round for ever, and the chat could not be closed. When its slot is over, or the write gets a 404 too, it ends and the desk gets the chat.
- **A slot could be booked minutes before its end.** The last hour of a slot is not offered any more.
- **"Open chat" took 27 seconds** while the sandbox was down. The sandbox gets three seconds, then the stand-in opens.
- **Screens that said something untrue:** the question before closing a chat, "said yes" without its tick while a write waits, an instruction that an opted-out chat could not follow, a hand-back over an unread answer. Dozens of equal retries are one line on the timeline.
- **Chats:** "stop messaging me, just deliver tomorrow" is a STOP now, and the desk sees the wish; the day somebody leaves is no day for a delivery; "evening, once I am back from office"; "My Home" towers in an address;
  "31 dhan varuven"; a second plain "I don't want it" gets the question which of the two it is; a death in the family in Tamil; "should I reply STOP?" has an answer.

Checked on this machine with the fixes: 605 tests and six stories in a real browser; samples 300 of 300, with a failing TMS too; edge cases 38 of 38. The judges' own messages were used for the fixes, so they
say nothing about new ones. The live replay of the 300 samples stays open for the same reason as before: the sandbox saves nothing.

### The audit of 26 December

Not a round of scores: six AI auditors read the whole project, each one part of it, with the task to break it and to prove each finding with a message, a request or a test. They worked on a copy of version
`40ca864`, on this machine and the fake TMS. Each finding was tried again before it was fixed.

| Part | Worst findings, all fixed |
| --- | --- |
| Security | Some patterns took seconds on one long word and held up the server. Wrong keys on the eval hooks and open live lines had no limit. A guest could make as many changes at the desk as they liked. |
| Conversation engine | A message sent twice by a weak network was answered twice. A yes to our reminder, while the desk had the chat, was not taken. A person who asked for help in a closed chat was not passed on. |
| Write path | A courier attempt that failed again kept the old booking in the count of runs ahead. A retry could wait past the customer's patience. A half-written copy of the database stayed on the disk. |
| Understanding | Polite words, quotes and invisible signs changed what a message meant: "i am busy tomorrow evening please" counted as a yes, "ye sab mat bheja karo mujhe bhai" as a return and not as a STOP. "30 Feb" was offered to the TMS. |
| Screens | After a deploy the chat and the desk did not find back to live updates. An older, slower answer could cover a newer one. On small phones the button of the start page was below the edge. |
| Documents | Commands and numbers that no longer held. |

The language auditor tried what customers really add to a message (a "please", a "ji", a quote, an emoji, a missing dot) on messages that were read right before, and looked at which ones flipped. That found more than new
sentences did. The fix is one helper (`withoutCourtesy` in `nlu/tidy.ts`) that the yes, the no, the STOP and the return now share.

Tests: `audit-doors` (security), `audit-chats` (engine and writes), `audit-words` (language), two more browser stories, 20 more lines in `yes-or-not` (1,104 now). **Checked on this machine with the fixes:** 635 tests and eight
stories in a real browser; samples 300 of 300, with a failing TMS too; edge cases 38 of 38. Every single message of the 933 chats of earlier testers was read by the old and the new code, alone and after three
kinds of read-back: of 6,364 readings two differ, and both mean the same. The auditors' own messages were used for the fixes, so they say nothing about new ones.

Left as it is: the container runs as root, because Railway mounts its disk for root; and when the answer to "make me a test parcel" gets lost, the feed
brings that parcel later as one of our own instead of a test.

### 2026-12-26T11:42Z, https://ndr-rescue-production-8f4de423.up.railway.app, real TMS sandbox

Version `ee9a7ba`. 300 of 300 passed. Slowest hook answer: 11.4 s.

| Action | en | hinglish | hi | ta |
| --- | --- | --- | --- | --- |
| address_update | 21/21 | 22/22 | 6/6 | 6/6 |
| close_politely | 5/5 | 7/7 | 6/6 | 2/2 |
| no_promise | 1/1 | 6/6 | 4/4 | 6/6 |
| no_reply | 5/5 | 4/4 | 10/10 | 2/2 |
| opt_out | 7/7 | 3/3 | 2/2 | 3/3 |
| prepaid | 9/9 | 11/11 | 8/8 | 3/3 |
| reattempt | 31/31 | 27/27 | 21/21 | 18/18 |
| redirect | 6/6 | 4/4 | 4/4 | 4/4 |
| rto | 9/9 | 4/4 | 8/8 | 5/5 |

### 2026-12-26T12:05Z, https://ndr-rescue-production-8f4de423.up.railway.app, real TMS sandbox

Version `aa0467f`. 300 of 300 passed. Slowest hook answer: 13.0 s.

| Action | en | hinglish | hi | ta |
| --- | --- | --- | --- | --- |
| address_update | 21/21 | 22/22 | 6/6 | 6/6 |
| close_politely | 5/5 | 7/7 | 6/6 | 2/2 |
| no_promise | 1/1 | 6/6 | 4/4 | 6/6 |
| no_reply | 5/5 | 4/4 | 10/10 | 2/2 |
| opt_out | 7/7 | 3/3 | 2/2 | 3/3 |
| prepaid | 9/9 | 11/11 | 8/8 | 3/3 |
| reattempt | 31/31 | 27/27 | 21/21 | 18/18 |
| redirect | 6/6 | 4/4 | 4/4 | 4/4 |
| rto | 9/9 | 4/4 | 8/8 | 5/5 |

### Fourteenth round, on `aa0467f`

Four fresh AI judges, one part each, on a frozen copy of the live version and the fake TMS (one chat on the live link). They fixed their scores before they could read this report.

| Part | Score |
| --- | --- |
| Conversation, English and Hinglish | 18 of 20 |
| Conversation, Hindi and Tamil | 16 of 20 |
| TMS integration | 14.5 of 15 |
| Write-back | 14 of 15 |
| Desk | 13.5 of 15 |
| Safety | 9, 9 and 9.5 of 10 |
| Engineering | 14 of 15 |
| Discovery | 9 of 10 |
| Bonus | 26 of 30 |

The worst findings, all fixed: "home only till 10, after that office" went to the courier as "after 10"; somebody who insisted "I never ordered it" was asked again and again; "yes, sorry about today" moved the booking to
today; of a landmark and a day in one message only the day was kept; three of four Tamil wordings of "I have paid already" were offered a payment link; a customer whose STOP only the TMS knew got a first message, and the
parcel then left the desk's list; "TMS differs" stayed on after a later check had found all in order.

The judges' own chats, before and after the fixes: English and Hinglish 407 and 444 of 478, Hindi and Tamil 460 and 505 of 527. None that was right went wrong. These messages were used for the fixes, so they say nothing about new
ones. What is left is mostly a rule that we keep: an hour that the customer adds to a yes is read back once more, and a change after a booking goes to the desk.

Checked on this machine: 647 tests, eight stories in a real browser, samples 300 of 300, with a failing TMS too, edge cases 38 of 38. Tests: `judges-26dec`, 36 more lines in `yes-or-not`.

### 2026-12-26T12:55Z, https://ndr-rescue-production-8f4de423.up.railway.app, real TMS sandbox

Version `ae0a97a`. 300 of 300 passed. Slowest hook answer: 15.8 s.

| Action | en | hinglish | hi | ta |
| --- | --- | --- | --- | --- |
| address_update | 21/21 | 22/22 | 6/6 | 6/6 |
| close_politely | 5/5 | 7/7 | 6/6 | 2/2 |
| no_promise | 1/1 | 6/6 | 4/4 | 6/6 |
| no_reply | 5/5 | 4/4 | 10/10 | 2/2 |
| opt_out | 7/7 | 3/3 | 2/2 | 3/3 |
| prepaid | 9/9 | 11/11 | 8/8 | 3/3 |
| reattempt | 31/31 | 27/27 | 21/21 | 18/18 |
| redirect | 6/6 | 4/4 | 4/4 | 4/4 |
| rto | 9/9 | 4/4 | 8/8 | 5/5 |

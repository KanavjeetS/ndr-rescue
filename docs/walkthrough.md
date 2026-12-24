# Walkthrough notes

For the author. Half the score is a 20-minute walkthrough in which you explain this code. Read one module, open its files,
then answer the five questions out loud before you look at the answers.

## The one-minute version

> A cash-on-delivery parcel fails. We hear about it from the TMS, message the customer in their language, agree one fix, read it
> back, and only after a clear yes write it to the TMS, exactly once. A language model may help to read a message. It never writes
> to the customer and never touches the TMS. Everything is on one timeline, and a person can take over at any moment.

Three ideas carry the design. If you remember nothing else, remember these:

1. **Read back, then wait for a yes.** So most misread messages cost one more message, not a wrong courier run.
2. **Save the key before sending.** So a lost answer from the TMS can be retried without booking twice.
3. **The model labels, the code decides.** So it cannot promise a refund, leak an address or book a courier.

## Twenty minutes

| Minutes | Show | Say |
| --- | --- | --- |
| 0 to 2 | Landing page | The one-minute version |
| 2 to 6 | One chat in Hinglish: "kal subah", "nahi", "shaam ko", "haan" | Nothing was written until the last word |
| 6 to 9 | The same chat in the console: timeline, proof of the outcome | Each step, the key, the TMS answer |
| 9 to 14 | `engine.ts` `route()`, then `outbox.ts` `writeAlone()` | The state machine, then the steps of a write |
| 14 to 16 | `npm run replay:chaos` | 20% errors, 20% lost answers, one booking each |
| 16 to 18 | Numbers page, `docs/eval-report.md` | What is proven, and what is not |
| 18 to 20 | What you would do next | See "Scoping trade-offs" and "Week 1" |

## 1. TMS client and rate limit

`server/src/tms/client.ts`, `rateLimiter.ts`

**What it does.** The only place that speaks HTTP to the TMS. It waits for a free slot under the rate limit, sends, retries what may
work the second time, and gives up at a deadline.

**Why it exists.** The sandbox is slow, fails at random and allows 30 calls a minute per key.

**What breaks without it.** One 500 would lose a booking. One busy minute would lock us out, and the client told us not to break the TMS.

**Rejected.** A ready-made retry library. It would hide the one rule that matters: a 429 is waited out and does not count as a try,
while a 500 does.

1. *What is retried and what is not?* 5xx, 429, timeouts and network errors are. Any other 4xx is an answer ("not served") and is returned. `TmsClient.call`.
2. *Why jitter in the waiting time?* If many calls fail together, equal waits make them all come back together. Random waits spread them. End of `call`.
3. *Why 28 calls and not 30?* A margin, because the TMS counts per clock minute and we count the last 60 seconds. Background work gets 12, so polling cannot starve a customer's booking. `RateLimiter.acquire`.
4. *Why does a tester's key get 75 seconds and our own 20?* Their test uses up the same 30 calls. Waiting for the next minute is better than a 502. `tmsFor` in `app.ts`.
5. *What does a caller see when it gives up?* `TmsUnavailable` or `RateBudgetError`. The outbox catches both and looks at the shipment before it says anything.

## 2. The write path

`server/src/writeback/outbox.ts`, key in `crypto.ts`

**What it does.** Saves a row with an idempotency key, sends, and records what came back. Every write in the system goes through `writeOutcome`.

**Why it exists.** A vendor's retry once booked a parcel twice, and couriers get penalised for that. The dangerous moment is when the
TMS did the work and its answer got lost: we cannot tell that from a failure.

**What breaks without it.** After a lost answer you must choose between booking twice and not booking at all.

**Rejected.** Call the TMS, then save. If the process dies in between, nobody knows that a call was made.

1. *How is the key made?* A hash of tenant, NDR, action and payload. The same intent gives the same key, also after a restart. `idempotencyKey`.
2. *Why is the note left out of the key?* "Call before arrival" does not make it another booking. `identity`.
3. *No answer after six tries. Now what?* `readBack` looks at the shipment. If the booking is there: `applied`. If not: `unknown`, the customer is told it is noted, never "booked", and a job tries again with the same key. `writeAlone`, `unknownWrites`.
4. *Two chats about one parcel confirm two times. Two couriers?* No. One write per shipment at a time (`withLock` on `ship:`), and the agent may not write a second outcome: `conflict`, and the desk decides. The probe showed that the TMS adds a booking for each new key.
5. *The customer says yes, the TMS is silent, then they say no?* `cancelUnanswered`: the row is `cancelled` and not retried. It may have landed, so we do not say that nothing changed. A person looks.

## 3. Checking our own writes

`server/src/reconcile.ts`

**What it does.** Two minutes after a write it reads the shipment and compares: is the write there, and are there more bookings than we made?

**Why it exists.** "The TMS answered 200" is a claim. This is the check.

**What breaks without it.** Nothing at once. You would hear about a double booking from a courier.

**Rejected.** Repairing by itself. A second booking cannot be taken back through the API, so a person has to act.

1. *Why two minutes, why not at night?* By the next courier run the shipment has moved on, and that is no mistake.
2. *Why not for the organisers' chats?* It would spend calls on their key that their test needs.
3. *What does the desk see?* The status "TMS differs" on the list, and why on the timeline. `labels.ts`, `timeline.ts`.
4. *Has it found anything on the real sandbox?* No: three writes checked on 24 December, no difference. The test creates the differences on the fake TMS.
5. *What if the budget is used up?* It stops and tries again a minute later. It is background work.

## 4. How NDRs arrive

`server/src/ingest.ts`

**What it does.** A webhook tells us at once. A poller reads the whole open list again and again. Both end in `ingestNdr`, which opens a chat once per NDR.

**Why it exists.** The kick-off call said that the webhook drops events. Speed comes from one, certainty from the other.

**What breaks without it.** With the webhook alone, some customers never get a message.

**Rejected.** Polling alone: a new NDR would wait up to a whole sweep of the feed, which takes longer as the feed grows.

1. *Could one NDR open two chats?* No: `shipments` is unique on tenant and NDR id. `upsertShipment`.
2. *Is the webhook safe? Anyone can post to it.* Its content is not trusted. We take the parcel number and read the NDR with our own key, six times a minute at most. `handleWebhook`.
3. *What happens after a restart?* The page number is saved in `kv`, so the sweep goes on. `pollOnce`.
4. *Why is "contacted within 30 minutes" low on the sandbox?* Its feed holds old NDRs, and 45% of failures are logged at night. We report the real figure.
5. *Do you message people at night?* The pilot does. It is an open question for Ritu, because quiet hours clash with the 30 minutes.

## 5. Reading a message

`server/src/nlu/`: `tidy.ts`, `rules.ts`, `dates.ts`, `address.ts`, `understand.ts`, `llm.ts`

**What it does.** Turns a message into an intent and its details. Word lists and patterns go first. If they are unsure, a model may
pick a label from a fixed list.

**Why it exists.** People write "kal shaam ko aa jao", "६ बजे के बाद" and "7/21 இல்லைங்க 7/12". Dates, pincodes and STOP must be exact.

**What breaks without it.** With a model alone: no service when it is down, and dates that are sometimes wrong. With rules alone: more
"sorry, I did not understand". On 256 unseen chats the rules alone got 71% right at first sight, and 77% with the model.

**Rejected.** An agent with tools that talks and writes by itself. You cannot prove what it will never do.

1. *What does the model get to see?* Masked text: digits become `#`, names `[NAME]`. Nothing at all when a message may say where somebody is, or while an address is the subject. `understand`, `mayLocateSomeone`.
2. *What can it return?* Four labels under a strict schema: intent, day, slot, language. It cannot write a sentence. `LlmOutput`. We ignore its language label: measured on 89 messages, it was no better than our own detection.
3. *It takes four seconds, fails, or Groq's free 100 calls a day are gone?* `extract` logs the reason, returns null, and we ask the customer again. After three unclear messages a person takes over.
4. *"My father refused it, but I want it. Come tomorrow morning."* `lastWish`: the last clause that asks for one thing counts. It is read back anyway.
5. *Who does the date arithmetic?* `dates.ts`, in Indian time. The model may say "tomorrow". It never says which date that is.
6. *Why Groq and gpt-oss-120b?* It answers in about half a second, it can be forced into our schema, and the free plan was enough to test. It is one class with one method, so another provider means changing `llm.ts` and one line in `app.ts`.
7. *Was it ever wrong?* Yes. It called "yes.. actually wait, dont do anything yet" a yes. `confirm.ts` refused it, so nothing was booked. That is why the code decides and not the model.

## 6. What counts as a yes

`server/src/nlu/confirm.ts`

**What it does.** Decides whether a message is a yes. Every word must be a yes-word, a politeness, or a repeat of what we just read back.

**Why it exists.** It is the gate in front of every write.

**What breaks without it.** "Ok wait", "yes but not now" and "is that right?" all contain a yes-word. Each would book a courier.

**Rejected.** "Contains yes". Also a model's yes on its own: it counts only if the message has a yes-word and nothing against it (`couldBeYes`).

1. *What does strict cost?* One more question now and then. A wrong yes costs a courier run, or sends back a parcel that was wanted.
2. *"Yes, please hurry", after we read an address back?* A yes. A note for the courier may stand beside it, but only as a whole phrase that ends its clause (`COURIER_NOTE`). My first version allowed single words. A tester then got "ok, send it to my father's address" through, because "send", "father" and "address" were all on the list. So: phrases, not words.
3. *How did you test the gate?* A tester who tried to trick it sent 461 messages. 296 passed, now 39 do, and those are vague ("ok so"). Two holes were in the older code too: "address sahi karo" means "correct it", and "not at home, I want it at the office" was a yes. The second came from `rules.ts`, not from `confirm.ts`. Now only `isYes` decides after a read-back.
4. *"Yes, tell him to call before coming": is that a yes?* Yes. It is a note for the courier and changes nothing we read back. The TMS gets a fixed sentence, not the customer's words. `CALL_FIRST`, and `execute` in `engine.ts`.
5. *"Yes, 411046"?* No. A number in the answer is a correction.
6. *"Yes, I want it", after "Shall I return it?"* A no to the return. `WANTS_IT` in `rules.ts`.
7. *The yes comes a day later?* The date is checked again before booking. If it has passed, we offer the next one. `execute`.

## 7. STOP

`server/src/nlu/optout.ts`, `recordOptOut` in `store.ts`

**What it does.** Finds an opt-out by a fixed list, clause by clause, saves it here first, then tells the TMS.

**Why it exists.** Legal: a customer who says STOP must not be messaged again. It cannot depend on a model.

**What breaks without it.** Either people who said STOP get messages, or "stop delaying my order" silences someone who wants a parcel.

**Rejected.** "The message contains stop". Think of "near the bus stop".

1. *The TMS is down when STOP comes?* Our own record holds at once. The TMS write is retried without a last try. `optOut`, `unknownWrites`.
2. *What about their other parcels?* Same phone, same tenant: silent too. `isOptedOut` is asked before every message and every write.
3. *Why are the organisers' chats different?* Every test NDR has the same phone number. One STOP would silence the whole test, so there it is stored per parcel.
4. *What if only the model thinks it is an opt-out?* The chat is closed politely and the TMS is not told. The list alone decides. `understand`.
5. *STOP during a takeover?* It still works. It is checked before the "a person has this chat" test. `handle` in `engine.ts`.

## 8. The conversation

`server/src/agent/engine.ts`, `templates.ts`, `store.ts`

**What it does.** A state machine: seven states, one function that routes an intent, and templates in four languages.

**Why it exists.** You can point at every sentence it can say and every step it can take.

**What breaks without it.** Then a brand hears from a customer that "your bot promised me a refund".

**Rejected.** Free text from a model. It sounds better. It cannot be approved in advance.

1. *How do you guarantee "no promises"?* All customer text comes from `templates.ts`, and a test renders every template and looks for such words.
2. *Two messages at the same moment?* `withLock` on `conv:` handles them one after the other.
3. *They ask for Sunday?* `nearestValidDate` offers one real day. We never just say no.
4. *No answer?* One reminder after two hours, two more hours, then the desk. `reminderTick` only picks chats whose `reminder_count` is 0.
5. *They want something else after it is booked?* We do not write again. The chat is marked "Wrote again" and the desk decides, because the TMS adds bookings.

## 9. Addresses and privacy

`server/src/nlu/address.ts`, `addressWords.ts`, `mask.ts`, `log.ts`

**What it does.** Splits an address into house line, landmark and pincode on our own server. Hides personal data from the model, the logs, the timeline and the console.

**Why it exists.** Legal: no phone numbers or addresses in third-party AI logs.

**What breaks without it.** An address in somebody else's log cannot be taken back.

**Rejected.** Letting the model extract addresses. It might read odd formats better, and it is not allowed.

1. *Take me through one message.* "Bhaiya likh lo, makan number 45, Shastri Nagar. Hanuman mandir ke saamne. 302016." The pincode goes first (`takePincode`). Then sentences, then commas. "Hanuman mandir ke saamne" is a landmark (`findLandmark`), "bhaiya likh lo" is talk (`withoutTalk`), what is left is the house line (`houseLines`).
2. *Why word lists and not a model?* Addresses may not go to a third party, and a model on our own server would not fit the free plan. The lists are in `addressWords.ts`, apart from the logic.
3. *How good is it?* On 160 chats it had never seen, half were saved word for word. Before this work it was one in six. Most of the rest asked again or kept a stray word.
4. *What is the worst it can do?* Save a wrong number, street or landmark. That happened in 6 of those 160 chats, each time after the scripted customer said yes to the read-back. All six are fixed. We also never fill in the old house line once the customer says they moved.
5. *How do you know the masking works?* The tests put a stand-in in the model's place and check what it was shown. The timeline also stores what the model saw.
6. *What if a pattern misses an address?* On an address NDR nothing goes to the model at all. Elsewhere, place words, capital letters inside a sentence and "a number, then two words" stop it. That is good, not perfect: say so.
7. *Can the desk see an address?* After pressing "Show full details". That press is on the timeline with a name. `pii_revealed` in `ops.ts`.
8. *A pincode that nobody serves?* We ask the TMS before reading back, five checks a minute per chat. `pincodeOk`.
9. *What is in the logs?* Codes and counts. Sensitive fields are dropped and long digit runs are masked. Errors from requests are logged without their text, which may quote a customer.

## 10. The console and the chat page

`server/src/http/ops.ts`, `chat.ts`, `web/src/`

**What it does.** The desk gets a list, one page per parcel, numbers and brand settings. The customer gets a chat page.

**Why it exists.** Fatima's desk should see only the chats that need a person. Ritu needs proof.

**What breaks without it.** Nobody trusts an agent they cannot look into or stop.

**Rejected.** WebSockets, and a state library. The server says "something changed" and the page fetches again. `live.ts` is 31 lines.

1. *What happens at "Take over"?* `human = 1`, at once, even while the agent waits for the TMS. The agent checks it before every reply.
2. *What is "Proof of the outcome"?* What the customer asked, what we read back, their yes, and the TMS key. Built from the saved messages. `evidence` in `ops.ts`.
3. *Why is the password on the landing page?* It is a public demo with test data. It is shown only while it is the default, and the organisers' chats are read-only as long as it is.
4. *Is the voice call real?* No. It is simulated in the browser and says so. A key press becomes an ordinary message, so it gets the same read-back.
5. *How does a login work without a session table?* A signed token with a 12-hour life. Changing `APP_SECRET` ends all of them. `signToken`.

## 11. The numbers

`server/src/metrics.ts`

**What it does.** Counts, straight from the database, so every figure can be checked by hand.

**Why it exists.** Ritu has to defend a cost per rescue to finance.

**What breaks without it.** "It works" stays an opinion.

**Rejected.** An analytics service. It would be one more place for customer data, for a dozen counts.

1. *What is a rescue?* A confirmed new slot, address or online payment. A confirmed return is resolved, but it is not a rescue.
2. *Is that the RTO rate?* No. RTO needs delivery results, which the sandbox does not have. Say this before they ask.
3. *Cost per rescue?* Tokens at list price plus one paid template for each opener and reminder, divided by rescues. The target is under ₹10.
4. *What did you have to assume?* The price per message, the token prices and the dollar rate. All are settings in `config.ts`.
5. *Which number would you look at first?* The share of chats that need a person, and why. It says what to build next.

## 12. The tests

`tests/`, `tools/`

**What it does.** A fake TMS that fails on purpose, the 300 sample chats, and 256 chats written by testers who had not seen the code.

**Why it exists.** The organisers' tests decide a large part of the score, and they are hidden.

**What breaks without it.** You find out on Sunday night.

**Rejected.** Testing only against the real sandbox. It cannot be told to lose an answer, and it allows 30 calls a minute.

1. *What does the fake TMS prove?* That a lost answer or a 500 never leads to two bookings. It does not prove how the real one behaves; the probe and the live replay do that.
2. *300 of 300. Is it perfect?* No. The samples come from templates. On unseen chats the first scores were 71 of 96, 57 of 80 and 54 of 80.
3. *Those scores went down, not up?* Yes. Every new set brought wording we had not seen. Word lists do not end. That is the case for the model: it fixed 16 of those chats and broke none.
4. *What did the 74 misses do?* 53 wrote nothing. 16 wrote an untidy address. One booked a wrong day, one wrote the old address, one missed a STOP in Tamil. Those three are fixed and are permanent tests. None booked twice.
5. *Did you fix the tests or the code?* The code, for the cause and not for the one sentence. 150 more messages of our own check that, many of them traps.

## 13. How it runs

`server/src/index.ts`, `app.ts`, `db.ts`, `scheduler.ts`, `Dockerfile`

**What it does.** One process, one database file, timers inside.

**Why it exists.** One thing to deploy, watch and explain.

**What breaks without it.** With several instances and this code, two of them could answer the same customer.

**Rejected.** Postgres, Redis and a queue: three more services to run for a pilot.

1. *What is the limit?* One instance. The locks and the rate limiter live in its memory. A second one would need both in a shared store.
2. *It restarts in the middle of a write?* The row was saved before sending. `retryUnknownWrites` finds it and uses the same key.
3. *What is `ctx`?* Everything a function needs: database, clock, TMS, model. Tests swap the clock and the model.
4. *A new column after a redeploy?* `addMissingColumns` in `db.ts` adds it to the old file.
5. *Why does it refuse to start without `APP_SECRET`?* It encrypts the stored TMS keys and signs the logins. A default would give both away. The first deploy failed for exactly this reason.
6. *How do you know who is calling, behind a proxy?* On Railway from `X-Real-IP`, anywhere else from the connection. On the live link the login limit did not work at first: every call came through another Railway proxy. `caller` in `throttle.ts`.

## Role-play: Ritu and the wrong reschedule

> **Ritu:** Your bot sent a courier at 7 in the evening. The customer says they asked for the morning. The brand called me.

In this order. Do not start with the technology.

1. **Own it.** "Then a courier made a run for nothing, and the brand heard it first. I am sorry. Give me the parcel number and I will show you what happened."
2. **Show, do not argue.** Open the shipment, "Proof of the outcome": the customer's message, our read-back, their yes, the TMS answer with its time.
3. **There are two cases.** Say which one it is.
   - *We read it back as evening and they said yes.* "We told them evening and they agreed. The words were clear enough for us and not for them. That is still ours to fix."
   - *They said morning and we read back evening.* "We misread this message. The read-back should have caught it and did not."
4. **Fix this parcel now.** Take over, book the right slot. "The TMS adds a booking instead of moving the old one, so your desk has to tell the courier which run counts."
5. **Prevent the next one.** "This message becomes a test today. On Friday you get the number of wrong outcomes in a sample of 50 chats."

She may push:

- *"Can you promise that it will not happen again?"* "No. I can promise that every booking shows what was asked, what we read back and who said yes, and that you can switch the action off per brand."
- *"Then what is the yes good for?"* "It turns most misreadings into one more message. It cannot stop someone from saying yes too fast. That is why I want to measure it."
- *"Switch it off."* "For this brand: Brands, untick "Book a re-attempt", save. Those chats go to Fatima's desk from now on. Do you want that for all brands?"

## Scoping trade-offs

| Left out | Why | When it would change |
| --- | --- | --- |
| Real WhatsApp | It needs a business account and approved templates. The chat page is one module, `http/chat.ts` | First, before real customers |
| Changing a booked outcome by chat | The TMS adds a booking instead of moving it | When Karan offers a cancel call |
| Repairing differences | It needs somebody to call a courier | The same |
| "Nobody came" disputes | Not one of the 300 pilot chats says it | If Fatima hears it often |
| More instances | Not needed for the pilot; the load limit of one process has not been measured | When one process no longer keeps up |
| Quiet hours | They clash with the 30 minutes | Ritu decides before real customers |

If they ask what you would cut next: the voice call. If they ask what you would never cut: the outbox.

## Week 1: what to measure

1. **Wrong outcomes.** The desk checks 50 finished chats against the proof card. This decides whether the pilot goes on. Agree the limit with Ritu before you start.
2. **Why a person was needed.** Count the hand-off reasons. The top one is the next thing to build.
3. **Reply rate** by language and by hour. It tells you about the opener and about quiet hours.
4. **Duplicate bookings and "TMS differs".** Goal: zero. One is an incident.
5. **Re-attempt success** from the TMS. The first real sign that the RTO rate will move.

## Weak points: say them first

- The live link is the only proof that counts, and it depends on the deploy. `docs/eval-report.md` says what has run where.
- New address wording: about half is saved word for word at first sight (82 of 160). The model cannot help there, because addresses never go to it. The customer sees the read-back and can correct it, and the desk can too.
- About three in ten unseen test chats failed at first. Most wrote nothing. One booked a wrong day and one missed a STOP; both are fixed, and more wording will come.
- Hindi and Tamil have not been read by a native speaker.
- `engine.ts` is about 580 lines, over our own limit of 500. The states are easier to follow in one file.

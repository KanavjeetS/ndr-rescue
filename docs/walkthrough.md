# Walkthrough notes

**Short of time? Learn [the one-page version](walkthrough-one-page.md) first.** It has the role-play, the trade-offs, week 1, the demo and the
eight likeliest questions. This file is the long version.

For the author. In the 20-minute walkthrough you explain this code. Read one module, open its files,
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
| 2 to 6 | One chat in Hinglish: "kaun bol raha hai?", "kal subah", "nahi", "shaam ko", "haan" | A fixed answer to the question. Nothing was written until the last word |
| 6 to 9 | The same chat in the console: the five steps, timeline, proof of the outcome | Each step, the key, the TMS answer |
| 9 to 14 | `engine.ts` `route()`, `outcome.ts` `execute()`, then `outbox.ts` `writeAlone()` | The state machine, the yes, then the steps of a write |
| 14 to 16 | `npm run replay:chaos` | 20% errors, a third of the answers lost, half of the retries refused, one booking each |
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
3. *Why 28 calls and not 30?* A margin, because the TMS counts per clock minute and we count the last 60 seconds. Background work gets 12, so polling cannot starve a customer's booking. The other way round was a gap that a judge found: in a busy hour customers used up everything and no new failure was read. So the feed has 4 calls of its own (`FEED_SHARE`). `RateLimiter.acquire`.
3a. *And after an outage, with thirty bookings waiting?* The retry job works from the 12 calls of the background only. And whoever writes during a retry ends it: `withLock` calls `ctx.hurry`, the open request is cut, and the write goes on later with the same key.
4. *How long do you wait?* 20 seconds for a TMS that is silent. Waiting for our turn under the rate limit is counted apart. On a tester's key both together may take 180 seconds, because their test uses up the same 30 calls: waiting out two or three used-up minutes is better than a 502. `tmsFor` in `app.ts`.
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
3. *No answer after six tries. Now what?* We read the shipment. If the booking is there: `applied`. If not: `unknown`, the customer is told it is noted, never "booked", and a job tries again with the same key. `sendAndSettle`, `unknownWrites`.
4. *Two chats about one parcel confirm two times. Two couriers?* No. One write per parcel at a time (`withLock` on `ship:`, tenant and AWB, because a parcel that failed twice has two NDRs), and the agent may not write a second outcome: `conflict`, and the desk decides. The probe showed that the TMS adds a booking for each new key.
5. *The customer says yes, the TMS is silent, then they say no?* `cancelUnanswered`: the row is `cancelled` and not retried. It may have landed, so we do not say that nothing changed. A person looks.
6. *Somebody booked this parcel in the TMS by hand, ten minutes ago. Do you book a second run?* No. Before every round of a write, also each later retry, the agent reads the shipment (`planIn`). A booked run stands in the way of a booking or a return; for an address or a payment switch only a return or a delivered parcel does. While our write waits for a TMS that is down, somebody may book by phone. If the TMS already holds another plan, we write nothing, tell the customer that it is already recorded, and the desk decides (`tms_holds_another_plan`). If the TMS does not answer this look within twelve seconds, we send nothing (`tms_write_held`). The customer hears "noted", not "booked", and the retry job looks again before it books. Our key protects against our own retries, the look against other people.
6a. *And when the desk books by hand?* It looks too (`lookForDesk`, called in `ops.ts`). If the TMS holds a run that none of our chats booked (`unknownToUs` in `writeback/plans.ts`), the desk gets a 409 and the form asks: there is one already, book a second? Only a second yes, given with that plan on the screen, goes through. We do not forbid it, because a person may know that the first run is dead. Before the ninth round a colleague's booking by phone was invisible here.
6a2. *And in a busy minute, when our 28 calls are nearly used up?* Then the desk writes nothing and reads "try again in a minute". Before the eleventh round the look gave up after 4 seconds and the booking went out all the same, without anybody knowing what the TMS held. Now `limiter.holding` in the `actions` route of `ops.ts` keeps room for two calls, the look and the write, or for none. The customer's own yes is different: nobody stands at a button, so it is held and the retry job books it a minute later.
6b. *The desk books while the TMS is down, and the brand returns the parcel in the meantime. What does the retry do?* It looks first, like for the agent (`looks` in `writeAlone`). If the TMS holds a plan that the desk had not been shown when it decided (`newSince` in `writeback/plans.ts`), nothing is sent and the desk gets the chat back. What they had seen does not stop it: a second run on purpose goes out.
6c. *We booked Wednesday, the brand returned the parcel, and the desk books Wednesday again. Same key?* No. The old key would only bring the old answer. The desk's look shows the return, so ours counts as undone (`undone` in `writeAlone`) and the write gets the next revision of the key.
7. *The first try got no answer, the second one answers 400. Refused?* Not proven. The first try may have landed. So we read the shipment before we tell the customer that it failed (`mayHaveLanded`).
7a. *What if the TMS is not down but slow, 10 seconds for every call?* The first try waits 8 seconds, the second 16, the third 24, as far as the time of the turn allows (`requestTimeoutMs * attempt` in `client.ts`). If the customer cannot wait for it, they hear "noted", and the retry job takes three times as long. Before, every try was cut off at 8 and nothing ever got through: a judge found that.
8. *The TMS was down all morning. The retry works at 3 pm, for a morning slot?* It is not sent. `timeIsOver` closes it and the desk gets the chat. A courier for a time that has passed helps nobody.
9. *One yes covered an address and a delivery time. The process dies between the two writes?* Two rows, two keys. The address row goes first. After the restart the retry job finishes what is open (`settle`, `resumeTurn` in `outcome.ts`), and the customer still hears of both. A test cuts it off at six different points.
10. *The TMS answers 200, but the answer is not about our parcel?* Not taken as written. We read the shipment, and nobody hears "booked" until the TMS shows it (`sendAndSettle`).
11a. *You had no call left to look first, and somebody else had booked?* Then two runs exist, and the answer to our own booking shows both, because the TMS sends the shipment's timeline back. We count the runs in it (`bookingsIn`, `extraRuns`). More than ours: the desk gets the chat at once. It costs no call.
11b. *Why is an answer to the same key not always a fresh look?* The TMS keeps the first answer for a key and gives it again, an hour old if need be. After an address write we use its answer to see what is booked, which saves a call. A judge proved the hole: the answer is lost, somebody books by phone, our retry gets the old answer, and we book a second run. So the answer counts as a look only when it is the first try and nothing before it can have landed (`answered` in `sendAndSettle`).
11c. *Twelve test chats at once, and only 28 calls a minute?* For eval chats only: if the chat read the parcel under a minute ago and half of the calls are gone, we skip the second look (`seenAMomentAgo`). Real customers keep it. The timeline says that it was skipped.
11d. *Thirty real customers say yes in the same minute?* Each needs a look and a write, so 28 calls are enough for 14. Before, all thirty looked, nobody could write, and nobody was booked: a judge found that. Now `holding` in `rateLimiter.ts` gives a chat room for both calls or for none. Fourteen are booked at once, the others are "noted" and booked a minute later (`lookAndSend`).
11e. *Somebody switched the order to online payment in the TMS meanwhile?* The look shows it (`lookFirst`). We send no second link and speak of no cash.
11. *A person takes over while the booking is on its way?* The write is finished and recorded, but the agent says nothing and starts no second write (`seeTakeover`). The desk reads what is open: "saved, but the customer has not been told".

## 3. Checking our own writes

`server/src/reconcile.ts`

**What it does.** Two minutes after a write it reads the shipment and compares: is the write there, and does the courier have more runs than we booked?

**Why it exists.** "The TMS answered 200" is a claim. This is the check.

**What breaks without it.** Nothing at once. You would hear about a double booking from a courier.

**Rejected.** Repairing by itself. A second booking cannot be taken back through the API, so a person has to act.

1. *Why two minutes, why not at night?* By the next courier run the shipment has moved on, and that is no mistake.
2. *Why not for the organisers' chats?* It would spend calls on their key that their test needs.
3. *What does the desk see?* The status "TMS differs" on the list, and why on the timeline. `labels.ts`, `timeline.ts`.
4. *Has it found anything on the real sandbox?* No: three writes checked on 24 December, no difference. The test creates the differences on the fake TMS.
5. *What if the budget is used up?* It stops and tries again a minute later. It is background work.
6. *The desk books a second run on purpose. Is that a difference?* No. We count the bookings that we made ourselves, and one run is never too many (`expected` in `reconcileOnce`). The desk was warned before the second one, and has to tell the courier which run counts.
7. *An address and a booking came from one yes. Which one is checked?* Both: the newest address or payment write, and the newest plan. The runs are counted once.

## 4. How NDRs arrive

`server/src/ingest.ts`

**What it does.** A webhook tells us at once. A poller reads the whole open list again and again. Both end in `ingestNdr`, which opens a chat once per NDR.

**Why it exists.** The kick-off call said that the webhook drops events. Speed comes from one, certainty from the other.

**What breaks without it.** With the webhook alone, some customers never get a message.

**Rejected.** Polling alone: a new NDR would wait up to a whole sweep of the feed, which takes longer as the feed grows.

1. *Could one NDR open two chats, or none?* Not two: `shipments` is unique on tenant and NDR id (`upsertShipment`). Not none: the parcel and its chat are stored in one transaction (`db.atomic`), so a crash between them leaves nothing and the next sweep brings it again.
2. *Is the webhook safe? Anyone can post to it.* Its content is not trusted. We take the parcel number and read the NDR with our own key, six times a minute at most. `handleWebhook`. We answer the TMS first and read afterwards, so a slow TMS never makes the sender wait and send again.
2a. *The desk settled it by phone, in the TMS itself. Does the customer still get a reminder?* No. Before the reminder we read the shipment. If a plan is there, the chat closes with `settled_in_tms`. `reminderTick`.
3. *What happens after a restart?* The page number is saved in `kv`, so the sweep goes on. `pollOnce`.
3a. *Your TMS key is revoked on Friday night. Who notices?* The log has a line for every failed sweep, and `/health` and the Numbers page show when the feed was last read. Nobody is called: a monitor on `/health` would be the next step.
4. *Why is "contacted within 30 minutes" low on the sandbox?* Its feed holds NDRs that were days old when we first saw them. We report the real figure.
5. *Do you message people at night?* The pilot does. It is an open question for Ritu, because quiet hours clash with the 30 minutes.

## 5. Reading a message

`server/src/nlu/`: `tidy.ts`, `plainly.ts` (says a few wordings in a plainer way first), `reading.ts` (what a message holds), `rules.ts` (the steps and their order), `readBackReply.ts` and `addressReply.ts` (the two long steps), `talk.ts`, `secondThoughts.ts`, `dates.ts` with `hours.ts` and `dayWords.ts`, `wishes.ts`, `understand.ts`, `llm.ts`. Addresses are section 9, the yes section 6, notes for the courier section 6b

**What it does.** Turns a message into an intent and its details. Word lists and patterns go first. If they are unsure, a model may
pick a label from a fixed list. A message that asks for nothing ("hi", "who is this?", "nobody came") gets the intent `talk` and one
of 35 topics.

**Why it exists.** People write "kal shaam ko aa jao", "६ बजे के बाद" and "7/21 இல்லைங்க 7/12". Dates, pincodes and STOP must be exact.

**What breaks without it.** With a model alone: no service when it is down, and dates that are sometimes wrong. With rules alone: more
"sorry, I did not understand". On 256 unseen chats the rules alone got 71% right at first sight, and 77% with the model.
Without `talk.ts`: "hi" and "how much do I pay?" got that same "sorry", and the third one sent the chat to the desk.

**Rejected.** An agent with tools that talks and writes by itself. You cannot prove what it will never do.

**The order of the rules** (`readMessage` in `rules.ts`, twelve lines you can show on one screen; the first step with an answer wins):

| Step | Looks for | Why here |
| --- | --- | --- |
| 1 | STOP | The law. Nothing may come before it |
| 2 | An answer to our read-back: yes, no, a person (`toReadBack`) | The only place that leads to a write |
| 3 | The part of the address we just asked for | "7" is a house number only after we asked for one |
| 4 | A wish for a refund or discount | It must get "I can't", also beside another wish |
| 5, 5a, 5b | An address, or "we moved" | House numbers look like dates and hours |
| 5c | A refusal with something else beside it | The last clear wish counts; without one we ask |
| 5d | Everyday talk (`everydayTalk`) | Last of the wishes: a request always wins over a question |
| 6 | An insult with no request in it | Anger with a request is served |
| 7, 8 | A plain yes or no; one clear outcome | |
| 9 | Several at once, or nothing | Unsure: the model may label it, or we ask |

1. *What does the model get to see?* Masked text: every digit becomes `#`, and every word that is not on our own list of everyday words becomes `[word]` (`maskForLlm`, `vocabulary.ts`). So a name we have never heard of is hidden too: the list says what may pass, not what must go. Nothing at all is sent when a message may say where somebody is, or while an address is the subject. `understand`, `mayLocateSomeone`.
2. *What can it return?* Five labels under a strict schema: intent, topic, day, slot, language. It cannot write a sentence. `LlmOutput`. The topic is one of 34: all of `TOPICS` in `types.ts` except `note`, because a note has to be one of our fixed phrases. `talk` with the topic `none` becomes `off_topic`, and we steer back to the delivery (`understand`, template `redirect`). We ignore its language label: measured on 89 messages, it was no better than our own detection.
3. *It takes four seconds, fails, or Groq's free 100 calls a day are gone?* `extract` logs the reason, returns null, and we ask the customer again. After three unclear messages a person takes over.
4. *"My father refused it, but I want it. Come tomorrow morning."* `lastWish` in `wishes.ts`: the last clause that asks for one thing counts. It is read back anyway.
5. *Who does the date arithmetic?* `dates.ts`, in Indian time. The model may say "tomorrow". It never says which date that is.
6. *Why Groq and gpt-oss-120b?* It answers in about half a second, it can be forced into our schema, and the free plan was enough to test. It is one class with one method, so another provider means changing `llm.ts` and one line in `app.ts`.
7. *Was it ever wrong?* Yes. It called "yes.. actually wait, dont do anything yet" a yes. The code refused it, so nothing was booked. Since then the rule is stricter: after a read-back a model's yes never counts, see section 6.
8. *The customer asks "is this a scam?". Who reads it, and who writes the answer?* Code, both times. `topicOf` in `talk.ts` goes through a fixed table of whole phrases (`TOPICS`) and finds the topic `safe`. The answer is a fixed sentence in `answers.ts`. No model is asked. A bare "hi" is the one topic outside the table: `read` in `reading.ts` sets `greeting` when nothing is left after the greeting. Before, the word "scam" counted as an insult and closed the chat (the list is `ABUSE` in `abuse.ts`). Now a doubt or a name never closes a chat: "are you scammers?" gets an answer, "tum log chor ho" closes it.
9. *What if a question hides a request?* The request wins. Talk is looked for last (`everydayTalk` in `rules.ts`), and only when no outcome was found, so "kitna dena hai? kal shaam ko aa jao" is a reschedule. Then the phrase is cut out of the message (`withoutTalk`) and what is left is read once more. A no-word left after a read-back is a no ("no, I am busy tomorrow"). The word "stop" anywhere means it is never talk. "Come" or "bhej do" beside a day the rules cannot read ("come nxt wk") makes the reading unsure, so the model may look. Two traps the other way: "kal batata hu" books no day (`TELL_LATER` is cut out before a day or slot is read), and "ek minute" while we wait for a landmark is not stored as the landmark (step 3). `tests/talk.test.ts`.
9a. *Your first version of this was broken. How do you know, and what changed?* I gave it to an independent tester with 665 messages written before the first run. It read 98 of 255 requests wrongly, 45 of them requests the older rules had right. The worst: after a read-back, "not tomorrow, I am travelling" was answered as small talk, the read-back stayed open, and the next "ok" booked the delivery. Four changes: talk moved to the last place and reads the rest of the message; a slot named in its own clause stays a slot when a time question follows (`WINDOW`, clause by clause); a refusal is read with the return-policy question cut out (`strip(RETURN_RULES, s)`) and not switched off by it; an insult stays an insult when a doubt stands beside it. Now 16 of 255 are off my tester's expectation and none of them is a confident talk reading. Every fault is a test.
9b. *"Third time I am saying STOP." Is that a STOP?* Yes, since this fix. `optout.ts` takes a clause that is only "stop" plus filler words. "Third", "time", "kitni baar bolu" are now such words, so a STOP said in anger is still a STOP. "Stop delaying my order" is not: "delaying" gives the stop another object.
10. *Why does "call me" go to a person?* The agent cannot phone anybody, so it must not answer as if it could. `CALL_ME` in `severalWishes` (`rules.ts`) gives the intent `person`, and `route` passes the chat to the desk (`customer_asked`). "Call before you come" is a note for the courier, not this (`asksForACall`). Beside a time or an address, the request wins.
11. *"Ok Thursday, but not in the morning." What happens?* The day stays, the time goes, and we ask "afternoon or evening?". `noWish` in `rules.ts` puts what they speak against into `not` (`ruledOutSlots`, `ruledOutDays`), and `reschedule` in `visit.ts` drops only that half of the open time. The refused time is kept in `pending.notSlots`, so neither the next question nor the buttons offer it again. Before, the same morning was read back once more, and the next "yes" booked it.
11z. *The order is on online payment, and the customer says "no, cash"?* The API cannot switch back. `wantsCashAgain` in `payment.ts` tells them so once, flags the chat for the desk, and a time they named in the same message is still read back.
12. *What was the worst thing the last blind round found?* In Tamil "also" is an ending on the word: "நாளைக்கும் வேண்டாம்" is "tomorrow also not". The ending stood between the day and the "not", so the day they refused was read back. `withoutAlso` in `dayWords.ts` takes the ending off before we look for a "not".
13. *Why is the reading apart from the deciding?* `read` runs once and decides nothing: which day, which time, is it a refusal, what topic. The steps only look at that. So "why did it do that?" has two questions, each with one place to look: did we read it wrongly, or did the wrong step answer first? It was one function of 800 lines until 26 December. I split it only after recording 933 test chats, and compared every reply afterwards: all the same.
14. *They say "no wait, I want it" after the return is written?* The agent may not write a second outcome. It says that the message is with the team, and the desk gets the chat (`turned` in `afterOutcome`, `smallTalk.ts`). Before, that message got no answer at all: a blind tester found it.
15. *"I have paid already", on a cash order?* We cannot see payments, and we do not contradict them. The desk is told to check, the chat goes on, and the booking no longer says "keep the cash ready" (`saysPaid` in `courier.ts`).
16. *They send a card number or a UPI PIN?* The reply says never to share it, with us either. Nothing in the message is read, so "my UPI PIN is 1234" is no pincode (`secret`, first line of `noWish`).
17. *Why rules and not a model, in 2026?* (The question to expect. Two minutes.) Four reasons. **One mistake costs a courier run,** so what triggers a write must be the same every time and explainable from a line of code. **The text is private:** an address may not leave us, and masked text is all a model gets, so it would guess at half the message. **Limits:** the free calls of a day can run out, and did in one of our live runs; the rules answer in milliseconds, also when the model is down. **And I measured it:** on 256 unseen chats rules alone had 182 right, rules and model 198, none broken. So the model has the job it is good at: a message the rules cannot place. It returns an intent from a fixed list, never a sentence and never a yes. *What does it cost me?* Many word lists, and each round of testers still finds wording that is missing. With more time and an agreed place to run a model inside India, I would let it read first and keep the gate, the read-back and the templates as they are.
18. *"Ok send it" after "shall I return it to the brand?" Send it where?* We cannot know, and one answer sends a wanted parcel back. So the return is taken off the table and we ask which of the two it is (`keepOrReturn` in `engine.ts`, sentence `keep_or_return`).
19. *"Is delivery free tomorrow evening?"* Two things in one: a promise we may not give, and a time. We say no to the first and read the second back (`forUs` in `rules.ts`, case `promise` in `engine.ts`). "Tomorrow only if it is free" is a condition, so there no time is taken. A judge found that we once answered "Sure".

## 6. What counts as a yes

`server/src/nlu/confirm.ts` (is this a yes?), `yesAnd.ts` (a yes and something more)

**What it does.** Decides whether a message is a yes to what we just read back. `isYes`: every word is a yes-word, a politeness or a repeat
of the read-back. `agreesInOwnWords`: the same outcome in their own words, or its reason ("online kar do, cash nahi hai").
`namesItAgain`: the outcome named again with one or two words we do not know, if nothing in it could change the outcome. `yesAnd`: a yes with a note or a question beside it.
"Book it", "tomorrow evening" or "wapas bhej do" say the same outcome again without a yes-word: each is a yes to its own read-back and to no other (`restated` in `isYes`).

**Why it exists.** It is the gate in front of every write.

**What breaks without it.** "Ok wait", "yes but not now" and "is that right?" all contain a yes-word. Each would book a courier.

**Rejected.** "Contains yes". Also the model's yes. At first it counted when the message had a yes-word and nothing against it. Now it never does, see question 9.

1. *What does strict cost?* One more question now and then. A wrong yes costs a courier run, or sends back a parcel that was wanted.
2. *"Yes, please hurry", after we read an address back?* A yes. A note for the courier may stand beside it, but only as a whole phrase that ends its clause (`COURIER_NOTE`). My first version allowed single words. A tester then got "ok, send it to my father's address" through, because "send", "father" and "address" were all on the list. So: phrases, not words.
3. *How did you test the gate?* A tester who tried to trick it sent 461 messages. 296 passed, now 39 do, and those are vague ("ok so"). Two holes were in the older code too: "address sahi karo" means "correct it", and "not at home, I want it at the office" was a yes. The second came from `rules.ts`, not from `confirm.ts`. Now only `confirm.ts` and `yesAnd.ts` decide after a read-back.
4. *"Yes, tell him to call before coming": is that a yes?* Yes. It is a note for the courier and changes nothing we read back. The TMS gets a fixed sentence, not the customer's words. `yesAnd`, and section 6b.
5. *"Yes, 411046"?* No. A number in the answer is a correction.
6. *"Yes, I want it", after "Shall I return it?"* A no to the return. `WANTS_IT` in `ruleWords.ts`, used in `toReadBack`.
7. *The yes comes a day later?* The date is checked again before booking. If it has passed, we offer the next one. `execute`.
8. *"Yes" to a read-back of an address and a time together. What did they agree to?* To both, because both were in the sentence we read back. If the time was named only beside the yes, it gets a read-back of its own. `settle`.
9. *Why can the model never say yes?* A yes is the only thing that sends a courier, so I want to point at the line that allowed it. With a model I could only say that it is usually right, and it did once call "yes.. actually wait" a yes. After a read-back its yes becomes "unclear, but a yes was heard" (`understand.ts`), and we read the outcome back once more. It costs one message.
10. *"Yes. How much do I pay?" Yes or question?* Both. `afterYes` cuts the message behind the opening yes, `beside` judges the rest. The question changes nothing that we book, so we book and answer it in the same message (`besideTheYes`). "Ok, how much is it?" is only a question: a mild word in front says that they have read us.
11. *What may not stand beside a yes?* A condition ("if he comes before 6"), an amount ("only 500"), another day, a new hour, a doubt ("who is this?"), "the plan changed" (`PLANS_CHANGED`), half in cash and half online (`HALF`), signs of losing interest, a rest that we do not understand. Beside a yes to a return only thanks and complaints may stand, because a return is final.
12. *"Yes, but the wedding function thing." What do you say?* "Sorry, I didn't follow the last part", and the read-back again. If it happens again: "A simple YES is enough." The third time the desk gets the chat. We never guess. Templates `yes_heard` and `yes_heard_again`, `MAX_UNCLEAR` in the engine.
13. *They say "cancel this", we ask "shall I return it?", they say "no no". And now?* `pending.before` still holds what was open. We say that nothing is changed and ask that question again. The next yes belongs to that question, not to the return.
14. *"Let me think." Then "ok".* The "ok" may only mean "fine, later". So it is read back once more before we write (`route`, case `yes`).
15. *How good is the gate?* Two lists by testers who had not seen the code, first runs. List 1: 155 of 155 messages that are no yes were held back, 84 of 160 yeses taken at once. List 2: 219 of 220 and 48 of 140. So one wrong yes in 375, and more than half of the real ones got one more question. After work on those lines it is 133 of 160 and 86 to 88 of 140, with none let through. Those figures are tuned, so I do not quote them as quality.
16. *Where is the gate weakest?* In `namesItAgain`. "Yes, book it" plus one or two words that we do not know is a yes (never after an address, and never when the outcome is not named again), unless one of them is on the list of words that could change it (`TROUBLE`), or there is a digit or a question mark. A change said in a word missing from that list would pass. The read-back came before it, and the desk can correct it, but the courier may have run.
17. *"Yes, when? I am leaving town." Why is that no yes any more?* `OTHER_PLANS` in `yesAnd.ts`: no money left, a train to catch. The yes is asked again, because the rest speaks against the visit. A blind tester got it booked on 26 December.
18. *After "shall we return it?", what does "हाँ वापस आ जाओ" do?* It keeps the parcel. "Wapas" means back: "bhej do" sends it back, "aa jao" asks us to come back (`BRING_BACK` in `confirm.ts`). A return is final, so this one is worth knowing by heart.
19. *"I am busy tomorrow evening", as an answer to our offer of tomorrow evening?* The evening is ruled out and we offer morning or afternoon (`AVOIDED` in `hours.ts`). Until 26 December it was read as naming that time, and booked. I found it while fixing something else; no test or judge had.
20. *"Any time", after we offer tomorrow evening?* A yes: our time is one of them (`ANY_TIME_AT_ALL` in `confirm.ts`). "Any time?" and "any time after 6" are not. After "shall we return it?" it means nothing.
21. *"Yes maybe", "haan shayad"?* We say that they do not sound sure and that nothing is fixed, and ask once more (`IN_DOUBT`). "Yes, I will go to court" is no yes either: `ANGRY` in `yesAnd.ts`.
22. *"She said yes", after "let me ask my wife"?* A yes for a booking, never for a return (`THEY_AGREE`).
23. *"Any discount if I pay online?", after we read back online payment?* No yes. "Pay online" names the outcome again, and for one version that was enough: a judge got the switch written by asking about money. Now a message that only names the outcome (`ONLY_NAMES_IT` in `confirm.ts`) needs a real yes-word before a question may stand beside it.
24. *"Yes, 500 only, right?", for an order of 799?* We answer with 799 and ask again (`anotherAmount` in `engine.ts`). They would have agreed to a price that we do not ask for. "Yes, 799 only?" is a yes.

## 6b. Wishes for the courier

`server/src/nlu/notes.ts`, `phoneBell.ts`, `hours.ts`, `server/src/agent/courier.ts`

**What it does.** Hears "call me first", "don't ring the bell", "my wife will take it" or "after 6", and puts it into the note of the booking.

**Why it exists.** People agree to a time and add how it should happen. If we drop that, they find out at the door.

**What breaks without it.** "Yes, call me first" is either refused as unclear, or booked while the wish is lost.

**Rejected.** Copying the customer's sentence into the note. It may hold a name, a phone number or an insult. The note is made of ten fixed sentences and an hour (`FOR_THE_COURIER` in `outbox.ts`).

1. *How is "don't ring the bell, just call" read?* `phoneBell.ts` goes word by word: phone or bell, a "not", a sign that the courier is meant. A word that is not on its lists ends the run, so "nobody called me" and "bell kharab hai" hold no wish.
2. *"Call me" and "call me before you come"?* The first is meant for us, and the agent cannot phone: a person gets it (`asksForACall`). The second is for the courier.
3. *They say "call first" and later "no, don't call".* `courierNotes` reads the whole chat again, and of two opposite wishes the last one counts.
4. *"After 6." Do you promise that?* No. The TMS books three slots and no hours. We say once that we pass it on and cannot fix an exact time (`lead_hours`), and the note says "Would like it after 6 pm". A yes that repeats the same hour is a yes, another hour is read back first.
5. *Why are notes not part of the idempotency key?* The same day and slot with another note is still the same courier run. `identity`.
6. *And a wish without a booking, or after it?* Then no write can carry it. The chat gets the flag `note` and we say that the team has it. "Did you note the bell?" is answered from what was saved (`readsTheNote`).
7. *"Do not give it to the watchman."* Its own note, `only_me`, and it is looked for first: the words are the same as in "give it to the watchman", and before the last judges' round we told the courier the opposite of what they asked. If they name another person beside it ("not the guard, my wife will take it"), that person counts. "Careful, there is a dog" is a note too, looked for before "careful", which alone means the parcel.
8. *"Yes, gate no 2." Is the gate passed on?* Only that there is one: "our desk can tell you which". The number may be a piece of an address, and the note goes out without the address read-back. `GATE` in `notes.ts`. Two notes joined by "and" both go out: the "and" left between them is dropped in `beside`, because "and?" alone means an impatient customer.

**Weak point.** The note reaches the TMS. Whether the courier reads it, nobody has checked. Say that before they ask.

## 7. STOP

`server/src/nlu/optout.ts` (what is a STOP), `server/src/agent/stop.ts` (what happens then), `recordOptOut` in `store.ts`

**What it does.** Finds an opt-out by a fixed list, clause by clause, saves it here first, then tells the TMS.

**Why it exists.** Legal: a customer who says STOP must not be messaged again. It cannot depend on a model.

**What breaks without it.** Either people who said STOP get messages, or "stop delaying my order" silences someone who wants a parcel.

**Rejected.** "The message contains stop". Think of "near the bus stop".

1. *The TMS is down when STOP comes, or answers 403?* Our own record holds at once. The TMS write is retried without a last try, also after a refusal: a booking that is refused is over, a STOP is a duty (`sendAndSettle`). If it has not got through after two hours, the desk sees the chat (`STUCK_MS` in `scheduler.ts`). `optOut`, `unknownWrites`.
2. *What about their other parcels?* Same phone, same tenant: silent too, and the TMS gets an opt-out for each open one (`stopTheOthers` in `stop.ts`). Those chats end without a word and the desk sees them, because nobody may ask what should happen to the parcel. `isOptedOut` is asked before every message and every write. The same happens whoever hears the STOP first: the customer's message, the button "Stop all messages" at the desk, or the TMS itself (`stoppedInTms`, when a look or a refused write tells us that they opted out somewhere else).
3. *Why are the organisers' chats different?* Every test NDR has the same phone number. One STOP would silence the whole test, so there it is stored per parcel.
4. *What if only the model hears an opt-out?* We go silent at once, on all their parcels, and the desk gets the chat (`guessOptOut`). The TMS never takes an opt-out back and a model can be wrong, so it is told only when a person presses "Stop all messages". Take over and hand back lifts it.
5. *STOP while a booking is on its way to the TMS?* The booking is stopped if it has not gone out: `writeAlone` asks `isOptedOut` again right before it sends. If it has gone out, the customer still gets no further message. The STOP does not queue behind the message before it, which may wait 20 seconds for the TMS: `hearStop` in `stop.ts` stores it the moment it arrives.
5a. *"STOP I never ordered this." Opt-out or return?* Opt-out (`KEYWORD_IN_FRONT`). A judge found on 25 December that ten of 17 such messages got another question, and one ended in a return. STOP in capitals in front counts now, unless the next word is what to stop ("STOP the return", "STOP DELAYING"). The order itself is then for the desk or the next courier run: we may not ask.
6. *STOP during a takeover?* It still works. It is checked before the "a person has this chat" test. `handle` in `engine.ts`.

## 8. The conversation

`server/src/agent/`: `engine.ts` (what one message leads to), `addressStep.ts` and `payment.ts` (the two steps with several questions), `turn.ts` (the only ways to speak or hand over), `outcome.ts` (after the yes),
`stop.ts`, `contact.ts` (opener, reminder), `smallTalk.ts` (everyday talk), `templates.ts`, `openers.ts` and `answers.ts` (every sentence), `store.ts`

**What it does.** A state machine: seven states, one function that routes an intent, and templates in four languages. Everyday talk
gets a fixed answer from the shipment, and then the open question again (`talk`).

**Why it exists.** You can point at every sentence it can say and every step it can take.

**What breaks without it.** Then a brand hears from a customer that "your bot promised me a refund".

**Rejected.** Free text from a model. It sounds better. It cannot be approved in advance.

1. *How do you guarantee "no promises"?* All customer text comes from `templates.ts` (the answers in `answers.ts` are spread into it), and a test renders every template and looks for such words.
2. *Two messages at the same moment?* `withLock` on `conv:` handles them one after the other.
3. *They ask for Sunday?* `nearestValidDate` offers one real day. We never just say no.
4. *No answer?* One reminder after two hours, two more hours, then the desk. `reminderTick` only picks chats whose `reminder_count` is 0.
5. *They want something else after it is booked?* We do not write again. The chat is marked "Wrote again" (flag `wrote_again`) and the desk decides, because the TMS adds bookings. A question such as "when will it come?" is no change: the agent answers it from the saved booking (`afterOutcome` in `smallTalk.ts`). "Thanks" gets a short reply, "ok" gets none.
6. *Why not let the model answer small talk? It would sound more human.* Rule 3: the model never writes to the customer. A free answer to "how much do I pay?" can be wrong, and a friendly one can promise something. So each topic has fixed sentences in four languages (`ANSWERS` in `answers.ts`). They are written like a person at a good company would say them, and that is a matter of writing, not of the model: critics marked every stiff line, we rewrote it, and testers who did not know which version was which compared old and new (`docs/eval-report.md`). `talk` in `smallTalk.ts` fills in only facts from the shipment: brand, item, the last four characters of the AWB, the cash to pay, the day of the last attempt (`attemptLabel`: "today", "yesterday", "on 24 Dec"). Then the open question comes back: the first question in fewer words (`NUDGE`), or the read-back if one is open (`currentQuestion`).
7. *The customer says nobody came. What do you do, and what do you not do?* We say sorry, say what our record shows, and say that it is noted (`talk_not_attempted`). We do not argue, do not admit a fault we cannot check, and write nothing to the TMS. The note is the timeline event `attempt_disputed`. It holds the topic, never the text. The desk sees it in yellow, the Numbers page counts such chats, and the chat goes on.
8. *Can talk go round in circles for ever?* No. Talk does not count towards the three misses, so seven different questions in a row stay with the agent (tested). But `send` looks at the last two agent messages: the same text a third time goes to the desk (`going_in_circles`). "hi", "hello", "hi" ends there. A real miss is said in other words the second time, with the way to a person (`clarify_again`).
9. *Does it say the same thing twice?* The answer names what it answers, and the question after it is shorter each time (`NUDGE`). If the customer says "tomorrow is fine" after we asked for a time, the agent offers the first open slot itself instead of asking again (`ask`).
10. *A brand has switched returns off and the customer wants one?* The agent never offers what the brand does not allow, also in quick replies and in small talk (`allowed_actions`). The desk gets the chat (`refused_desk`).
11. *They want it next week, and the TMS takes three days?* We offer the last day once. If that does not suit, we ask whether somebody else could take it, and then a person gets the chat (`wants_a_later_day`).

## 9. Addresses and privacy

`server/src/nlu/address.ts`, `landmark.ts`, `addressPieces.ts` (steps the two share), `addressLine.ts` (the house line), `addressReply.ts` (when a message is about the address), `addressFix.ts` (corrections), `addressWords.ts`, `mask.ts`, `log.ts`

**What it does.** Splits an address into house line, landmark and pincode on our own server. Hides personal data from the model, the logs, the timeline and the console.

**Why it exists.** Legal: no phone numbers or addresses in third-party AI logs.

**What breaks without it.** An address in somebody else's log cannot be taken back.

**Rejected.** Letting the model extract addresses. It might read odd formats better, and it is not allowed.

1. *Take me through one message.* "Bhaiya likh lo, makan number 45, Shastri Nagar. Hanuman mandir ke saamne. 302016." The pincode goes first (`takePincode`). Then sentences, then commas. "Hanuman mandir ke saamne" is a landmark (`findLandmark`), "bhaiya likh lo" is talk (`withoutTalk`), what is left is the house line (`houseLines`).
2. *Why word lists and not a model?* Addresses may not go to a third party, and a model on our own server would not fit the free plan. The lists are in `addressWords.ts`, apart from the logic.
3. *How good is it?* On 160 chats it had never seen, half were saved word for word. Before this work it was one in six. Most of the rest asked again or kept a stray word.
4. *What is the worst it can do?* Save a wrong number, street or landmark. That happened in 6 of those 160 chats, each time after the scripted customer said yes to the read-back. All six are fixed. We also never fill in the old house line once the customer says they moved.
5. *How do you know the masking works?* The tests put a stand-in in the model's place and check what it was shown. The timeline also stores what the model saw. It used to be a list of patterns to hide, and a judge got a name and a street past it. Now it is a list of words that may pass, so what we did not think of is hidden.
6. *What does hiding so much cost?* The model sees "[word]" where a rare word was and sometimes cannot place the message. Then we ask the customer again. A question too many is cheaper than a leaked name.
7. *Can the desk see an address?* After pressing "Show details". That press is on the timeline with a name. `pii_revealed` in `ops.ts`.
8. *They send the address in three messages?* `address` in `addressStep.ts` keeps each piece, asks for what is missing, and reads the whole address back once. "No landmark here" is accepted. A Google Maps link is not an address: we say that we cannot use it and ask for the words.
9. *A pincode that nobody serves?* We ask the TMS before reading back, five checks a minute per chat. `pincodeOk`.
10. *What is in the logs?* Codes and counts. Sensitive fields are dropped and long digit runs are masked. A failed request is logged without the error's text, which may quote a customer. A failed background job is logged with it, digits masked.
11. *"203, not 302." Which part changes?* `fixAddress` finds the one piece that is meant and swaps it. If it cannot tell which one, it leaves the address alone and we read it back again. A wrong guess would send the courier to another door.
12. *"Only the address, the day I will tell you later."* The time that we had read back with the address is dropped (`noVisit`), and only the address is read back again.
12a. *They agreed a time, and then the address turns out to be wrong. Is the time lost?* No. It waits beside the address (`Visit.waits`) and is not part of that read-back. Once the address is saved we ask "shall I book it?" for the time, and that needs its own yes.
13. *Did the last round of work help?* On three new sets of messages, first run, old code against new: 28 and 28 of 42, 22 and 25 of 41, 28 and 32 of 40. Better, not solved. A later batch of 30 got 27 at first sight.

## 10. The console and the chat page

`server/src/http/ops.ts`, `chat.ts`, `server/src/desk.ts`, `agent/call.ts`, `web/src/` (`pages/`, `motion.tsx`, `live.ts`, `styles/`)

**What it does.** The desk gets a list, one page per parcel, numbers and brand settings. The customer gets a chat page. Above the list,
one bar shows every chat in five stages, and each part of it filters the list (`Mix`). A parcel's page shows five steps from "Customer
messaged" to "Saved in the TMS" (`Steps`).

**Why it exists.** Fatima's desk should see only the chats that need a person. Ritu needs proof.

**What breaks without it.** Nobody trusts an agent they cannot look into or stop.

**Rejected.** WebSockets, and a state library. The server says "something changed" and the page fetches again. `live.ts` is 93 lines.
The "Live" dot in the header needs one flag that two components share. It lives outside React, and `useLiveStatus` reads it
(`useSyncExternalStore`). Also rejected: Next.js and an animation library, see question 6.

1. *What happens at "Take over"?* `human = 1`, at once, even while the agent waits for the TMS. The agent checks it before every reply.
2. *What is the card "Proof"?* What the customer asked, what we read back, their yes, and the TMS keys that this yes covered. One card per outcome, built from the timeline, where the engine notes each yes as an event of its own. `proofsOf` in `desk.ts`.
3. *Why does the console open without a password?* It is a public demo with test data, and the password used to be printed on the start page anyway. One yes, and you are "Guest 4821": a number per browser, because a chat is held under a name (`Enter.tsx`). The organisers' chats are read-only as long as the desk is open. Set `OPS_PASSWORD` and the form is back: `asGuest` in `ops.ts` is the one line that decides.
4. *Is the voice call real?* No. It is simulated in the browser and says so. It rings once, while our reminder is the last message in the chat, also when the customer had written before it (`ringsByItself` in `call.ts`), and the customer decides by keys: 1 deliver, then a day, then a time, then the read-back and 1 for yes; 2 return; 3 a person; 8 STOP. A key becomes the sentence a customer would type (`SAID` in `call.ts`), so the read-back, the yes and the write are the chat's own. The browser sends back which step it was in: if the chat has moved on, the key does nothing and the call says where things stand.
4a. *Two people at the desk open the same chat?* One of them holds it. The name is on the list and on the page, the other can take it from them, and that is on the timeline (`setOwner` in `store.ts`). The list shows the longest wait first and says whose turn it is. A chat can be closed by hand with a reason. Nobody checks the names: guests get a number, a real desk types a name beside one shared password, so it is good order, not security. Real accounts come before real customers.
4b. *What do the flags on the list mean?* Each says why a chat is back although it looked finished. "Wrote again": something is open after the outcome was saved. "TMS differs": the TMS does not show our write, or the courier has more runs than we booked. "Complaint": a booking does not clear it, a person has to read it. "Note for courier": a wish that no booking carries. "Fewer messages": they want the parcel but no more messages, so it is booked and the desk decides whether that is a STOP. `needOf` and `FLAG` in `labels.ts`.
5. *How does a login work without a session table?* A signed token with a 12-hour life. Changing `APP_SECRET` ends all of them. `signToken`.
6. *Why no Next.js, and no animation or chart library?* The app is one React page, served by the same Node process as the API. Moving it to Next.js two days before the deadline would put the live link at risk and gain nothing. The motion we need is small: numbers that count up, a ring that fills, bars that grow, rows that rise in, a row that flashes when it changes. That is 65 lines of hooks in `motion.tsx` and a few CSS keyframes (`rise`, `pop`, `grow`, `pulse` in `base.css`). `useCountUp` moves a number with `requestAnimationFrame`, fast at first and slow at the end, starting from the number on screen. Short enough to explain line by line.
7. *How does a row know that it changed?* `ShipmentRow` joins state, outcome, flag, takeover and the two last-message times into one string. `useChanged` keeps the last string in a ref. When a fetch brings another one, it is true for 1.6 seconds and the row gets the class `changed` (keyframe `flash` in `console.css`). Not on the first render, so a fresh list does not flash.
8. *What does a user with reduced motion see? And one who cannot tell red from green?* The final state at once: `still` in `motion.tsx` asks for `prefers-reduced-motion`, and one rule in `base.css` switches every animation and transition off. The five stage colours (`--st-*`) were checked for colour-blind readers (the comment in `base.css` says how), and each stage has its name and its count as text. The bar is hidden from screen readers. The buttons under it do the same job.

8a. *Why these colours?* Four shades of one cake: cream is the page, white the card, brownie the text and the main button, caramel means "you are needed" or "you are here". So the eye finds the one orange thing on the list. The gradient is an ornament and never lies behind text. In black and white every status still reads, by its icon and words (`Tag` in `icons.tsx`).
9. *The customer writes Tamil and the desk agent does not read it. What helps?* Two things. Under each Hindi or Tamil message stands a gist in English, such as "Wants it on Tue, 29 Dec in the evening". It is what the agent understood when it read the message; what came in while a person had the chat is read by the same rules when the page is shown (`readingsOf` in `desk.ts`). No model is asked and nothing is stored. And above the reply field are ready replies in the customer's language (`readyReplies`), taken from `render` like everything the agent says. A click only fills the field; the person presses Send.
10. *What does a visitor see when the sandbox is down?* The start page says since when it gives no new test parcels, and links to finished chats (`failing_since` in `http/demo.ts`). It is stored and cleared by the first parcel that works. Until then new chats, calls and the Demo menu run on our stand-in (`tms/standIn.ts`): the fake TMS of our tests, started inside the server when the first visitor asks for it.
10a. *Is that not cheating?* It would be, if we did it in silence. The page says it above the button, before the click; it is refused while the sandbox works, and the chat and the desk both say "stand-in". The agent, the outbox and the desk behind it are the real ones; only the courier system is a copy. A tenant with `stand_in_url` goes there and all others go to the real TMS. After a restart the stand-in has forgotten its parcels, so an old chat gets a clear 404 and goes to the desk.
11. *How are the screens tested?* `npm run test:web`: a real Chrome plays six stories against the whole app in memory: a customer books, the desk takes a chat over and replies, the desk books by hand, a colleague was faster in the TMS itself, and the sandbox is down. The last found a crash on its first run: newer Chrome versions answer `scrollIntoView` with a promise, and React took that for a clean-up to call. It runs on GitHub too. It does not check how the screens look; that was done by eye at 1366 and 390 px.

## 11. The numbers

`server/src/metrics.ts`, `web/src/pages/Numbers.tsx`

**What it does.** Counts, straight from the database, so every figure can be checked by hand. `STAGE` puts every chat in exactly one of
five groups: agent is talking, needs a person, rescued, going back, stopped or closed. The Numbers page also shows how every chat ended
(`ends`), rescues by reason, language or brand (the tabs), and how many everyday questions the agent answered (`talk`).

**Why it exists.** Ritu has to defend a cost per rescue to finance.

**What breaks without it.** "It works" stays an opinion.

**Rejected.** An analytics service. It would be one more place for customer data, for a dozen counts.

The list and the figures above it use one function, `chosen` in `metrics.ts`: whose chats (`?source=`), since when (`?period=`), and the
filters. So they cannot disagree. The pilot is the default. Demo chats and the organisers' tests count only when somebody picks them:
a test chat is not a rescue.

1. *What is a rescue?* A confirmed new slot, address or online payment. A confirmed return is resolved, but it is not a rescue.
1a. *A customer books and then writes STOP. Is that still a rescue?* Yes. STOP ends the messages, not the booking: the courier still comes. `SETTLED` in `metrics.ts` counts such a chat by its outcome, and only a STOP without an outcome counts as stopped.
2. *Is that the RTO rate?* No. RTO needs delivery results, which the sandbox does not have. Say this before they ask.
3. *Cost per rescue?* Tokens at list price plus one paid template for each opener and reminder, divided by rescues. The target is under ₹10.
3a. *Median time to resolve from when?* From the courier's failed attempt (`attempted_at`), not from our first message, so an NDR that reaches us late makes the figure worse, as it should. Until 25 Dec it started at our first message, which looked better than the truth.
3b. *A desk agent promises ₹50. What happens?* `deskPromise.ts` stops the message once and asks. Sent anyway, the timeline notes the name (`promise_sent_by_desk`), so the others can be found. It is a word list: "just pay 500" gets past it.
3c. *The customer gives a pincode in another region than the city. Why do you save it?* They said yes to it, and the TMS serves it. The first digit is the region, so when it changes the desk gets the chat (`settle` in `outcome.ts`) and asks about the city.
4. *What did you have to assume?* The price per message, the token prices and the dollar rate. All are settings in `config.ts`: ₹0.115 for a WhatsApp utility template in India, before tax, and Groq's list price per million tokens. I read both on price trackers, not on an invoice, so say "list price". The replay prints the sum: about ₹0.20 a rescue on the 300 samples, and about ₹0.55 if every message cost money. The desk's time is not in it, and it will be the larger part.
4a. *Which test fails if "rescued %" is wrong?* `tests/metrics.test.ts`. It builds chats with known ends and compares every figure with a count done by hand.
5. *Which number would you look at first?* The share of chats that need a person, and why. It says what to build next.
6. *Is the status bar a second source of truth?* No. Nothing is stored. `STAGE` in `metrics.ts` is five SQL conditions on state and outcome, counted on every request (`stages`). The list filter (`?stage=` in `ops.ts`) uses the same five, so bar and list share one definition. A test checks that the five add up to every chat ("the desk in numbers", at the end of `tests/privacy-and-strangers.test.ts`). Mind one trap: the tile "Need a person" (`NEEDS_PERSON`) counts more than the bar's "With the desk", which is `WITH_OPS` and open chats that a person has taken over. The tile adds chats that are finished but flagged. The five steps on a parcel's page are read from the record in the same way (`Steps` in `Conversation.tsx`).
7. *Somebody types `?stage=constructor` into the address bar. What happens?* Nothing is filtered. Every JavaScript object has a `constructor`, so a plain `STAGE[q.stage]` would find a function, paste its text into the SQL, and the query would fail. `Object.hasOwn(STAGE, q.stage)` lets only our own five names through. The same test tries it.
8. *Is any figure on the desk made up?* No count is. They all come from `/api/ops/metrics` and `/api/ops/conversations`. Say one thing first: the sliders under "Monthly savings" (`WhatIf` in `Numbers.tsx`) are the reader's own inputs. 18%, 31%, 24% and ₹175 are from the client's brief, the shipment count is an example, and the page says so. Only the cost per customer in that sum is measured.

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
6. *How do you know that the new version is better, and not only different?* Testers played the same customer against both, without knowing which was which. Round 1: 60 pairs, new 47, old 4, ties 9. Round 2, against the winner of round 1: new 38, old 2, ties 20. They were AI agents, on the fake TMS, without the model. And they stayed strict: most marks for the new version were 4 to 7 of 10.

## 13. How it runs

`server/src/index.ts`, `app.ts`, `db.ts`, `scheduler.ts`, `Dockerfile`, `vercel.json`

**What it does.** One process, one database file, timers inside. `vercel.json` gives a second front door: Vercel serves the
screens and passes `/api/*` and `/health` on to Railway. Live since 25 Dec at https://ndr-rescue-iota.vercel.app.

**Why it exists.** One thing to deploy, watch and explain.

**What breaks without it.** With several instances and this code, two of them could answer the same customer.

**Rejected.** Postgres, Redis and a queue: three more services to run for a pilot. Also the server itself on Vercel: see question 7.

1. *What is the limit?* One instance. The locks and the rate limiter live in its memory. A second one would need both in a shared store.
2. *It restarts in the middle of a write?* The row was saved before sending. `retryUnknownWrites` finds it and uses the same key.
2a. *And in the middle of an answer?* On SIGTERM `drain` in `app.ts` waits up to ten seconds until no chat holds its lock. If the host kills us sooner, `leftUnanswered` in `scheduler.ts` finds the chat at the next start: its last message is the customer's and no write is open. It goes to the desk, because we cannot know how far we got.
3. *What is `ctx`?* Everything a function needs: database, clock, TMS, model. Tests swap the clock and the model.
4. *A new column after a redeploy?* `addMissingColumns` in `db.ts` adds it to the old file.
5. *Why does it refuse to start without `APP_SECRET`?* It encrypts the stored TMS keys and signs the logins. A default would give both away. The first deploy failed for exactly this reason.
6. *How do you know who is calling, behind a proxy?* On Railway from `X-Real-IP`, anywhere else from the connection. On the live link the login limit did not work at first: every call came through another Railway proxy. `caller` in `throttle.ts`. Through Vercel this is not measured: calls most likely reach Railway from Vercel's addresses, so assume that those visitors count as one caller.
7. *Why is the API not on Vercel too?* The server needs three things that a serverless platform does not give: a disk for the SQLite file, timers that keep running (reminder, retry, reconcile) and event streams that stay open. So `vercel.json` builds only the web app (`npm run build` into `web/dist`), passes `/api/*` and `/health` on to the Railway URL, and serves `index.html` for every other path. Checked through it on 25 Dec: the pages, the API, no caching, live updates, and one chat to a booking in a browser. It makes nothing more reliable, because every call still ends at the one Railway process. The organisers' eval hooks stay on the Railway URL.
7a. *What went wrong in production that no test had shown?* The figures of the desk took 12 seconds on the live link, and because SQLite runs inside our one process, nobody got an answer in that time. Each figure asks for every chat "was there a handoff of this kind?", and with an index on only the type SQLite read all handoffs once per chat. The index `events_conv_type` in `db.ts` holds both columns: 41 ms with 1,500 chats. A test in `metrics.test.ts` fills 1,500 chats and fails above 1.5 seconds. New databases are small, so tests alone had looked fine.
8. *What did you do so that Vercel keeps no copy of a customer's chat?* Two things. The `onSend` hook in `server.ts` marks every `/api/` answer and `/health` with `cache-control: no-store`. And `vercel.json` sets `x-vercel-enable-rewrite-caching: 0` on the same paths: Vercel's own switch for "do not cache what is passed on". A test checks the first one.
9. *How is it fast?* The build packs every script (`vite.config.ts`, `.br`), and a browser keeps it for good, because its name changes with its content. `compress.ts` packs long answers. The desk's code is a file of its own (`lazy` in `App.tsx`), so a customer does not download it. The list asks the database a fixed number of times, not three times per row (`lastWords` in `desk.ts`). The search waits until somebody stops typing (`useSettled`).
10. *Why no Redis?* The figures stay in our memory until `db.version` changes, and every write changes it. So ten people at the desk cost one calculation, and nobody sees an old figure. Redis would add a network call and a second thing that can fail.
11. *Where is the desk's login?* In a cookie with `HttpOnly`: a script on the page cannot read it. `SameSite=Strict` and the check of `Sec-Fetch-Site` in `loginOf` (`ops.ts`): another site cannot use it. Before 26 Dec it was in `localStorage` and in the address of the live stream; both were weak.
12. *Who may change what?* Everybody at the desk may handle chats. With `OPS_LEAD_PASSWORD` set, only a lead may change what the agent offers (`leads` in `ops.ts`). The role is inside the signed login, so nobody can give it to themselves.
13. *What if the database file breaks?* `backup.ts` makes a copy a day and keeps three, while the service runs. It opens each copy before it counts as one. They are on the same disk: a lost disk needs the copy that a person took away.
14. *What is p95?* 95 of 100 answers were faster than this. An average would have hidden the 12 seconds of question 7a. `latency.ts` keeps the last 500 times per group; Numbers shows them.
15. *The language model hangs?* After three hangs in a row it gets a minute's rest (`llm.ts`), and the rules answer at once instead of after four seconds. A refusal (429) does not count: it costs no time.

## 14. Alerts to the desk

`server/src/alerts.ts` (54 lines), `tests/alerts.test.ts`

**What it does.** When a chat needs a person, one line goes to the desk's own chat tool (Slack, Google Chat, Mattermost or Discord)
through a webhook: why, the brand, the courier's reason code, the language and a link to the chat in the console.

**Why it exists.** Nobody watches a console all day. A customer who asked for a person should not wait until somebody looks.

**What breaks without it.** Nothing in the chat. The desk finds out later.

**Rejected.** The customer's name or message in the alert, so that the desk could answer from Slack: that is customer data in a
third party's logs (rule 5). An MCP server: MCP gives tools to an AI assistant, and this is one fixed POST with no model in it.
A queue with retries: an alert is a nudge, and the desk's list is the record.

1. *What exactly leaves our system?* One sentence, for example "NDR desk: a chat needs a person (customer asked). Plum, CUSTOMER_NOT_REACHABLE, hi." and the console link with our own chat id. No name, phone, address, pincode, AWB or message. The first test makes a chat with a name and an address, writes a flat number into the message, and checks that none of it is in the line.
2. *How does it know that a chat needs a person?* Every hand-over already writes a timeline event, and `addEvent` in `store.ts` tells the event bus. `startDeskAlerts` listens there. So no hand-over path was changed, and a new one cannot forget the alert. `reasonFor` picks three events: a hand-over, a change asked for after the booking, and a write that differs from the TMS.
3. *Why no alert when a customer does not answer?* Nobody is waiting. Many customers never answer; a line for each would bury the ones where somebody is. Those chats are in the desk's list, sorted by money at risk.
4. *The TMS goes down and 200 chats are handed over. What happens in the channel?* Twenty lines a minute at most, and one per chat per minute: `throttle`, the helper that also limits the login. The rest are counted as held back on the Numbers page.
5. *The chat tool is down?* The POST runs beside the chat, not inside it (`void post`), with a five-second limit. The customer gets the answer either way. The failure is counted and logged with its status, never with the address: whoever has the address can post into the channel.
6. *Why not for the organisers' test chats?* They are not the desk's work, and hundreds of hidden tests would flood the channel. The console hides them by default for the same reason.
7. *Is it proven against a real chat tool?* Say exactly this: the tests post over real HTTP to a stand-in on my machine, and I saw two lines arrive from the running demo. It posts to a real channel only once `DESK_ALERT_URL` is set on Railway. Then I check it with one chat, as the runbook says.
8. *A brand name arrives from the TMS as "<!channel> Plum". What does Slack show?* The plain words "channel Plum". `plain` keeps letters, digits and a few signs, because a chat tool reads `<...>` and `@` as links and mentions. Our own link is the only one in the line.
9. *Where is it switched on?* `index.ts` calls `startDeskAlerts(ctx)` once. Without the variable it returns at once and nothing listens. `npm run demo` blanks the variable, so a demo on my laptop can never write into the real desk's channel.

## Role-play: Ritu and the wrong reschedule

> **Ritu:** Your bot sent a courier at 7 in the evening. The customer says they asked for the morning. The brand called me.

In this order. Do not start with the technology.

1. **Own it.** "Then a courier made a run for nothing, and the brand heard it first. I am sorry. Give me the parcel number and I will show you what happened."
2. **Show, do not argue.** Open the shipment, "Proof of the outcome": the customer's message, our read-back, their yes, the TMS answer with its time.
3. **There are two cases.** Say which one it is.
   - *We read it back as evening and they said yes.* "We told them evening and they agreed. The words were clear enough for us and not for them. That is still ours to fix."
   - *They said morning and we read back evening.* "We misread this message. The read-back should have caught it and did not."
4. **Fix this parcel now.** Take over, book the right slot. "The TMS adds a booking instead of moving the old one, so your desk has to tell the courier which run counts."
5. **Prevent the next one.** "This message becomes a test today. On Friday you get the number of wrong outcomes in a sample of 50 chats. If it is above the limit that we agreed, we stop."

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
| Settling a "nobody came" dispute | We only note it and count it. Not one of the 300 pilot chats says it, and who is right needs the courier's record | If the count on the Numbers page grows |
| The customer's name or message in the desk alert | It would put customer data into a chat tool's logs. The alert carries the reason and a link | If the desk's chat tool is covered by the same data agreement as the TMS |
| Next.js, an animation or chart library | One React page, served by the same process. The motion is 65 lines of hooks plus CSS | If a screen needs a chart that plain bars cannot show |
| More instances | Not needed for the pilot; the load limit of one process has not been measured | When one process no longer keeps up |
| Quiet hours | They clash with the 30 minutes | Ritu decides before real customers |
| The week-1 split, half to the agent and half to the desk | Not built. `ingestNdr` opens a chat for every NDR in the feed. The Numbers page splits by reason, language and brand, not by AWB, and the list's search finds a part of an AWB anywhere, not only at the end | Before real customers: one condition in `ingestNdr` that skips the desk's digits. Then every chat on the Numbers page is the agent's half, and the desk's half comes from its own sheet |

**If the split is not there on day 1.** Do not call it a comparison. The desk notes one full week of its own work first, per AWB: first call,
reached or not, outcome, time saved. Then the agent takes over, and its week on the Numbers page is held against that sheet. This is weaker:
a festival or another mix of brands can move the figure, and we could not tell. So compare the same brands and reasons, and say it aloud.

If they ask what you would cut next: the voice call. If they ask what you would never cut: the outbox.

## Week 1: what to measure

The limits are my proposals, not measured figures. Agree them with Ritu before day 1.

| | Measure | Where it comes from | Starting limit (proposal) |
| --- | --- | --- | --- |
| 1 | **Agent against desk.** Half of the failures to each, by the last digit of the AWB. Rescued per 100, with the same definition | Numbers page for the agent, the desk's sheet for the other half | Goal: 10 more per 100 than the desk. If the agent is below the desk after five days, do not give it more volume |
| 2 | **Wrong outcomes.** The desk checks 50 finished chats against the card "Proof of the outcome" | By hand | Stop above 2 in 50 |
| 3 | **Double bookings and "TMS differs"** | Numbers page, "Double bookings", and the flag on the list | One that we made is an incident: stop bookings until we know why |
| 4 | **Messages after a STOP** | By hand, all chats with a STOP | One is an incident |
| 5 | **First message within 30 minutes** | Numbers page | Below 95 in 100: look at the feed first |
| 6 | **Why a person was needed** | The reason on each chat in the list. The Numbers page counts the chats, not the reasons | More than one chat in three: fix the biggest reason before adding brands |
| 7 | **Reply rate**, by language | Numbers page; add `?language=ta` to its address for one language | Below 35 in 100, what the desk reaches by phone today: change the opener |
| 8 | **Cost per rescue** | Numbers page, without the desk's time | Above INR 10: Ritu needs a story for finance |

**Not in week 1:** the RTO rate and the re-attempt success. They need Dellivery's delivery scans, and parcels need days to be delivered or returned.

**Why the split comes first.** Without it, every good number can be the season. Why the last digit: it has nothing to do with brand, city or
reason. In the pilot data it cuts the 2,000 failures into 1,000 and 1,000. Five days give about 1,000 a side; chance alone then moves a share by
some 4 points, so 10 more per 100 would show.

**What 2 in 50 does not prove.** It is a small sample. With 2 wrong in 50, the true share can still be as high as 14 in 100. So check 50 new chats every week.

## Weak points: say them first

- The live link is the only proof that counts, and it depends on the deploy. `docs/eval-report.md` says what has run where.
- New address wording: about half is saved word for word at first sight (82 of 160). The model cannot help there, because addresses never go to it. The customer sees the read-back and can correct it, and the desk can too.
- About three in ten unseen test chats failed at first. Most wrote nothing. One booked a wrong day and one missed a STOP; both are fixed, and more wording will come.
- Hindi and Tamil have not been read by a native speaker. The new answers to everyday talk (`answers.ts`) were checked by AI reviewers only.
- Everyday talk is found by phrase lists (`talk.ts`), and lists do not end. The tester's own list of 360 everyday phrases, many of them spelling variants, is read right 344 times now and was 120 before. A request the rules miss beside a question gets the answer and our question again; when a model is there it is asked. Nothing is written either way.
- After a return is read back, "no, who said I refused?" is a no, but after "I never said I do not want it, nobody came" in Tamil we say that nothing is cancelled and then still ask "shall I return it?" once more. The customer has to say no again.
- "Worst service" and "jhooth mat bolo" are complaints now and get an apology. "Chor" and "liars" still close the chat politely as abuse. A customer who is angry for a good reason may use such a word.
- Through the Vercel front door the limits per caller most likely count all visitors as one: ten wrong passwords a minute from anybody would lock the login of a desk with a password for everybody on that door. The open demo has no password to get wrong. Not measured.
- The desk alert has posted to a stand-in on my machine only, until a real webhook is set on Railway. It tells the desk that a chat needs a person, not who the person is: that is on purpose.
- A return is final, so after "shall we send it back?" even "haan mat bhejo" (yes, don't send) is asked once more. A judge got a return written on "haan mat bhejo wapas", which means the opposite. That was the worst fault of the last round.
- The yes gate still asks too often: of 300 clear yeses it had never seen, it took 132 at once. That is the price for holding back 374 of 375 that were none. The one that got through is fixed, and there may be another.
- One or two words we do not know may stand in a yes that names the outcome again (section 6, question 16). It is the one place where the gate trusts a list of forbidden words instead of a list of allowed ones.
- The voice call is for a customer who opens the page and does not type. A customer who never opens the chat is not reached by it: the real product would dial. Say so before they ask. Whether a voice speaks Tamil depends on the phone.
- A tester who runs many chats on one key uses up its 30 calls a minute. Then the hook waits, up to 180 seconds. If the organisers' client gives up earlier, that case is lost, although the write is not.
- The model runs on Groq's free plan: ten calls a minute, a hundred a day. After that the rules work alone. A paid plan is a business decision, not code.
- The live desk opens with a button and a yes, without a password, so that the judges can enter. All data there is test data. Anybody can change a brand's tone or allowed actions there, but such a change ends after an hour (`GUEST_CHANGE_MS`), and the organisers' tests always use the defaults. A private `OPS_PASSWORD` brings the form back.
- What the last judges' round changed, in case they ask why it is there:
  - `hookId` signs the id that the eval hooks give out. With an open desk a visitor could read an id and write into a running test.
  - `afterDesk` in `contact.ts`: if the customer agreed a time with the desk, the agent reads that time back after the hand-back. It still books nothing without a new yes.
  - `quick` in `http/chat.ts`: on a Saturday the buttons say Monday. Before, they offered a Sunday that we then refused.
  - `api.ts` asks once more when a read gets no answer. A write is never repeated from the browser: that is the outbox's job.
- What the sixth round changed, and why:
  - `noteToCourier` in `courier.ts`: the note said "Customer confirmed on chat" even when the desk booked it by hand. A courier who asks the customer about it would be told "I never wrote that". Now it names the chat, the call or the desk.
  - `bookedElsewhere` in `outbox.ts`: a parcel that failed twice has two chats. We looked into the TMS before a second booking, but not when our calls of the minute were used up. Now our own database is asked first, which costs no call, and without a call left the write waits.
  - `closeForNewerChat` in `contact.ts`: the older of two chats about one parcel is closed instead of reminded. One parcel, one reminder.
  - `REASON_THEN_STOP` in `optout.ts`: "not interested, please stop" was read as a return only. Bus stops and "the driver did not stop" are why it is a list and not just the word.
  - `moneyBesideAYes` in `readBackReply.ts`: "yes. Any offer?" is a yes and a question. "Yes, but give me a discount" is a bargain, so it is no yes.
  - The desk is asked once more when a pincode is in another city (`other_city` in `http/ops.ts`). It may be right, so it is a question and not a refusal.
- What the seventh round changed, and why:
  - `sendAndSettle` in `outbox.ts`: an answer to a key that we had sent before says nothing about what the TMS holds now. A late retry trusted such an answer and booked a second time after the desk had booked another day. `tests/writes-late.test.ts` replays it.
  - `seenAMomentAgo` in `outbox.ts`: for the organisers' test chats only, no second look into the TMS within a minute of opening when half of the minute's calls are gone. Twelve chats at once now finish within a second.
  - `anotherAmount` in `engine.ts`: "yes, 500 only na?" for an order of ₹799 is no yes. We say the amount and ask again.
  - `recap_address` in `addressStep.ts`: the same address typed again after the read-back gets the short question. Before, the third time went to the desk.
- What the eighth round changed, and why:
  - `Hold` in `rateLimiter.ts`: see section 2, question 11d. A hold is only a number in memory: calls that are promised to one chat and not made yet. It is given back in a `finally`.
  - `settledInTms` in `contact.ts`: the brand returns a parcel in the TMS while the customer talks to us about a day. Before, the chat closed. Now a person looks.
  - `stopped_elsewhere` in `contact.ts`: a new parcel of somebody who said STOP. The agent stays silent, the desk sees it.
  - `isDesksShare` in `contact.ts`: the pilot's split by the last two digits of the AWB. The desk's half gets no message from the agent. `sides` in `metrics.ts` counts both halves. It is 0 on the live link.
  - `whenOthersAreIn` in `notes.ts`: "I am out tomorrow afternoon, but my wife will take it" is a yes to the afternoon, not a no.
  - `asked` in `reading.ts`: "shop is closed in the evening, send it in the morning". The part of the sentence that asks for something has the last word on the time.
- Railway's free plan has a monthly allowance. If it runs out during judging, the link goes down and nobody is told. Look at the usage page on the morning of the walkthrough.

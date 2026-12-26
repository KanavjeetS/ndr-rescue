# System design

Data, APIs, algorithms and failure handling, as the code stands. Change this file with the code.

## Conversation states

| State | Meaning | Leaves when |
| --- | --- | --- |
| `AWAITING_REPLY` | Opener or question sent | Customer says something useful |
| `COLLECTING` | A detail is missing (slot, landmark, pincode) | It arrives |
| `AWAITING_CONFIRM` | Outcome echoed, waiting for yes | Yes writes; no goes back |
| `RESOLVED` | Written to the TMS | Stays. Questions are still answered; a request for a change is flagged for the desk |
| `CLOSED` | Ended politely after abuse, or closed by the desk; no write | A clear request reopens it. If the desk closed it, any message does |
| `OPTED_OUT` | Customer said STOP | Never |
| `WITH_OPS` | Needs a person: no reply, unclear three times, write failed, wrong number, "I have paid" | Handed back, closed by the desk, or a clear request |

`human = 1` marks takeover, `owner` says by whom: the agent stays silent, except that STOP is always obeyed. After the hand-back
the agent asks its question again, because a "yes" that was meant for a person must not book an old read-back. In a finished chat it
asks nothing, and an open read-back (the switch to online payment) is dropped.
In `WITH_OPS` without a takeover the agent still answers questions about the order, and says once that the team has the chat.
`flag` puts a chat on the desk's list, whatever its state:

| Flag | Meaning |
| --- | --- |
| `wrote_again` | Something is open after the outcome was saved: the customer wants a change, or only part of it could be saved |
| `tms_differs` | The TMS does not show our write, or holds more courier runs than we booked |
| `complaint` | The customer complained. A later booking does not clear it |
| `note` | The customer asked something of the courier and no booking carries it |
| `quiet` | The customer wants the parcel but no more messages. It is booked; the desk may make it a STOP |
| `wish_after_stop` | They asked for something after a STOP, or in the same message ("no more messages, just deliver tomorrow"). The agent stays silent; a person may phone |
| `stopped_elsewhere` | They said STOP in another chat or to somebody else, and this parcel still has no outcome. The agent stays silent; a person may phone |
| `paid` | The customer says that they have paid. A person looks for the payment before anybody asks for cash |
| `pincode_region` | The new pincode is in another region than the old one, and the city stayed. The desk checks the city |

The agent takes up none of these except `quiet`, so a hand-back while one stands is asked twice (409 `customer_waits`) and leaves it on the
list. Recording an outcome or closing the chat ends it; a complaint only an answer or closing. A message to the customer ends it too, but
not `tms_differs` and `pincode_region`: there somebody has to call the courier or record the right address. After a STOP nobody may write,
so `wish_after_stop` and `stopped_elsewhere` end when a person says that it is done (close).

## Reading a message

1. Save it. If this customer has opted out, here or in another chat, stop.
2. Tidy it (`tidy.ts`): one form for quotes, digits and invisible characters.
3. Detect language: any Tamil or Devanagari letter decides; else Hinglish marker words; else English. A bare STOP, number, "ok" or place name changes nothing.
4. Opt-out by fixed list (`optout.ts`), read clause by clause: a bare STOP with only politeness around it, or our
   messages named as the thing to end, or STOP in front of a sentence of its own ("STOP mujhe nahi chahiye"). "Stop wasting my time" is no opt-out; "Stop. Deliver tomorrow evening" is.
5. If a person has the chat, stop.
6. Rules. `reading.ts` works out once what the message holds. `rules.ts` then tries the steps in order, and the first with an answer wins: answer to a read-back (`readBackReply.ts`); the address part we asked for (`addressReply.ts`); promise request or a person; a new address; several wishes; everyday talk (`talk.ts`); abuse with no request, yes or no; one clear outcome; mixed or unclear.
7. If unsure, and the text could not tell anyone where the customer is, and an address is not the subject, ask the LLM for labels: `intent`, `day`, `slot`, `language`, `topic`. Timeout 4 s, then fall back to a question.
8. The engine picks the next state, the template and, after a yes, the write.

An opt-out that only the model hears stops our messages and goes to the desk, which confirms or lifts it; the TMS is told only after
that. An LLM "address" is treated as unclear.

**What the model gets** (`mask.ts`, `vocabulary.ts`): only words from a fixed everyday list. Digits become `#`, every other word
`[word]`. So a name or a place that we failed to recognise cannot get through: it is not on the list.

**What counts as a yes** (`confirm.ts`): every word must be a yes-word, a politeness, or a repeat of what was just read back.
"Yes tomorrow evening" confirms a booking for tomorrow evening; "ok wait", "yes but not now" and "yes I want it" (after
"shall I return it?") do not. The whole answer to our question counts too, without the word yes: "book it" or the same day and time
after "tomorrow evening, shall I book it?", "wapas bhej do" after "shall I return it?", and only that. The reason may stand beside it
("online kar do, cash nahi hai").

A yes that names the outcome again may hold one or two words we do not know (none after an address), but only if the message has none of a long list of words that could change, limit, delay or doubt it (`TROUBLE`), and no digit (`namesItAgain`).

**The model never says yes.** After a complete read-back its "yes" becomes "unclear, but a yes was heard" (`understand.ts`), and the
outcome is read back once more. Only `confirm.ts` and `yesAnd.ts` open the way to a write.

**Yes, and something more** (`yesAnd.ts`): the message is cut after the opening yes and the rest is judged. A note for the courier, a
question that changes nothing ("how much do I pay?"), a complaint and a courtesy may stand there; the question is answered in the
message that says it is saved. A condition, a changed plan, "half cash, half online", a limit on the amount, a doubt ("who is this?"), signs of losing interest and rest that we
do not understand may not. After a mild "ok" a question only shows that they have read us. Beside a yes to a return only thanks and
complaints may stand. If a yes was there but the rest was not understood, we say so and read the outcome back; the second time we say
that a simple YES is enough; the third miss goes to the desk. After "let me think", an "ok" is read back once more before a write.

**No.** A "no" drops the read-back and nothing is written. A "no" to a return that came in between goes back to the outcome that was
open before (`pending.before`), with its own question, so the next yes is a yes to that one.

**Wishes for the courier** (`notes.ts`, `phoneBell.ts`, `agent/courier.ts`): call first, do not phone, ring or do not ring the bell,
handle with care, another rider, somebody else takes it, a new number. They count from anywhere in the chat, and of two opposite ones the
last. An hour inside the slot ("after 6") counts too. The TMS books three slots and no hours, so the agent says once that it passes the
hour on and cannot fix it. All of it goes to the TMS in the `note` of the booking, as fixed sentences (`FOR_THE_COURIER` in
`courier.ts`), never in the customer's words. Without a booking to carry it, the chat gets the flag `note`; after the booking, the desk is told.
A question, a choice left open ("aaj ya kal") and a laugh ("ha ha") are never a yes.

After an address is read back, a yes may also carry a note for the courier: "yes, please hurry", "haan sahi hai, kal bhej dena". Only
whole phrases that end their clause count (`COURIER_NOTE`). "Ok send it to my father's address" holds the same words and is no yes.
"Address sahi karo" and "correct it" ask for a change (`NOT_THIS_ADDRESS`).

**Half of a time refused** ("Thursday, but not in the morning"): the other half stays open and only the missing part is asked for,
without what they refused (`Understanding.not`, `pending.notSlots`).

**Two wishes in one message** (`wishes.ts`): the last clause that asks for exactly one thing counts ("my father refused it, but I
want it, come tomorrow"). Of two times, the one in a clause that asks counts, not the one that explains ("shaam me karo, subah
pani bharna hai"). If that is not clear, we ask. After a "no", a new time alone keeps the day. All of it is read back before a write.

**Addresses** (`address.ts`, landmark in `landmark.ts`, house line in `addressLine.ts`, corrections in `addressFix.ts`, word lists in `addressWords.ts`): phone number and pincode are taken out first. The rest is read piece by
piece, sentences first, then commas. Each piece names the landmark, belongs to the house line, or is talk. Talk is dropped word by
word. A missing part is asked for on its own. "The one you have is old (...), new one is ..." keeps only what follows "new".
What the customer says they left ("we moved") is never filled in from the order.

An address may come in several messages: each piece is kept, what is missing is asked for, and the whole is read back once. "There
is no landmark" is accepted as an answer. A web link is taken out before anything is read; a map pin alone gets the answer that we
need the address in words. "Deliver to my office" makes us ask for the office address.

"House number is wrong" makes us ask for that part and stop trusting the one on the order. "1302 not
1203" swaps one number in the line we read back (`fixAddress`). If we cannot tell which piece is meant, nothing is changed and the address
is read back again. "Only the address, the day later" drops the time that was read back with it.
A time that was open before the address came up waits (`Visit.waits`): it is not in that read-back, and gets its own once the address is saved or dropped. A yes is never stored as a house or a landmark.

**Online payment beside something else** (`PAYS_TOO` in `readBackReply.ts`, `proposePrepaid` and `stillToSwitch` in `payment.ts`). Payment is
a write of its own, so it never replaces a booking or an address:

- "Yes, and I will pay online" to a booking or an address: that one is saved at once, then the switch is read back and needs its own yes.
- "I want to pay online" with no yes: a time that was read back stays in the new read-back, and one yes covers both.
- While an address is open, the wish is noted on the timeline (`online_payment_asked`) and comes up once the address is saved.
- After a booking it is still possible. The chat stays `RESOLVED` meanwhile, so silence, a no or another wish leaves the booking alone.
- "Forget it, send me the link" does replace the booking that was read back. The timeline shows `read_back_dropped`.

The real sandbox takes a payment switch after a booking and keeps the booking (tried on 25 Dec).

The same sentence never goes out twice in a row: the second time it is shorter, or the agent offers a time itself. A third time, the
chat goes to the desk instead.

**What the agent offers** follows the brand's settings: the opener, the questions and the buttons leave out online payment or a return
when the brand has switched them off.

**Everyday talk** (`talk.ts`, answers in `agent/answers.ts`): a greeting, thanks, "who is this?", "is this a scam?", "which order?",
"how much do I pay?", "UPI at the door?", "where is it?", "why was it not delivered?", "what time is evening?", a question about the
product, "nobody came", "sorry, I was out", "no cash today", "can my mother take it?" and a complaint each have a topic (35 in
`TOPICS`, 15 more in `RULE_TOPICS`, both in `types.ts`), found by whole phrases in four languages. A message is talk only when it asks
for no outcome: "hi, come tomorrow evening" is a booking. The phrase is then cut out and the rest is read again: a no-word left after a
read-back makes it a no, the word "stop" keeps it away from talk, and a "come" or "bhej do" the rules cannot place makes the reading
unsure, so the model may look. What counts as an insult is in `abuse.ts`: only words thrown at us, never a name or a doubt alone. An insult stays an insult when a doubt ("is this a scam?") stands beside it. The engine answers with a fixed sentence, filled from the shipment (brand,
item, last four characters of the AWB, cash to pay, day of the last attempt), and repeats the open question in a shorter form. Talk is
not counted as "not understood". It writes `question_answered` to the timeline, with the topic and no text. "Nobody came" writes
`attempt_disputed`: we neither argue nor admit it, and the Numbers screen counts such chats. "Call me" goes to the desk, because the
agent cannot phone; "ask the courier to call me first" becomes a note on the booking. "Wrong number", "I already have it" and "I have
paid" go to the desk, because only a person can check them. After the outcome is saved (`agent/smallTalk.ts`), "when will it come?" is
answered from the saved booking, "ok" needs no reply, and the same question asked again goes to the desk. The same answer never goes out
three times in a row. A model label `talk` without a topic gets the sentence that steers back to the delivery.

## Dates

All in IST (`nlu/dates.ts`). Bookable: today to 3 days ahead, not Sunday, slot with at least an hour left (they end at 12:00, 16:00, 20:00).
If the requested day is not bookable, one specific valid day is offered with the same slot, or, when no slot was named, before asking for one. The date is fixed when
echoed and checked again when the yes arrives.

Clock times are read in `hours.ts`, the word lists are in `dayWords.ts`. The slots are 8 to 12, 12 to 16 and 16 to 20; today's slot is offered until an hour before its end (`LEAD_MIN` in `dates.ts`). An hour picks the
slot it lies in: "after 3" is the evening, "before 6" the afternoon. For a day beyond the third one, the last bookable day is offered once,
then we ask whether somebody else could take it, then the desk gets the chat (`wants_a_later_day`).

## Writing to the TMS

Key = SHA-256 of tenant, NDR id, action, sorted payload (without the courier's notes and hours) and a revision number. One write per parcel at a time (a lock on tenant and AWB, because a parcel that failed twice has two NDRs and two chats).
A yes can cover two writes, an address or a payment switch and the delivery time read back with it. They are two rows with two keys, one
after the other, and the customer gets one message (`agent/outcome.ts`). If the process stops in between, the retry job goes on from there.

1. If the latest write of this kind is the same one and already `applied`, send nothing.
2. If the shipment already has another outcome, the agent does not write: `conflict`, and the desk decides. The sandbox
   adds a second booking for every new key, so two chats could otherwise send two couriers. Only the desk may replace an outcome.
3. Save the row as `pending`. Before every round of a write, the first and each later retry, the agent reads the
   shipment. Same plan there: `applied`, nothing sent. Another plan, a return or a delivered parcel: `conflict`, nothing sent, the
   desk decides. For an address or a payment switch only a return or a finished parcel is a conflict. When one yes covers two writes, the
   answer to the first one holds the shipment and is the look for the second. The row is `superseded`, or `cancelled` on a retry, because an earlier try may have landed. The desk's own writes have
   a look of their own (below). This one may take 12 s. If the TMS stays silent, nothing is sent (`tms_write_held`): the customer hears that it is noted, and the retry job looks again
   before it writes. If our calls of the minute are used up, a booking of a real chat is held in the same way.
   In an eval chat, or when the TMS answers 4xx, `tms_look_skipped` says so and the write goes out. Before the look we also ask our own database: if another chat about the same
   AWB has booked or returned it since this failure, that is a `conflict` (`tms_write_blocked`), and it costs no call.
   Before the desk writes, `lookForDesk` reads the shipment once, for 4 s at most. The plan they wanted is there already: `applied`, nothing sent. A plan that
   none of our chats made: 409, the form says what the TMS holds, and only a second yes goes through: for a run it carries the number of runs the form now shows, for a return or a delivery its name (`despite`). Look and write get their room under
   the rate limit together (`limiter.holding`). When there is none within 4 s, nothing is written and the desk hears "try again in a minute" (`tms_busy`), because a booking without a look may send a second courier.
   On the open desk one guest may write six times a minute. If the look or the write shows that the customer has opted out in the TMS, we store it, their chats go silent, and the desk gets a 409. No answer: the write goes
   out and `tms_look_skipped` says so, because a person has decided and the outbox still protects against our own retries.
   When the retry job sends a write of the desk later, it looks again: a plan that is new since the desk decided (`newSince`) ends it as a `conflict`.
   The answer to that booking holds the timeline too: if more than one run is still ahead, the chat gets `tms_differs` at once, at no extra call, whoever booked the other one. A run whose time is over does not count.
4. Send. Retry on 5xx, timeout and network errors with the same key: up to 6 tries, 0.3 s doubling to 4 s with jitter. A 429
   is waited out (`Retry-After`, at most 60 s) and is not one of the six. All TMS calls for one customer message share 20 s of
   patience with a silent TMS. Waiting for our turn under the rate limit is counted apart: on a tester's key both together may take
   up to 180 s (`TMS_TESTER_DEADLINE_MS`), because the booking is worth the wait.
5. No answer, or a 200 that does not carry the shipment: read the shipment. If it shows the write, `applied`; otherwise `unknown`.
6. `unknown`: tell the customer it is noted, never that it is booked. A job retries it with the same key, waiting longer
   each time (40 s, 40 s, 80 s, 160 s, up to 30 min), then confirms in the chat. A retry makes two tries, not six. If the TMS stays silent, the other rows of that key wait for the
   next round: one row learns for all that it is down. The first write that lands wakes the rest. Our own tenant goes first, and each retry has 10 s,
   so one silent key cannot hold up the others. A row that has waited five minutes goes out even when the background's calls are used up, one per key and round.
7. 4xx to the only try: `rejected`, nothing was done. Not so for an opt-out: whatever the TMS answers (except "already opted out"), it stays
   `unknown` and is sent again. After two hours without success the desk gets the chat; the customer is left in peace from the first moment. 4xx after a lost answer: the first try may have landed, so read the
   shipment. It shows the write: `applied`. It does not, and the 4xx is about the write itself (400, 422): `rejected`. Anything
   else stays `unknown` and keeps its key, because a new key could book a second courier.
   Date and pincode errors go back to the customer; any other rejection goes to the desk.
   The retry job starts only when two calls are free among the 12 of the background (`hasRoom`), so after an outage the customers of the moment come first.
   A parcel that the TMS answers with 404, for the look and the write, or once its slot is over, ends as `rejected`.
   A retry is not sent in the last hour of its slot. A booking whose slot is over is never sent: if the TMS does not show it, it is `rejected` (`SLOT_PASSED`) and the desk gets the chat.
8. When the desk replaces an `unknown` write, the old row becomes `superseded` and is never sent again, also when a restart comes in between.
9. A STOP is written to the TMS for each open parcel of that customer (`stopTheOthers`). Their other chats end without a word, and the desk sees `stopped_elsewhere`.
   After an opt-out nothing is written any more, except the opt-out itself. A queued write is not sent, nor one that waits for its turn
   under the rate limit.
10. The customer said yes, the TMS has not answered, and now they say no or want something else: the row becomes `cancelled`, is
    not retried, and the desk looks at it, because the first try may have landed. One case is free of doubt: they want something else, and the
    write was held back before its first try (`NOT_LOOKED`). Then the row is `superseded` and the new wish is read back as usual. We never say that nothing changed. If the
    same booking is made after all, it reuses the cancelled row's key.
11. A person takes the chat over while a write is under way: it is finished and recorded, but the agent does not speak and starts no
    second write. The desk reads what the customer has not been told.

The revision number lets the desk book A, change to B and go back to A: the second A is a new write with a new key.

## Checking our own writes

`reconcile.ts` reads the shipment two minutes after we wrote to it, on our own tenant and within the background budget. It checks the newest
address or payment write and the newest plan (booking or return), each once, also one that was cancelled. If the TMS does not show the
write, or holds more bookings since the last failed delivery than we made, the chat gets `tms_differs` and the desk sees it. One run is
never too many. For this later check a second run that the desk booked on purpose is no difference: it was flagged when it was booked, and the desk was warned before it (`already_booked`), and it
has to tell the courier which run counts, because the TMS keeps the old one. It does not repair anything: a second booking cannot be taken back through the API. It is
not done on a tester's key, because every call there is one their test cannot make.

## TMS endpoints we use

| Call | Purpose |
| --- | --- |
| `GET /v1/ndr?status&page&per_page`, `GET /v1/ndr?awb` | Feed (50 a page) and one NDR |
| `GET /v1/shipments/{awb}` | Look before each round of a write (not of an opt-out); read-back |
| `GET /v1/pincodes/{pincode}` | Serviceability |
| `POST /v1/shipments/{awb}/reattempt` | `date`, `slot`, `note` (fixed sentences only) |
| `POST /v1/shipments/{awb}/address` | `line1`, `landmark`, `city`, `pincode` |
| `POST /v1/shipments/{awb}/payment-mode` | `mode: "prepaid"` |
| `POST /v1/shipments/{awb}/rto` | `reason` |
| `POST /v1/shipments/{awb}/opt-out` | Empty body |
| `POST /v1/webhooks`, `POST /v1/sandbox/ndr`, `POST /v1/sandbox/tenants` | Subscribe, test NDR, new key |

Response shapes are undocumented. Ours were read from the real sandbox on 24 Dec with `npm run probe`:

- Feed: `{data, page, per_page, total, next_page}`, at most 50 a page.
- Errors: `{"error": {"code", "message"}}` with codes `SUNDAY`, `BAD_DATE`, `BAD_SLOT`, `NOT_SERVICEABLE` (422), `OPTED_OUT` (409), `NOT_FOUND`.
- Shipment: `status` is `NDR`, `REATTEMPT_SCHEDULED` or `RTO_CONFIRMED`; `next_attempt`; `payment_mode` goes from `COD` to `PREPAID_PENDING`; `timeline`.
- The same key gives the same answer again. **A new key adds another booking.**
- Every test NDR has the same customer phone number.
- Limit: 30 calls per key per clock minute; `Retry-After` is honest.

We cap ourselves at 28 calls a minute per key, of which background work may use 12. In a busy hour customers alone can fill those 12, so reading the
feed of new failures (the poller) has 4 calls a minute of its own on top, still under the 28. The webhook counts as background: anybody can post to it, and junk must not use up the feed's calls. A 429 whose `Retry-After` is a date is read as one; without a
usable value our own pause doubles from 2 to 8 s. A normal eval conversation costs 2 to 4: reading
the NDR, the look, the write, and for a new address the pincode. Over the 300 samples it is 2.6 on average.

## Our HTTP API

| Route | Notes |
| --- | --- |
| `GET /health` | `ok`, `version` (the commit that runs), `eval_hooks`, `llm`, `desk_alerts`, `ndr_feed_read` (when our own feed was last read), `time` |
| `POST /api/eval/conversations` | Fixed contract. `{awb, tms_api_key}` to `{conversation_id, messages:[{text}]}` |
| `POST /api/eval/conversations/:id/messages` | Fixed contract. `{text}` to `{messages:[{text}]}`, after the write-back |
| `POST /api/tms/webhook` | `ndr.created`; answered at once, and then the NDR is re-read from the TMS, at most 6 times a minute, in the background budget |
| `GET /api/chat/:token` | Messages, state, `quick_replies` (none while the desk has the chat or it is finished), `voice_call` (only while the reminder is the last message, else null) |
| `POST /api/chat/:token/messages` | `{text}` |
| `POST /api/chat/:token/voice` | The simulated call: `{event: ring, answer, declined, no_answer}`, or `{event: key, digit, at}`. Answers with what to read out and which keys count. `at` is the step and the newest message the call spoke about: a key for an older one does nothing |
| `GET /api/chat/:token/stream`, `GET /api/ops/stream` | SSE; events carry ids only |
| `POST /api/ops/login` | `{name, password}` to a cookie that no script can read (`HttpOnly`, `SameSite=Strict`, `Secure`), 12 hours; the token is in the answer too, for scripts that send it as `Authorization`. With `OPS_LEAD_PASSWORD` set, only a lead may save brand settings. `POST /api/ops/logout` takes the cookie away. No password needed while `OPS_PASSWORD` is the demo default |
| `GET /api/ops/conversations` | `source, period, state, stage, reason, brand, language, city, needs_ops, q, sort=risk, limit`; chats that wait for a person first. `stage` is one of the five groups in `metrics.ts`: `open`, `desk`, `rescued`, `returning`, `stopped`. Each chat has `said`: the customer's last message, masked, 140 characters |
| `POST /api/ops/conversations/search` | The same list and filters in the body, and `find`: a part of the AWB, the last 4 digits of the phone, or all 10. Nothing in between, or a number could be found out digit by digit. In the body, because addresses end up in histories and access logs; the console keeps it out of its own address bar too |
| `GET /api/ops/conversations/:id?reveal=1` | Shipment, messages, events and writes of every chat about the parcel, `proofs` (read-back, yes, writes), `bookings`, `bookable` dates. The customer's name, address and numbers are hidden until `reveal=1`, which is logged; in the chat text as far as the rules recognise them |
| `POST /api/ops/conversations/:id/takeover`, `/handback`, `/close`, `/messages`, `/actions` | 409 `taken_by_other` until the caller confirms, `customer_waits` on a hand-back while a flag stands or the customer wrote last, `write_unanswered` on closing while a write is open, `already_booked` before a second courier run, `looks_like_a_promise` before a message with such words. `actions` takes `reattempt`, `address`, `prepaid`, `rto`, `opt_out`. 409 after an opt-out, and for eval chats while the published password is in use |
| `GET /api/ops/metrics?source=&period=` and the list's filters, `/facets`, `/brands`; `PUT /api/ops/brands/:brand` | Metrics also hold `stages` (every chat in exactly one of five), `by_outcome`, `talk` (questions answered, attempts disputed), `need_in` (who waits for the desk, live and demo), `rescued_by_desk`, `double_bookings` (runs beyond one per NDR) and `value.cash_to_collect_inr`. The time to resolve runs from the failed attempt. Each brand has its last five `changes`: who, when, which settings |
| `GET /api/demo`, `POST /api/demo/chat` | Landing page, no login: whether the desk is open to guests; one new test chat (4 a minute per caller, 10 in all) |
| `POST /api/ops/test-ndr`, `/simulate`, `/conversations/:id/skip-wait` | Demo helpers. `simulate` makes its own test customers, one after the other as our calls allow, for one visitor at a time; the second of them asks for a person. `skip-wait` works on test chats only |

Every answer under `/api/` and `/health` carries `cache-control: no-store`, so no proxy in front keeps a chat or a figure.

Limits on callers: 10 wrong logins a minute, 30 messages a minute per customer chat, 3,000 eval calls a minute, 5 pincode checks a minute per chat (a STOP always passes),
60 wrong keys a minute on the eval hooks, 40 open live lines per caller and 400 in all. On the open desk a guest may make 30 changes a minute, and of those 6 writes and 6 STOPs.
A message carries an id from the page. When a weak network sends it twice, the second one is dropped (`messages.sent_id`).

## Data

| Table | Holds | Key point |
| --- | --- | --- |
| `tenants` | TMS keys, encrypted | Id is a hash of the key |
| `shipments` | One row per NDR | Unique on tenant and NDR id |
| `conversations` | State, language, pending outcome | `chat_token` is the customer's link |
| `messages` | Chat text | The customer's own words. A confirmed address is also in `shipments` and `outbox` |
| `events` | Timeline; `brand_changed` belongs to no chat | Append-only; no PII |
| `outbox` | Every TMS write | Unique idempotency key. `pending`, `applied`, `rejected`, `unknown`, `superseded`, `cancelled` |
| `optouts` | Phone hashes | `guessed` = only the model heard it. Per tenant. Eval chats store the shipment instead, because every sandbox test NDR has the same phone |
| `llm_usage`, `brand_config`, `kv` | Tokens, settings, poll cursor | Eval chats always use the default brand settings |

On start, columns that an older database file lacks are added (`db.ts`). A new column needs a default or must allow NULL.

## Alerts to the desk

`server/src/alerts.ts`, on only when `DESK_ALERT_URL` is set. It listens on the event bus that `addEvent` already feeds, so no
hand-over path calls it. Four timeline events need a person now: `handoff_to_ops` (any reason except `no_reply` and
`kept_for_desk`), `change_requested_after_resolution`, `wish_after_stop`, and `tms_checked` with the result `differs`. For each it posts one JSON body,
`{"text": "NDR desk: a chat needs a person (customer asked). Plum, CUSTOMER_NOT_REACHABLE, hi. https://.../console/chat/<id>"}`,
the form that Slack, Google Chat and Mattermost take (Discord with `/slack` at the end of the address). The link is left out
when `PUBLIC_URL` is not set.

Not sent: chats from the eval hooks, and silence (the desk's list holds those; nobody is waiting). Limits: 20 lines a minute in
all and one per chat per minute; the rest are counted as held back. The POST runs beside the chat with a 5 s limit and is not
repeated. `/health` says `"desk_alerts":"on"`, and the Numbers screen shows sent, not delivered and held back.

## Failure handling

| Failure | What happens |
| --- | --- |
| TMS 5xx, timeout, lost response | Retry with the same key, then read back. The timeline shows the tries and what failed |
| TMS refuses the retry of a lost answer | Read back; never a new key while the first try may have landed |
| TMS hangs | The customer is answered within 20 s, and the write stays `unknown` for the retry job. A message that comes during a retry ends it (`ctx.hurry`): the write goes on with its key in a later round |
| TMS back after the slot is over | Nothing is booked; the desk gets the chat |
| TMS 429 | Everyone on that key waits for `Retry-After`, at most 60 s |
| TMS down at conversation start | Eval hook answers 502 after 20 s of silence, or after up to 180 s of waiting for the rate limit |
| The desk asks for something from the TMS while the key's minute is used up | 503 "The delivery system is busy"; the button can be pressed again |
| A TMS that needs over 8 s for every call | Each try gets longer (8, 16, 24 s) inside the time of the turn. A booking that is still open then is "noted", and the retry job gives it three times as long |
| A guest of the open desk changes a brand | The change ends after an hour. Behind a password it stays |
| The page does not get an answer to a read | The web app asks once more after 8 s. It never repeats a write |
| Webhook dropped | Every minute the poller reads up to four pages (200 NDRs) of the open feed and goes on from there; a page refused with a 4xx sends it back to page 1; one unreadable NDR is skipped and logged |
| Our TMS key is refused | Each failed sweep is logged; `/health` and the Numbers page show when the feed was last read. A chat opened by hand still answers 401 |
| Call budget used up | A look and its write get room together or not at all (`holding`). So of many yeses in one minute the first 14 are booked at once. The others wait in the outbox, the customer is told it is noted, and it is confirmed in the chat when it lands |
| The parcel is switched to online payment, returned or booked by somebody else | The look before the write shows it: no second link and no word about cash; a return or a booking that differs goes to the desk |
| LLM slow or down | Rules, then a question, then the desk |
| Restart mid-write | Outbox row is resumed. No reminder meanwhile; if the TMS stays silent, the desk gets the chat |
| Two messages at once | Per-conversation lock |
| The desk's chat tool is down or slow | The alert is given up after 5 s and counted; the chat and the desk's list are not touched |

## Security

- The model sees only everyday words from a fixed list. Logs drop personal fields and mask runs of four or more digits. The timeline holds
  ids, codes, flags and that masked text. The console hides the
  customer's name, phone and address until someone asks. In the chat text, `maskChat` hides the customer's name, long numbers,
  e-mail and UPI ids. In a message that may hold a place, only everyday words stay readable. Elsewhere another person's name is shown.
- TMS keys are encrypted with `APP_SECRET`. In production the server refuses to start on the default or a short value.
- The TMS host comes from config, never from a request.
- Login, the eval hooks and the public demo routes are rate-limited per caller, a customer chat per chat. A guest may open 4 test chats a minute.
- The eval hooks hand out a signed id (`hookId` in `crypto.ts`) and accept only that one. The console shows the plain id, so a visitor who reads it there cannot write into a running test.
- A login is signed with the desk's password as well as `APP_SECRET`: a new password ends every login made with the old one.
- The console is open to every visitor, as a numbered guest, while `OPS_PASSWORD` is the demo default. All data there is test data. With a password of its own the desk asks for it.
  While it is, chats from the eval hooks are read-only in the console, so a visitor cannot change a test that is running.
- The console gets the customer's chat link for demo chats only.
- A request that fails is logged by the error's name and its place in the code, without its text, which may quote a customer. Where the TMS,
  the webhook or a background job fails, the text of the error is logged too, mostly our own ("HTTP 503"). `log.ts` masks runs of four
  or more digits in it, but it would not recognise a name.
- The alert to the desk's chat tool holds the reason, the brand, the courier's reason code, the language and a console link.
  The webhook address comes from config and is never logged.

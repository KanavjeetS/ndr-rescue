# System design

Data, APIs, algorithms and failure handling, as the code stands. Change this file with the code.

## Conversation states

| State | Meaning | Leaves when |
| --- | --- | --- |
| `AWAITING_REPLY` | Opener or question sent | Customer says something useful |
| `COLLECTING` | A detail is missing (slot, landmark, pincode) | It arrives |
| `AWAITING_CONFIRM` | Outcome echoed, waiting for yes | Yes writes; no goes back |
| `RESOLVED` | Written to the TMS | Stays; a request for a change is flagged for the desk |
| `CLOSED` | Ended politely after abuse; no write | A clear request reopens it |
| `OPTED_OUT` | Customer said STOP | Never |
| `WITH_OPS` | Needs a person: no reply, unclear three times, write failed | Handed back, or a clear request |

`human = 1` marks takeover: the agent stays silent, except that STOP is always obeyed.
`flag` puts a finished chat back on the desk's list: `wrote_again` (the customer asked for something else) or
`tms_differs` (the TMS does not hold what we wrote).

## Reading a message

1. Save it. If this customer has opted out, here or in another chat, stop.
2. Tidy it (`tidy.ts`): one form for quotes, digits and invisible characters.
3. Detect language: any Tamil or Devanagari letter decides; else Hinglish marker words; else English. A bare STOP, number, "ok" or place name changes nothing.
4. Opt-out by fixed list (`optout.ts`), read clause by clause: a bare STOP with only politeness around it, or our
   messages named as the thing to end. "Stop wasting my time" and "Stop. Deliver tomorrow evening" are no opt-out.
5. If a person has the chat, stop.
6. Rules (`rules.ts`), in order: answer to the part we asked for; promise request; address; abuse with no request; yes or no; one clear outcome; asking for a person or a call; everyday talk (`talk.ts`), looked for last; mixed or unclear.
7. If unsure, and the text could not tell anyone where the customer is, and an address is not the subject, ask the LLM for labels: `intent`, `day`, `slot`, `language`, `topic`. Timeout 4 s, then fall back to a question.
8. The engine picks the next state, the template and, after a yes, the write.

An LLM-only opt-out closes the chat but does not call the TMS. An LLM "address" is treated as unclear.

**What counts as a yes** (`confirm.ts`): every word must be a yes-word, a politeness, or a repeat of what was just read back.
"Yes tomorrow evening" confirms a booking for tomorrow evening; "ok wait", "yes but not now" and "yes I want it" (after
"shall I return it?") do not. An LLM "yes" counts only when the message has a yes-word and nothing against it.

"Call me before coming" next to a yes is a note for the courier, not a doubt. It goes to the TMS as a fixed sentence in `note`.
A question, a choice left open ("aaj ya kal") and a laugh ("ha ha") are never a yes.

After an address is read back, a yes may also carry a note for the courier: "yes, please hurry", "haan sahi hai, kal bhej dena". Only
whole phrases that end their clause count (`COURIER_NOTE`). "Ok send it to my father's address" holds the same words and is no yes.
"Address sahi karo" and "correct it" ask for a change (`NOT_THIS_ADDRESS`). No other file may turn a message into a yes after a read-back.

**Two wishes in one message** (`rules.ts`): the last clause that asks for exactly one thing counts ("my father refused it, but I
want it, come tomorrow"). Of two times, the one in a clause that asks counts, not the one that explains ("shaam me karo, subah
pani bharna hai"). If that is not clear, we ask. After a "no", a new time alone keeps the day. All of it is read back before a write.

**Addresses** (`address.ts`, word lists in `addressWords.ts`): phone number and pincode are taken out first. The rest is read piece by
piece, sentences first, then commas. Each piece names the landmark, belongs to the house line, or is talk. Talk is dropped word by
word. A missing part is asked for on its own. "The one you have is old (...), new one is ..." keeps only what follows "new".
What the customer says they left ("we moved") is never filled in from the order.

"House number is wrong" makes us ask for that part and stop trusting the one on the order. "1302 not
1203" swaps one number in the line we read back. A yes is never stored as a house or a landmark.

If the same question would go out a third time in a row, the chat goes to the desk instead.

**Everyday talk** (`talk.ts`, answers in `agent/answers.ts`): a greeting, thanks, "who is this?", "is this a scam?", "which order?",
"how much do I pay?", "where is it?", "what time is evening?", a question about the product, "nobody came", "sorry, I was out",
"I will tell you later" and a complaint each have a topic, found by whole phrases in four languages. A message is talk only when it asks
for no outcome: "hi, come tomorrow evening" is a booking. The phrase is then cut out and the rest is read again: a no-word left after a
read-back makes it a no, the word "stop" keeps it away from talk, and a "come" or "bhej do" the rules cannot place makes the reading
unsure, so the model may look. An insult stays an insult when a doubt ("is this a scam?") stands beside it. The engine answers with a fixed sentence, filled from the shipment (brand,
item, last four characters of the AWB, cash to pay, day of the last attempt), and repeats the open question in a shorter form. Talk is
not counted as "not understood". It writes `question_answered` to the timeline, with the topic and no text. "Nobody came" writes
`attempt_disputed`: we neither argue nor admit it, and the Numbers screen counts such chats. "Call me" goes to the desk, because the
agent cannot phone. After the outcome is saved, "when will it come?" is answered from the saved booking. The same answer never goes
out three times in a row. A model label `talk` without a topic gets the sentence that steers back to the delivery.

## Dates

All in IST (`nlu/dates.ts`). Bookable: today to 3 days ahead, not Sunday, slot not already over (12:00, 16:00, 20:00).
If the requested day is not bookable, one specific valid day is offered with the same slot, or, when no slot was named, before asking for one. The date is fixed when
echoed and checked again when the yes arrives.

## Writing to the TMS

Key = SHA-256 of tenant, NDR id, action, sorted payload and a revision number. One write per shipment at a time (a lock).

1. If the latest write of this kind is the same one and already `applied`, send nothing.
2. If the shipment already has another outcome, the agent does not write: `conflict`, and the desk decides. The sandbox
   adds a second booking for every new key, so two chats could otherwise send two couriers. Only the desk may replace an outcome.
3. Save the row as `pending`. Before its first booking or return for an NDR the agent then reads the shipment. Same plan there:
   `applied`, nothing sent. Another plan, a return or a delivered parcel: `conflict`, nothing sent, the desk decides. The read
   counts as background work and takes 2 s at most. If it is not possible, `tms_look_skipped` says so and the booking goes out.
4. Send. Retry on 5xx, timeout and network errors with the same key: up to 6 tries, 0.3 s doubling to 4 s with jitter. A 429
   is waited out and is not one of the six. All TMS calls for one customer message share 20 s. Only waiting for our turn under
   the rate limit comes on top: up to 75 s in all on a tester's key, because the booking is worth the wait.
5. No answer: read the shipment. If it shows the write, `applied`; otherwise `unknown`.
6. `unknown`: tell the customer it is noted, never that it is booked. A job retries it with the same key, waiting longer
   each time (40 s, 80 s, up to 30 min), then confirms in the chat.
7. 4xx to the only try: `rejected`, nothing was done. 4xx after a lost answer: the first try may have landed, so read the
   shipment. It shows the write: `applied`. It does not, and the 4xx is about the write itself (400, 422): `rejected`. Anything
   else stays `unknown` and keeps its key, because a new key could book a second courier.
   Date and pincode errors go back to the customer; any other rejection goes to the desk.
   A booking whose slot is over is never sent: if the TMS does not show it, it is `rejected` (`SLOT_PASSED`) and the desk gets the chat.
8. When the desk replaces an `unknown` write, the old row becomes `superseded` and is never sent again.
9. After an opt-out nothing is written any more, except the opt-out itself. A queued write is not sent.
10. The customer said yes, the TMS has not answered, and now they say no or want something else: the row becomes `cancelled`, is
    not retried, and the desk looks at it, because the first try may have landed. We never say that nothing changed. If the
    same booking is made after all, it reuses the cancelled row's key.

The revision number lets the desk book A, change to B and go back to A: the second A is a new write with a new key.

## Checking our own writes

`reconcile.ts` reads every shipment once, two minutes after we wrote to it, on our own tenant and within the background budget.
If the TMS does not show the write, or holds more than one booking since the last failed delivery, the chat gets `tms_differs` and
the desk sees it. That includes a booking the desk replaced on purpose: the TMS adds the new one and keeps the old one, so two
couriers go out until somebody phones. It does not repair anything: a second booking cannot be taken back through the API. It is
not done on a tester's key, because every call there is one their test cannot make.

## TMS endpoints we use

| Call | Purpose |
| --- | --- |
| `GET /v1/ndr?status&page&per_page`, `GET /v1/ndr?awb` | Feed (50 a page) and one NDR |
| `GET /v1/shipments/{awb}` | Look before the first booking; read-back |
| `GET /v1/pincodes/{pincode}` | Serviceability |
| `POST /v1/shipments/{awb}/reattempt` | `date`, `slot`, `note` |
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

We cap ourselves at 28 calls a minute per key, of which background work may use 12. A normal eval conversation costs 2 or 3.

## Our HTTP API

| Route | Notes |
| --- | --- |
| `GET /health` | `ok`, `eval_hooks`, `llm`, `time` |
| `POST /api/eval/conversations` | Fixed contract. `{awb, tms_api_key}` to `{conversation_id, messages:[{text}]}` |
| `POST /api/eval/conversations/:id/messages` | Fixed contract. `{text}` to `{messages:[{text}]}`, after the write-back |
| `POST /api/tms/webhook` | `ndr.created`; the NDR is re-read from the TMS, at most 6 times a minute, in the background budget |
| `GET /api/chat/:token` | Messages, state, `quick_replies`, `voice_call` (the script to read out, or null) |
| `POST /api/chat/:token/messages`, `/voice` | `{text}`; `{digit}` where 1 = tomorrow evening, 2 = cancel, 3 = a person |
| `GET /api/chat/:token/stream`, `GET /api/ops/stream?token=` | SSE; events carry ids only |
| `POST /api/ops/login` | `{name, password}` to `{token}`, 12 hours |
| `GET /api/ops/conversations` | `state, stage, reason, brand, language, city, source, needs_ops, q, sort=risk`; newest 300. `stage` is one of the five groups in `metrics.ts`: `open`, `desk`, `rescued`, `returning`, `stopped` |
| `GET /api/ops/conversations/:id?reveal=1` | Shipment, messages, events, writes, evidence, `bookable` dates. Names, addresses and numbers are hidden, in the chat too, until `reveal=1`, which is logged |
| `POST /api/ops/conversations/:id/takeover`, `/handback`, `/messages`, `/actions` | `actions` takes `reattempt`, `address`, `prepaid`, `rto`, `opt_out`. 409 after an opt-out, and for eval chats while the published password is in use |
| `GET /api/ops/metrics?scope=live, eval or all`, `/facets`, `/brands`; `PUT /api/ops/brands/:brand` | Metrics also hold `stages` (every chat in exactly one of five), `by_outcome` and `talk` (questions answered, attempts disputed) |
| `GET /api/demo`, `POST /api/demo/chat` | Landing page, no login: demo password while it is the default; one new test chat (4 a minute per caller, 10 in all) |
| `POST /api/ops/test-ndr`, `/simulate`, `/conversations/:id/skip-wait` | Demo helpers. `simulate` makes its own test customers. `skip-wait` works on test chats only |

Every answer under `/api/` and `/health` carries `cache-control: no-store`, so no proxy in front keeps a chat or a figure.

Limits on callers: 10 wrong logins a minute, 30 messages a minute per customer chat, 3,000 eval calls a minute, 5 pincode checks a minute per chat.

## Data

| Table | Holds | Key point |
| --- | --- | --- |
| `tenants` | TMS keys, encrypted | Id is a hash of the key |
| `shipments` | One row per NDR | Unique on tenant and NDR id |
| `conversations` | State, language, pending outcome | `chat_token` is the customer's link |
| `messages` | Chat text | The only place customer words are kept |
| `events` | Timeline | Append-only; no PII |
| `outbox` | Every TMS write | Unique idempotency key. `pending`, `applied`, `rejected`, `unknown`, `superseded`, `cancelled` |
| `optouts` | Phone hashes | Per tenant. Eval chats store the shipment instead, because every sandbox test NDR has the same phone |
| `llm_usage`, `brand_config`, `kv` | Tokens, settings, poll cursor | Eval chats always use the default brand settings |

On start, columns that an older database file lacks are added (`db.ts`). A new column needs a default or must allow NULL.

## Alerts to the desk

`server/src/alerts.ts`, on only when `DESK_ALERT_URL` is set. It listens on the event bus that `addEvent` already feeds, so no
hand-over path calls it. Three timeline events need a person now: `handoff_to_ops` (any reason except `no_reply`),
`change_requested_after_resolution`, and `tms_checked` with the result `differs`. For each it posts one JSON body,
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
| TMS hangs | The customer is answered within 20 s, and the write stays `unknown` for the retry job |
| TMS back after the slot is over | Nothing is booked; the desk gets the chat |
| TMS 429 | Everyone on that key waits for Retry-After |
| TMS down at conversation start | Eval hook answers 502 |
| Webhook dropped | Poller sweeps the open feed every minute; a page refused with a 4xx sends it back to page 1 |
| Call budget used up | A write waits in the outbox, the customer is told it is noted, and it is confirmed in the chat when it lands |
| LLM slow or down | Rules, then a question, then the desk |
| Restart mid-write | Outbox row is resumed |
| Two messages at once | Per-conversation lock |
| The desk's chat tool is down or slow | The alert is given up after 5 s and counted; the chat and the desk's list are not touched |

## Security

- PII is masked in prompts, logs, the timeline and, by default, the console.
- TMS keys are encrypted with `APP_SECRET`. In production the server refuses to start on the default or a short value.
- The TMS host comes from config, never from a request.
- Login, the eval hooks, customer chats and the public demo route are rate-limited per caller.
- The landing page shows the console password only while it is the published demo default. All data there is test data.
  While it is, chats from the eval hooks are read-only in the console, so a visitor cannot change a test that is running.
- The console gets the customer's chat link for demo chats only.
- Errors are logged by name and place in the code, never with their text, which may quote a customer.
- The alert to the desk's chat tool holds the reason, the brand, the courier's reason code, the language and a console link.
  The webhook address comes from config and is never logged.

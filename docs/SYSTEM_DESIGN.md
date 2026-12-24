# System design

Data, APIs, algorithms and failure handling, as the code stands. Change this file with the code.

## Conversation states

| State | Meaning | Leaves when |
| --- | --- | --- |
| `AWAITING_REPLY` | Opener or question sent | Customer says something useful |
| `COLLECTING` | A detail is missing (slot, landmark, pincode) | It arrives |
| `AWAITING_CONFIRM` | Outcome echoed, waiting for yes | Yes writes; no goes back |
| `RESOLVED` | Written to the TMS | Stays; changes go to the desk |
| `CLOSED` | Ended politely after abuse; no write | A clear request reopens it |
| `OPTED_OUT` | Customer said STOP | Never |
| `WITH_OPS` | Needs a person: no reply, unclear three times, write failed | Handed back, or a clear request |

`human = 1` marks takeover: the agent stays silent, except that STOP is always obeyed.

## Reading a message

1. Save it. If opted out, stop.
2. Detect language: any Tamil or Devanagari letter decides; else Hinglish marker words; else English. A bare STOP, number or "ok" changes nothing.
3. Opt-out by fixed list. "Stop wasting my time" is not on it.
4. If a person has the chat, stop.
5. Rules, in order: answer to the part we asked for; promise request; address; abuse with no request; yes or no; one clear outcome; mixed or unclear.
6. If unsure, and the text is not an address, ask the LLM for labels: `intent`, `day`, `slot`, `language`. Timeout 4 s, then fall back to a question.
7. The engine picks the next state, the template and, after a yes, the write.

An LLM-only opt-out closes the chat but does not call the TMS. An LLM "address" is treated as unclear.

## Dates

All in IST (`nlu/dates.ts`). Bookable: today to 3 days ahead, not Sunday, slot not already over (12:00, 16:00, 20:00).
If the requested day is not bookable, one specific valid day is offered with the same slot. The date is fixed when
echoed and checked again when the yes arrives.

## Writing to the TMS

Key = SHA-256 of tenant, NDR id, action and sorted payload.

1. If a row with this key is already `applied`, send nothing.
2. Save the row as `pending`, then send.
3. Retry on 5xx, 429, timeout and network errors with the same key: up to 6 tries, 0.3 s doubling to 4 s with jitter, 20 s in total.
4. No answer: read the shipment. If it shows the write, `applied`; otherwise `unknown`.
5. `unknown`: tell the customer it is noted, never that it is booked. A job retries it with the same key every 30 s, up to 12 attempts.
6. 4xx: `rejected`. Date and pincode errors go back to the customer; anything else goes to the desk.

Two gaps are known and reproduced; see "Known gaps" in `docs/PLAN.md`.

## TMS endpoints we use

| Call | Purpose |
| --- | --- |
| `GET /v1/ndr?status&page&per_page`, `GET /v1/ndr?awb` | Feed (50 a page) and one NDR |
| `GET /v1/shipments/{awb}` | Read-back |
| `GET /v1/pincodes/{pincode}` | Serviceability |
| `POST /v1/shipments/{awb}/reattempt` | `date`, `slot`, `note` |
| `POST /v1/shipments/{awb}/address` | `line1`, `landmark`, `city`, `pincode` |
| `POST /v1/shipments/{awb}/payment-mode` | `mode: "prepaid"` |
| `POST /v1/shipments/{awb}/rto` | `reason` |
| `POST /v1/shipments/{awb}/opt-out` | Empty body |
| `POST /v1/webhooks`, `POST /v1/sandbox/ndr`, `POST /v1/sandbox/tenants` | Subscribe, test NDR, new key |

Response shapes are undocumented. Ours are guesses until `npm run probe` has run.
Limits: 28 calls a minute per key, of which background work may use 12. A normal eval conversation costs 2 or 3.

## Our HTTP API

| Route | Notes |
| --- | --- |
| `GET /health` | `ok`, `eval_hooks`, `llm`, `time` |
| `POST /api/eval/conversations` | Fixed contract. `{awb, tms_api_key}` to `{conversation_id, messages:[{text}]}` |
| `POST /api/eval/conversations/:id/messages` | Fixed contract. `{text}` to `{messages:[{text}]}`, after the write-back |
| `POST /api/tms/webhook` | `ndr.created`; the NDR is re-read from the TMS |
| `GET /api/chat/:token` | Messages, state, `quick_replies`, `voice_call` |
| `POST /api/chat/:token/messages`, `/voice` | `{text}`; `{digit}` where 1 = tomorrow evening, 2 = cancel, 3 = a person |
| `GET /api/chat/:token/stream`, `GET /api/ops/stream?token=` | SSE; events carry ids only |
| `POST /api/ops/login` | `{name, password}` to `{token}`, 12 hours |
| `GET /api/ops/conversations` | `state, reason, brand, language, city, source, needs_ops, q, sort=risk`; newest 300 |
| `GET /api/ops/conversations/:id?reveal=1` | Shipment, messages, events, writes, evidence; a reveal is logged |
| `POST /api/ops/conversations/:id/takeover`, `/handback`, `/messages`, `/actions` | `actions` takes `reattempt`, `address`, `prepaid`, `rto`, `opt_out` |
| `GET /api/ops/metrics?scope=live, eval or all`, `/facets`, `/brands`; `PUT /api/ops/brands/:brand` | |
| `POST /api/ops/test-ndr`, `/simulate` | Demo helpers |

## Data

| Table | Holds | Key point |
| --- | --- | --- |
| `tenants` | TMS keys, encrypted | Id is a hash of the key |
| `shipments` | One row per NDR | Unique on tenant and NDR id |
| `conversations` | State, language, pending outcome | `chat_token` is the customer's link |
| `messages` | Chat text | The only place customer words are kept |
| `events` | Timeline | Append-only; no PII |
| `outbox` | Every TMS write | Unique idempotency key |
| `optouts` | Phone hashes | Per tenant |
| `llm_usage`, `brand_config`, `kv` | Tokens, settings, poll cursor | |

## Failure handling

| Failure | What happens |
| --- | --- |
| TMS 5xx, timeout, lost response | Retry with the same key, then read back |
| TMS 429 | Everyone on that key waits for Retry-After |
| TMS down at conversation start | Eval hook answers 502 |
| Webhook dropped | Poller sweeps the open feed every minute |
| LLM slow or down | Rules, then a question, then the desk |
| Restart mid-write | Outbox row is resumed |
| Two messages at once | Per-conversation lock |

## Security

- PII is masked in prompts, logs, the timeline and, by default, the console.
- TMS keys are encrypted with `APP_SECRET`. The app must not run live on the default value.
- The TMS host comes from config, never from a request.
- Before going public: rate-limit login and the eval hooks, refuse to start in production with the default `APP_SECRET`.

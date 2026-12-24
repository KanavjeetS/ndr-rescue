# Dellivery NDR Rescue

An agent that saves failed cash-on-delivery shipments. When a delivery fails, it messages the customer on a
WhatsApp-style chat in their language, agrees one fix, confirms it back, and writes it to the transport system (TMS).
An ops console shows every conversation and lets a person take over.

Built for India AI Open, Round 2 (Forward Deployed Engineer, Build).

**State of this repo:** the server core is written and tested against a local fake TMS. The web screens,
the deployment and verification against the real sandbox are still to do. See `docs/PROGRESS.md` for the state and `docs/PLAN.md` for the order of work.

## Quick start

Requires Node.js 22.13 or newer.

```
npm install
npm test                 # 42 tests
npm run fake-tms         # terminal 1: a local TMS; it prints TMS_BASE_URL and TMS_API_KEY
cp .env.example .env     # terminal 2 (Windows cmd: copy .env.example .env): paste those two values in, then
npm run dev              # server on http://localhost:8080
```

Try the eval hooks:

```
curl -X POST localhost:8080/api/eval/conversations -H 'Content-Type: application/json' \
  -d '{"awb": "<an awb from the fake TMS>", "tms_api_key": "<its key>"}'
curl -X POST localhost:8080/api/eval/conversations/<conversation_id>/messages -H 'Content-Type: application/json' \
  -d '{"text": "kal shaam ko aa jao"}'
```

## How it works

```
TMS (NDR feed) -> ingestion (webhook + poller) -> conversation engine -> customer chat / eval hooks
                                                        |
                              understanding (rules, then LLM on masked text)
                                                        |
                         confirmed outcome -> outbox (idempotency key) -> TMS -> timeline
```

- **Replies are templates** in English, Hinglish, Hindi and Tamil. The model never writes to the customer.
- **Nothing is written to the TMS until the customer confirms** an echoed outcome.
- **Every TMS write carries an idempotency key** saved before sending, so a retry cannot double-book a courier.
- **PII is masked** before any LLM call and in every log line. Addresses are parsed locally.
- **STOP** opts the customer out in the TMS and locally, in every state.

## Tests and evaluation

| Command | What it proves |
| --- | --- |
| `npm test` | Units, TMS client under failure, end-to-end flows, full replay |
| `npm run replay` | 300 sample conversations through the eval hooks: 300 of 300 |
| `npm run replay:chaos` | The same with 20% random 500s and 20% lost write responses: 300 of 300, one booking each |
| `npm run replay:adversarial` | 38 hand-written edge cases: 38 of 38 |

These numbers are against `tools/fake-tms.ts`, with rules only (no LLM). The sample conversations are
templated, so a perfect score on them is a floor, not a forecast for hidden test conversations.

## Environment

See `.env.example`. The organisers' tests need `EVAL_HOOKS_ENABLED=true` on the live deployment.

## Layout

See the "Map of the code" table in `CLAUDE.md`.

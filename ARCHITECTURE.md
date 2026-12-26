# Architecture

The parts, how they connect, and why it is shaped this way. For data, APIs and algorithms see `docs/SYSTEM_DESIGN.md`.

```mermaid
flowchart TB
  TMS[(Dellivery TMS)]
  subgraph app[One Node.js process]
    CLIENT[TMS client: rate limit, retries, pagination]
    INGEST[Ingestion: webhook + poller]
    ENGINE[Conversation engine: state machine + templates, chat and simulated call]
    NLU[Understanding: mask, rules, dates, address]
    OUTBOX[Write-back outbox]
    SCHED[Scheduler: reminder, handoff, retry, check of our writes]
    HTTP[HTTP: eval hooks, chat, ops, SSE]
    DB[(SQLite: timeline, outbox, chats)]
  end
  LLM[LLM, third party]
  CUST[Customer chat]
  OPS[Ops console]
  TEST[Organisers' tests]
  TMS <--> CLIENT
  CLIENT --> INGEST --> ENGINE
  ENGINE <--> NLU
  NLU -. masked text only .-> LLM
  ENGINE -- confirmed outcome --> OUTBOX --> CLIENT
  SCHED --> ENGINE
  SCHED --> OUTBOX
  SCHED --> CLIENT
  HTTP <--> ENGINE
  ENGINE --> DB
  OUTBOX --> DB
  CUST <--> HTTP
  OPS <--> HTTP
  TEST <--> HTTP
```

Three boundaries matter:

- **To the TMS**: only `tms/client.ts` makes calls, and only `writeback/outbox.ts` asks it to write.
- **To the LLM** (Groq): only `nlu/llm.ts`, called only by `understand.ts`, and only with masked text.
- **To the customer**: only sentences from `agent/templates.ts`, or a person on the ops desk.

`tests/rules.test.ts` fails if code crosses the first two. One more line leaves the process, if the desk sets up a webhook: `alerts.ts` posts codes
and a link to its chat tool, never customer data.

## One rescue, start to finish

```mermaid
sequenceDiagram
  participant C as Customer
  participant E as Engine
  participant O as Outbox
  participant T as TMS
  T->>E: NDR (webhook, poll, or eval hook)
  E->>C: Opener for this failure reason
  C->>E: "kal shaam ko aa jao"
  E->>E: Mask, read, resolve date in IST
  E->>C: "Tomorrow evening, correct?"
  C->>E: "Haan"
  E->>O: Confirmed re-attempt
  O->>O: Save row and idempotency key
  O->>T: Write
  T--xO: Response lost
  O->>T: Same write, same key
  T->>O: Same answer, nothing booked twice
  O->>E: Applied
  E->>C: "Booked"
```

## Data model

One SQLite file, ten tables (`server/src/db.ts`). The ones a rescue uses:

```mermaid
erDiagram
  tenants ||--o{ shipments : "ships"
  shipments ||--o{ conversations : "has"
  conversations ||--o{ messages : "holds"
  conversations ||--o{ events : "timeline"
  conversations ||--o{ outbox : "writes"
  conversations ||--o{ llm_usage : "costs"
  tenants ||--o{ optouts : "STOP"
  tenants {
    text id PK "hash of the TMS key"
    text api_key_enc "the key, encrypted"
  }
  shipments {
    int id PK
    text tenant_id FK
    text ndr_id "unique per tenant"
    text awb
    text reason_code
  }
  conversations {
    text id PK
    int shipment_id FK
    text source "eval, live or demo"
    text state
    text pending "outcome waiting for a yes"
    int human "1 while a person has it"
    text outcome
  }
  messages {
    int id PK
    text conversation_id FK
    text sender "customer, agent or ops"
    text text
    text sent_id "a repeat counts once"
  }
  events {
    int id PK
    text conversation_id FK
    text type
    text data "codes and flags, no names"
  }
  outbox {
    int id PK
    int shipment_id FK
    text action
    text idem_key "unique, saved before sending"
    text status
    text checked "what the TMS held later"
  }
  optouts {
    text tenant_id PK
    text phone_hash PK
  }
  llm_usage {
    int id PK
    text conversation_id FK
    int input_tokens
    int output_tokens
  }
```

- `events` is only ever added to, so the timeline cannot be rewritten.
- `outbox.idem_key` is unique. That one rule is why a retry cannot book a second courier.
- Two more tables hold settings: `brand_config` (tone, languages, allowed fixes per brand) and `kv` (small facts, such as how far the feed was read).

Every column: [system design](docs/SYSTEM_DESIGN.md).

## Decisions and trade-offs

| Decision | Instead of | Why | Cost we accept |
| --- | --- | --- | --- |
| State machine with templates | An LLM agent with tools | A model that never writes to customers or the TMS cannot promise a discount or book twice | Every sentence has to be written by hand, in four languages, and tested on people |
| Rules first, LLM second | LLM on every message | Works when the LLM is down; dates and opt-out stay exact; cheaper | We maintain word lists in four languages |
| Addresses parsed locally | Letting the LLM extract them | Legal forbids addresses in third-party AI logs | Odd formats need a follow-up question |
| Outbox before sending | Call, then record | A crash mid-write can be resumed with the same key | One more table |
| One process, SQLite on a volume | Postgres, Redis and a queue | One thing to deploy, watch and explain | A single instance only |
| Server-sent events | WebSockets | One-way updates are enough; plain HTTP | Clients refetch after each event |
| Per-tenant TMS client | One global client | The eval hooks bring the tester's key, with its own limit | A little bookkeeping |
| Simulated voice call | Real telephony | Free phone trials only ring pre-verified numbers | Not a real call; say so |
| Desk alert as one webhook line of codes | The customer's name or message in the alert; a retry queue | Customer data stays out of a third party's chat logs; the desk's list is the record | The desk must open the console to see who it is; a failed alert is lost |

## Asked for, and why it is not here

| Not here | What we do instead | When it would pay |
| --- | --- | --- |
| Redis | The figures are kept in our own memory until the next write to the database (`metrics.ts`), so they are never old. 41 ms when they are worked out | With a second instance |
| Several servers behind a load balancer | One process. The TMS allows 30 calls a minute for a key, so it is the limit, not we. Two copies with this code could answer the same customer twice | With Postgres and shared locks, below |
| Argon2 | No password is stored anywhere. The desk's is a variable of the host, compared in constant time, ten wrong tries a minute | With an account for each person |
| A circuit breaker in front of the TMS | One time budget for all calls of a message, and the outbox. A breaker would also refuse bookings that a retry still gets through. The language model has one: three hangs, then a minute's rest | Never for the writes |
| OpenTelemetry | One trace id per parcel, on the timeline and in the `X-Request-Id` we send to the TMS; an id per request in the log; p95 of our answers in Numbers | With a second service |

## Growing past the pilot

Move SQLite to Postgres, the per-conversation lock and rate limiter to a shared store, and the scheduler to one leader.
Replace the web chat with the WhatsApp Business API behind `http/chat.ts`. The engine, understanding and outbox stay.

# Dellivery NDR Rescue

India AI Open Round 2 entry (Forward Deployed Engineer, Build). **Deadline: Sun 27 Dec 2026, 23:59 IST.** Solo.
Half the score is the live project; half is a 20-minute walkthrough where the author must explain every line.

When a COD delivery fails, this agent messages the customer in their language, agrees one fix, confirms it, and writes
it to the TMS. An ops console shows everything and lets a person take over.

@AGENTS.md

## Rules that must never break

These come from the brief, the client and the kick-off call. Tests enforce most of them.

1. **Never double-book a re-attempt.** Every TMS write goes through `server/src/writeback/outbox.ts`, which saves an
   idempotency key before sending and reuses it on every retry. Do not call a TMS write endpoint from anywhere else.
2. **Write only after the customer confirms.** The engine echoes the outcome and waits for a yes. A yes to an echo is
   decided by `nlu/confirm.ts` and `nlu/yesAnd.ts`, never by the model: a model's yes only gets the echo read back again.
   A yes is made of yes-words, politeness, the same outcome said again ("book it", "tomorrow morning", "wapas bhej do") or
   its reason ("no cash"). A note for the courier, a harmless question or a complaint may stand beside it, and a
   question about money: we say that the price stays, and the yes counts, if there is a yes-word and no other amount than the order's. A bargain, a doubt ("guarantee do"), a condition, a
   number we did not read back, another day, a new hour or an open choice makes it no yes. A return allows less beside it, an
   address no unknown word, and one or two unknown words pass only when the outcome is named again. A new pattern needs lines in `yes-or-not.jsonl`, for the messages it must refuse too.
3. **No promises.** The agent never offers a refund, discount, cashback or free delivery. Customer-facing text
   comes only from `render` in `server/src/agent/templates.ts` (the answers in `answers.ts` are part of it). The LLM must never write to the customer.
4. **STOP means stop.** Opt-out is detected by the fixed list in `nlu/optout.ts`, written to the TMS, and stored
   locally per tenant and phone, and written for each of their open parcels. It beats every other state, including human takeover. Eval chats store it per
   shipment instead, because the sandbox gives every test NDR the same phone number. A STOP that only the LLM hears
   silences us and goes to the desk; the TMS learns of it when a person confirms it.
5. **No PII to third parties or logs.** Only `maskForLlm()` output may be sent to the LLM. Address text is parsed
   locally and never sent. Log only through `server/src/log.ts`. Timeline events hold ids, codes and flags, not text.
   The desk alert (`server/src/alerts.ts`) sends codes and a console link: never a name, phone, address, AWB or message.
6. **TMS limits.** 30 calls a minute per key; we cap at 28 and give background work 12; reading the feed of new failures has 4 calls a minute of its own. Re-attempt dates are
   today to 3 days ahead in IST, never Sunday. All date maths is in `server/src/nlu/dates.ts`, in IST.
7. **Eval hook contract is fixed.** `POST /api/eval/conversations` and `POST /api/eval/conversations/:id/messages`,
   shapes exactly as in `server/src/http/eval.ts`, enabled by `EVAL_HOOKS_ENABLED=true`. The second one must not
   return before the TMS write-back has finished.
8. **One reminder, then the desk.** Never a second reminder.

## How to work

- Start from `docs/PROGRESS.md`. Take the next open item in `docs/PLAN.md`; do not skip a gate.
- Say what will prove a change, make it, prove it, commit it, update `docs/PROGRESS.md`. Small commits.
- Then carry on to the next item. Stop only for keys, money, first deploy, deletions, or a scope change.
- Be exact about proof: "passes against the fake TMS" and "passes on the live URL" are different claims.
- Challenge the plan when it is wrong. Say so, with the reason, before building around it.
- Prefer the smallest code that does the job. The author has to defend it out loud.

## Where things are

| File | For |
| --- | --- |
| `docs/PLAN.md` | Milestones, gates, known gaps, submission checklist |
| `docs/PROGRESS.md` | Current state, facts learned, decisions |
| `docs/PRD.md` | Requirements, acceptance, screens |
| `ARCHITECTURE.md` | Parts, boundaries, data model, decisions and trade-offs |
| `docs/SYSTEM_DESIGN.md` | States, algorithms, APIs, data, failures |
| `docs/runbook.md` | Deploy, checks after a deploy, repair |
| `docs/eval-report.md` | What was tested, against what, and what it does not show |
| `docs/walkthrough.md` | The author's notes for the 20-minute walkthrough, module by module |
| `docs/source/` | Problem statement, client brief, kick-off call: the source of truth |

## Commands

```
npm run verify              # types, tests, build: run before every commit
npm run test:web            # the screens, played by a real Chrome or Edge; run "npm run build" first
npm run replay              # 300 samples through the eval hooks (fake TMS); also replay:chaos, replay:adversarial
npm run transcript -- ADV21 # print the chat for chosen cases
npm run replay:live -- URL  # cases through a running app and the REAL sandbox; --all, --addresses, --write, --stand-in
npm run probe               # ask the REAL sandbox how it answers
npm run fake-tms            # local TMS on :4010; prints the two values for .env
npm run demo                # the whole product on the fake TMS at :8090, nothing saved
npm run dev                 # server on :8080, reads .env;  npm run dev:web for Vite on :5173
```

The author is on Windows: npm scripts must not use shell-only syntax such as `VAR=x command`.

## Map of the code

| Path | Responsibility |
| --- | --- |
| `server/src/config.ts` | All env vars, read once |
| `server/src/app.ts` | The context object (db, limiter, LLM, clock, event bus) and the per-conversation lock |
| `server/src/db.ts` | SQLite schema and helpers (`node:sqlite`, no native module) |
| `server/src/log.ts` | Logger that redacts PII and secrets |
| `server/src/backup.ts` | A copy of the database once a day, on the same disk, three kept |
| `server/src/crypto.ts` | Idempotency key, encryption of stored TMS keys, signed ops tokens |
| `server/src/tms/rateLimiter.ts` | Sliding-window limit per TMS key, with a smaller cap for background work, and room held for a look and its write together |
| `server/src/tms/client.ts` | The only HTTP client for the TMS: retries, backoff, 429 handling, pagination, response normalisers |
| `server/src/tms/standIn.ts` | The fake TMS inside our process, for visitors of the demo while the sandbox is down. Only when they ask, and labelled |
| `server/src/nlu/language.ts` | Language detection (script first, then a Hinglish marker list) and opener language |
| `server/src/types.ts` | The shared types: intents, the topics of everyday talk, pending outcome, notes and hours |
| `server/src/index.ts` | Starts the server, the timers, the poller and the alerts |
| `server/src/nlu/dates.ts` | Which day they mean, IST dates, TMS date rules, nearest bookable day |
| `server/src/nlu/hours.ts` | Parts of the day and clock times ("after 6", "7 to 8"), and which slot they fall in |
| `server/src/nlu/dayWords.ts` | The word lists for days, months and slots, in four languages |
| `server/src/nlu/address.ts` | Local address parser: line1, landmark, pincode |
| `server/src/nlu/addressPieces.ts` | Small steps it shares with `landmark.ts`: where a piece ends, the pincode taken out, the words of talk |
| `server/src/nlu/landmark.ts` | The landmark in a message, without the talk around it |
| `server/src/nlu/addressLine.ts` | The house line: what each number counts, how a later piece joins it |
| `server/src/nlu/addressFix.ts` | One piece corrected ("203, not 302"), or the change of address called off |
| `server/src/nlu/addressWords.ts` | The word lists and landmark patterns it uses, in four languages |
| `server/src/nlu/mask.ts` | Masking for LLM prompts and the console: digits go, and every word outside a known list |
| `server/src/nlu/vocabulary.ts` | That list: the everyday words the LLM may see |
| `server/src/nlu/tidy.ts` | One plain form of the text: quotes, Hindi and Tamil digits, invisible characters; polite words and emoji taken off where they hide the meaning |
| `server/src/nlu/optout.ts` | The fixed STOP list |
| `server/src/nlu/confirm.ts` | What counts as a yes or a no: the gate in front of every write |
| `server/src/nlu/yesAnd.ts` | "Yes, and ...": whether the rest of the message may stand beside the yes |
| `server/src/nlu/notes.ts` | Fixed notes for the courier: call first, no bell, somebody else takes it |
| `server/src/nlu/phoneBell.ts` | Phone and bell wishes, word by word, and "call me" meant for us |
| `server/src/nlu/abuse.ts` | The insults that close a chat: only words thrown at us, never a name or a doubt |
| `server/src/nlu/reading.ts` | What one message holds (day, time, wish, refusal, topic), worked out once. Decides nothing |
| `server/src/nlu/plainly.ts` | A few wordings said in a plainer way before they are read ("cancel tomorrow, I want it Thursday"), a preference ("thu better"), what went wrong at the door |
| `server/src/nlu/rules.ts` | Deterministic intents: the steps and their order, STOP first and everyday talk last. Links are taken out first |
| `server/src/nlu/readBackReply.ts` | The step after a read-back: yes, no, another time, a question |
| `server/src/nlu/addressReply.ts` | The address steps: a change called off, a piece corrected, the part we asked for, a whole new one |
| `server/src/nlu/secondThoughts.ts` | Words of a change of mind: wants it after all, not yet, in doubt, only one of two |
| `server/src/nlu/ruleWords.ts` | The word lists it uses, in four languages |
| `server/src/nlu/wishes.ts` | One message, several wishes: which day, time and outcome counts |
| `server/src/nlu/talk.ts`, `talkMore.ts` | Everyday talk: the topic of a greeting, a question or a complaint that asks for no outcome |
| `server/src/nlu/llm.ts` | LLM intent extractor (Groq, schema-forced JSON). Masked text in, enum out |
| `server/src/nlu/understand.ts` | Rules first; LLM only when rules are unsure and the text is not an address |
| `server/src/agent/templates.ts` | Every sentence the agent can say, in English, Hinglish, Hindi and Tamil |
| `server/src/agent/openers.ts`, `labels.ts` | The first message per failure reason and the questions; days, dates and amounts in words |
| `server/src/agent/answers.ts` | The answers to everyday talk. Spread into `TEMPLATES`, so `render` stays the only door |
| `server/src/agent/engine.ts` | The state machine: one customer message in, one decision out (ask, read back, write, hand over) |
| `server/src/agent/turn.ts` | What one turn may look at, and the only ways to speak to the customer or pass the chat to the desk |
| `server/src/agent/visit.ts` | The day and the time: what suits the customer and the TMS, what is ruled out, the read-back of it |
| `server/src/agent/addressStep.ts` | The address: put the pieces together, ask for what is missing, check the pincode, read it back |
| `server/src/agent/payment.ts` | The switch to online payment, also beside or after a booking or an address |
| `server/src/agent/outcome.ts` | From the customer's yes to the TMS and back: what we say when it is saved, refused or unanswered |
| `server/src/agent/courier.ts` | The notes and the hour wish of a chat, for the note of the booking |
| `server/src/agent/stop.ts` | What happens on a STOP |
| `server/src/agent/contact.ts` | What we send first: the opener, the one reminder, our question again after the desk hands a chat back; which chats are the desk’s in the pilot’s split |
| `server/src/agent/smallTalk.ts` | Everyday talk inside a chat: the answer, then the open question again; talk after the outcome |
| `server/src/agent/call.ts`, `callLines.ts` | The simulated phone call by keys, and its spoken lines |
| `server/src/agent/store.ts` | Persistence for shipments, conversations, messages, timeline events, opt-outs, brand settings |
| `server/src/writeback/outbox.ts` | The single TMS write path: key, outbox row, send, read-back, timeline |
| `server/src/writeback/plans.ts` | What is planned for a parcel: our runs and returns, and those of others that a look has shown us |
| `server/src/scheduler.ts` | Reminder then handoff; retry of writes with unknown results |
| `server/src/reconcile.ts` | Compares our writes with what the TMS holds, two minutes later |
| `server/src/ingest.ts` | Webhook and poller for our own tenant |
| `server/src/desk.ts` | What the desk works with: the queue (longest wait first), who has a chat, the proof of each outcome |
| `server/src/deskPromise.ts` | Whether a message of the desk reads like a promise of money: they are asked once more before it goes out |
| `server/src/metrics.ts` | Console metrics, the five stages every chat falls into, cost per rescue, reliability counters |
| `server/src/alerts.ts` | One line to the desk's chat tool (a webhook) when a chat needs a person. Codes and a link, no customer data |
| `server/src/http/*.ts` | Routes: `eval.ts`, `chat.ts` (customer), `ops.ts` (console), `demo.ts` (test data), `throttle.ts` (limits per caller), `latency.ts` (how long our answers take, p95), `compress.ts` (long answers packed), `server.ts` (assembly) |
| `tools/fake-tms.ts` | Local TMS with failure injection |
| `tools/replay-eval.ts` | Replay harness that mimics the organisers' tests, on the fake TMS |
| `tools/replay-live.ts` | The same on a running app and the real sandbox |
| `tools/probe-tms.ts` | Records the real sandbox's behaviour |
| `tools/demo-local.ts` | `npm run demo` |
| `tools/transcript.ts` | Prints the chat of chosen cases |
| `vercel.json` | A second address for the screens on Vercel; `/api` is passed on to Railway |
| `web/src/App.tsx`, `nav.ts`, `live.ts` | Routing by URL without a library; live updates: an event says something changed, then refetch |
| `web/src/api.ts`, `labels.ts` | Typed calls to our API; plain words for codes and states |
| `web/src/main.tsx`, `sound.ts` | Entry point; the sounds of the simulated call |
| `web/src/icons.tsx` | The one icon set, the sign of the product, the picture tile of a product, the status tag |
| `web/src/Opening.tsx`, `web/public/` | The opening animation, once a session; the app icon and the manifest |
| `web/src/motion.tsx` | The desk's motion: a number that counts up, a progress ring, a flash when a value changes |
| `web/src/pages/` | `Landing`, `Chat`, `VoiceCall`, `Call` (customer); `Console`, `Shipments`, `Conversation`, `Thread` (the messages and the reply field), `timeline`, `Numbers`, `Brands` (desk) and their parts: `Enter` (the door: a yes on the open demo, a password on a real desk), `Scope` (whose chats, which days), `Demo` (test data), `Outcome` (book by hand), `Proof`, `Ask` (are you sure) |
| `web/src/styles/` | Plain CSS: `base` (the four colours, type, buttons, the card), then one file per area: `landing`, `chat`, `console` (frame, door, toolbar), `list`, `case`, `numbers` (with brands) |
| `fixtures/` | The pilot pack: 2,000 NDR events, 300 sample conversations |
| `tests/helpers.ts`, `faulty.ts` | A whole app in memory for a test; a network that fails on demand |
| `tests/web/` | Nine stories in a real browser: a customer books, a lost first request, the desk takes over, the desk books, a colleague was faster, the sandbox is down, a slow line, a deploy breaks the live line, an empty desk. Run by `npm run test:web`, not by `npm test` |
| `tests/evalsets/` | Whole chats: `adversarial` (edge cases), `judged-chats` (what the last judges broke), `qa-holdout`, `-2`, `-3` and `addresses`, `-2` to `-4` (independent testers' cases). Single messages: `yes-or-not` (answers to a read-back), `days`, `phone-and-bell`, `address-talk` and its later parts, `everyday`, `questions`, `phrasings`, `two-wishes` |

Conversation states: `AWAITING_REPLY`, `COLLECTING`, `AWAITING_CONFIRM`, `RESOLVED`, `CLOSED` (abuse, or by the desk),
`OPTED_OUT`, `WITH_OPS`. A separate `human` flag marks takeover.

## Conventions

- TypeScript, ES modules, run with `tsx`. No build step for the server.
- No agent framework, queue or cache server. One process, one SQLite file.
- Functions take `ctx` first. Tests inject the clock, the LLM and a no-wait sleep through `createCtx`.
- Comments say why, not what. Keep files under about 500 lines. Style: `npx prettier@3 --write`, settings in `.prettierrc.json`.
- A behaviour change needs a test. A new customer-facing sentence needs all four languages; the lint test checks.
- New TMS behaviour goes in `tools/fake-tms.ts` first, then in the client.
- Never print a TMS key, phone, address or pincode. Use `log()`.

# Dellivery NDR Rescue

An agent that saves failed cash-on-delivery shipments. When a delivery fails, it messages the customer on a
WhatsApp-style chat in their language, agrees one fix, reads it back, and after a clear yes writes it to the
transport system (TMS). An ops console shows every conversation and lets a person take over.

Built for India AI Open, Round 2 (Forward Deployed Engineer, Build). **Live: https://ndr-rescue-production-8f4de423.up.railway.app**
(the screens are also at https://ndr-rescue-iota.vercel.app, which passes every API call on to the first address)

## Try it on your machine

Requires Node.js 22.16 or newer. No key, no account, no Docker.

```
npm install
npm run build
npm run demo
```

Open http://localhost:8090. It runs the whole product against a local copy of the TMS, with 120 failed deliveries in it.

1. **Be the customer.** Pick a failure and a language, start the chat, and answer the way you would on a phone.
2. **Be the desk.** Open the console (one button, one yes, no password), find your chat, take it over, book something, hand it back.
3. **Watch it work.** In the console, choose Demo, then "12 customers", then open Numbers.
4. **Let it call you.** Open a chat as the customer and leave it open. In a second window, open that chat at the desk and press "Skip to reminder":
   the reminder goes out, and then the customer's page rings. Answer with the keys. Without a desk: "Call me" on the start page.
   Try it on a phone or in Microsoft Edge: they usually have Hindi and Tamil voices. A desktop Chrome without one stays silent and shows the text.

## Setup with the real sandbox

```
npm run probe        # creates a sandbox key and prints it once
npm run build
npm run dev          # http://localhost:8080
```

Before the last line, copy `.env.example` to `.env` and set `TMS_API_KEY` to that key and `APP_SECRET` to a long random string. Everything else has a
default. `LLM_API_KEY` (Groq) is optional: without it the agent runs on rules only. Each variable is explained in [.env.example](.env.example),
the deployment in the [runbook](docs/runbook.md).

## Test logins

**None needed.** No account, no password, on the live link too.

| Who | How to get in |
| --- | --- |
| Customer | Start page, "Open chat". Every chat gets its own private link |
| Ops desk | Start page, "Open desk", then "Yes, open". You come in as a guest and see test data only |
| Automated tests | `POST /api/eval/conversations` and `POST /api/eval/conversations/:id/messages`, with your own sandbox key. Use the Railway address |

A desk for real customers asks for a password as soon as `OPS_PASSWORD` is changed.

## Feature status

"Live" means seen working on the live link, with the real TMS sandbox. Acceptance per item: [requirements](docs/PRD.md).

| | Feature | Status |
| --- | --- | --- |
| M1 | [Discovery note](docs/discovery.md), two pages | Done |
| M2 | TMS client: retries, backoff, rate limit, pagination, idempotent writes | Live |
| M3 | Conversation agent: five failure reasons, four languages, slot, address with pincode check, landmark, prepaid, read-back, one reminder, polite close | Live |
| M4 | Write-back, and a timeline of every event per shipment | Live |
| M5 | Ops console: live list, filters, conversation, takeover, metrics | Live |
| M6 | Personal data masked, no promises, STOP | Live |
| G1 | Eval harness on the 300 samples, cost per rescue | Live |
| G2 | Settings per brand: tone, allowed fixes, languages | Works, tested on the fake TMS |
| Bonus | Pincode serviceability check; Hindi and Tamil in their own script | Live |
| Bonus | Voice call when the customer does not reply | Works in the browser, by keys. No real phone rings |
| Not built | WhatsApp Business, real telephony, several servers | See [known limits](#known-limits) and [the architecture](ARCHITECTURE.md) |

## How it works

```
TMS (NDR feed) -> ingestion (webhook + poller) -> conversation engine -> customer chat / eval hooks
                                                        |
                              understanding (rules, then LLM on masked text)
                                                        |
                         confirmed outcome -> outbox (idempotency key) -> TMS -> timeline
```

- **Replies are templates** in English, Hinglish, Hindi and Tamil. The model never writes to the customer.
- **It answers everyday questions itself**, before and after the booking: who is this, is this a scam, how much do I pay, can I pay
  by UPI, where is my order, nobody came. Fixed sentences, filled with facts from the shipment; then it returns to the open question.
- **No outcome is written before a clear yes.** Only a STOP needs none. Fixed rules decide what a yes is, never the model. "Yes", "book it" or "tomorrow evening"
  after that read-back count, also with a note for the courier or a harmless question beside them ("yes, how much do I pay?"). A
  condition, another day or a new number does not: it is asked or read back again.
- **Wishes for the courier are passed on.** "After 6", "call me first" or "don't ring the bell" go into the note of the booking as
  fixed sentences. The agent says that it cannot fix an exact time.
- **Every write has an idempotency key**, saved before sending and reused on every retry, so one yes cannot book two couriers.
- **The desk is told when a chat needs a person**: one line to its own chat tool (Slack, Google Chat, Mattermost, Discord) through a
  webhook, with the reason and a link to the chat. No customer data is in that line. Set `DESK_ALERT_URL` to turn it on.
- **The model never sees personal data.** Only words from a fixed everyday list are sent; every other word becomes `[word]` and every
  digit `#`. Addresses are read on our side only.
- **Our own writes are checked again** two minutes later. If the TMS holds something else, the desk sees it. Chats from the eval hooks are
  left out: each check would cost the tester's key one of its 30 calls a minute.
- **STOP** opts the customer out in the TMS and here, in every state, also when a person has the chat.
- **No answer to the reminder?** A simulated phone call reads the question aloud in the customer's language, if the browser has a voice for it, and
  always shows it as text. The answer comes by key, through the same read-back and the same yes. It rings only while the customer has the chat page open: no real phone is dialled.
- **The console hides the customer's name, address and phone number** until someone asks to see them, and that is logged. So are places
  and long numbers in what customers write. Another person's name in an ordinary message stays readable.
- **The desk is live**: figures that count, one bar of every chat by stage that filters the list, a five-step progress line per
  shipment. Every count comes from the API. Plain React and CSS, no chart or animation library.

More: [architecture](ARCHITECTURE.md), [system design](docs/SYSTEM_DESIGN.md), [discovery note](docs/discovery.md),
[requirements](docs/PRD.md), [runbook](docs/runbook.md), [walkthrough notes](docs/walkthrough.md) and their [one-page version](docs/walkthrough-one-page.md).

## What has been tested

| What | Against | Result |
| --- | --- | --- |
| 300 sample conversations through the eval hooks | The live link, with the real TMS sandbox | 300 of 300, on version `ae0a97a` (26 Dec, 18:25 IST). Every run: `docs/eval-report.md` |
| The same on a bad day: random 500s, lost answers, broken connections, retries refused with a 4xx, customers who write again | A local fake TMS | 300 of 300, one booking each |
| 256 conversations by three independent testers, first try, rules only | Fake TMS | 182 (71%); after fixes all |
| Eight new chats that the rules cannot read, language model on | The live link, with the real TMS sandbox | 8 of 8 |
| The 256 again, first try, with the language model | Fake TMS, Groq | 198 (77%): 16 fixed, none broken |
| 160 address chats by two more testers, first try, rules only | Fake TMS | 82 (51%) saved word for word; the code before scored 28 |
| Three blind side-by-side rounds: AI testers play the customer against the new and the old version | Fake TMS, rules only | Round 1: new 47, old 4, ties 9. Round 2: new 38, old 2, ties 20. Round 3, against the winner of round 2: new 15, old 1, ties 8 |
| 675 answers to a read-back by testers who had not seen the code, first run | Rules only | 374 of 375 that are no yes were held back; 132 of 300 yeses taken at once, the others asked once more |
| Our writes, read back two minutes later | The real TMS sandbox | 3 of 3 agree |
| Units, end-to-end flows and safety rules (`npm test`) | Fake TMS | All pass, on every push |

A rush on one TMS key: 28 calls a minute are enough for 14 bookings, each with a look first. Of 30 customers who say yes at once 14 are booked in that minute, the others
hear that it is noted and are booked in the next two, each exactly once (fake TMS).

The samples are templated, so a perfect score on them is a floor, not a forecast: expect 70 to 80% on wording it has never seen, and
about half on new address wording, which never goes to the model. Most misses ask one question too many or save a stray word. Of the 74 first-try misses of the rules, one
booked a wrong day, one wrote an old address and one missed a STOP; all three are fixed. None booked twice.
Details and limits: [docs/eval-report.md](docs/eval-report.md).

## Commands

| Command | What it does |
| --- | --- |
| `npm run verify` | Types, all tests, build |
| `npm run test:web` | The screens in a real Chrome or Edge, after `npm run build`: nine stories, among them a booking, a takeover, a colleague who was faster, a slow line, the sandbox down |
| `npm run demo` | The whole product on a fake TMS |
| `npm run dev` | The server on the TMS named in `.env` (copy `.env.example`) |
| `npm run probe` | Creates a sandbox key and records how the real TMS answers |
| `npm run replay`, `replay:chaos`, `replay:adversarial` | Sample and edge-case conversations on the fake TMS |
| `npm run replay:live -- <url>` | Conversations through a running app and the real sandbox; `--all` for all 300, `--addresses` for the 240 address chats, `--stand-in` on the app's own copy of the TMS |
| `npm run transcript -- ADV21` | Prints the chat of a case |

## Known limits

- The chat is a web page, not WhatsApp. The voice call is simulated in the browser; no phone rings. Hindi and Tamil are read aloud only where the
  browser has such a voice (a phone or Microsoft Edge usually does); otherwise the words are shown large.
- The console can show a name or a place that a customer typed in free text ("my brother Suresh"), when no rule recognises it. The language
  model never gets such a word: it sees only words from a fixed list.
- The call speaks only if the browser has a voice for the language. Without one it is silent and the text is on the screen.
- Before our first message we ask the TMS whether this customer has said STOP to somebody else, as long as it has calls to spare (12 a minute). When
  hundreds of failures come in at once, some first messages go out without that look.
- A plain STOP is always heard. Of the longer ways to say it, about a quarter were not heard by the rules when testers tried new ones.
  Those are fixed ("not interested, please stop", "kitne msg bhejoge, band karo"), and people will find others.
- When the organisers' sandbox gives no test parcels, as on 26 Dec, the start page says so and new chats run on our own stand-in: the fake TMS of
  our tests, inside the server. The chat and the desk say so. Nothing else can reach it: not real parcels, the poller or the eval hooks.
- The desk's names are what people type or a guest number: everybody shares one password, so the timeline says who somebody claims to be.
- We stop offering a slot an hour before it ends, although the TMS would still take it.
- One server and one SQLite file. That is enough for the pilot; [the architecture](ARCHITECTURE.md) says what changes after it.
- Hindi and Tamil sentences have been checked by AI reviewers, not yet by native speakers.
- The second address on Vercel (`vercel.json`) serves the screens and passes `/api` on to Railway. Callers that come through it
  most likely share Vercel's addresses, so the limits per caller are coarser there. Test the eval hooks on the Railway address.
- Chats at the same moment on one TMS key share its 30 calls a minute. In a local test on 26 Dec, 12 chats at once were all booked within a
  second. Of 25 chats at once, 22 waited 57 seconds for their "yes", because 25 chats need at least 50 calls. The hook waits rather than lose a booking.
  To get this far, a test chat that read its parcel under a minute ago is booked without a second look when half of the minute's calls are used.
  A real customer's chat always gets the look: it is what stops a second courier.
- Once an outcome is written, only the desk can change it: the TMS adds a second booking instead of moving the first.

## AI usage log

This project was built with an AI coding assistant, Claude Code (Claude Opus and Claude Fable). It wrote most of the code, the tests and the documents,
under the author's direction. The rules it worked under are in [CLAUDE.md](CLAUDE.md) and [AGENTS.md](AGENTS.md).

| When | What AI was used for |
| --- | --- |
| 24 Dec | Probing the sandbox, the server, the first screens, the fake TMS, the tests, the first deployment, unseen test chats |
| 25 Dec | Everyday talk in four languages, review of the Hindi and Tamil sentences, the desk, alerts, side-by-side rounds of old against new replies |
| 26 Dec | Rounds of AI judges who scored a frozen copy and tried to break it, an audit in six parts, the fixes, the new look |

**What the author decided:** hosting on Railway with a second address on Vercel, Groq as the only language model, a desk without a password for this demo, alerts without
customer data, the look of the screens, which findings to work on, and when to publish. The author made the accounts and entered the keys.

**What the AI scores are worth:** the judges and testers were AI as well, so their scores and test chats are a check, not proof. The replays against the organisers' real
sandbox are the stronger evidence. All of it, misses included, is in the [eval report](docs/eval-report.md).

**AI inside the product:** one model, `openai/gpt-oss-120b` on Groq. It gets a message only when the rules cannot place it, with every name, number and unknown word masked, and
returns one label from a fixed list. It never writes to a customer and never decides what a yes is.

## Layout

`server/src` is the service, `web/src` the screens, `tools` the fake TMS and the test tools, `fixtures` the pilot data.
That data comes from the organisers' public pack and is generated: 16 first names and 12 last names in every combination, on seven
address patterns. The service sends nothing to those numbers.
The "Map of the code" table in [CLAUDE.md](CLAUDE.md) says what each file does.

# Product requirements

What we are building and how each part is accepted. Source of truth for scope: `docs/source/`. If this file and the
problem statement disagree, the problem statement wins.

## Goal

When a cash-on-delivery shipment fails (an NDR), message the customer in their language, agree one fix, confirm it,
and write it to the TMS exactly once. Give the ops desk one screen to see everything and step in.

Client targets in four weeks: RTO rate from 31% to below 24%, re-attempt success above 70%, median time to resolve
under 2 hours, cost under INR 10 per rescued shipment. Baselines and formulas are in `docs/discovery.md`.

## Users

- **Customer**: failed delivery, on a phone, writing English, Hinglish, Hindi or Tamil. Wants it fixed in one or two messages.
- **Fatima, NDR desk lead**: wants to handle only the chats that need a person.
- **Ritu, Head of Last-Mile Ops**: wants rescues, cost per rescue, and proof when something goes wrong.
- **Graders**: automated tests through the eval hooks, then a person on the live link, then a 20-minute walkthrough.

## Requirements and acceptance

Status on 26 Dec. **Works** = built, tested, and seen working on a developer machine; "real TMS" means the real sandbox was
behind it; "live" means seen on the public URL. The console was used on the public URL on 26 Dec, as a guest.

| Id | Requirement | Accepted when | Status |
| --- | --- | --- | --- |
| M1 | Discovery note, 2 pages at most | Users, today's process, metrics, scope, non-scope, risks; prints to 2 pages | Done; shortened on 25 Dec, prints on 2 A4 pages at 10.5 pt with 20 mm margins and at 11 pt with 25 mm |
| M2 | TMS client: retries, backoff, rate limit, pagination, idempotent writes | Real sandbox replay under 30 calls a minute; one booking per intent when responses are lost | Works, live: 300 of 300 samples, on version `5a1822c` |
| M3a | Right opener per failure reason and courier remark (8 variants) | Each variant shown on the live link | Works, live |
| M3b | Replies in English, Hinglish, Hindi, Tamil, following the customer | Live replay correct per language; native reader has checked Hindi and Tamil | Works, live; still unread by native speakers |
| M3c | Collects slot, address with pincode check, landmark, prepaid; echoes it back | Nothing is written before a yes | Works, live |
| M3d | One reminder, then the desk | Timeline shows exactly one reminder, then handoff | Works |
| M3e | Polite close on abuse; refusal confirmed once, then RTO | No TMS write on abuse | Works, live. Swear words by a fixed list in three scripts; a new one gets our question again |
| M4 | Write-back and per-shipment timeline | Every message, reading, confirmation, write and result visible per shipment | Works |
| M5a | Live list with filters | Stage, failure reason, brand, language, city, source, period, search; the longest wait first; updates without reload | Works |
| M5b | Conversation view | Chat, timeline and writes on one screen | Works |
| M5c | Human takeover | Agent goes silent; one named person holds the chat; they can reply, act, close it or hand it back | Works |
| M5d | Metrics | Contacted, resolved, rescued %, time to resolve; match the database; for the pilot, the demo or the tests, and by period | Works |
| M6 | PII masked, no promises, STOP | Safety tests green; masked text visible on the timeline | Works, live; measured with a real model |
| G1 | Eval harness and cost per rescue | `docs/eval-report.md` plus the figure on the console | Works, live |
| G2 | Per-brand tone, actions, languages | Changing a setting changes the next chat | Works |
| B1 | Pincode serviceability | Unserved pincode refused in the same turn | Works, live |
| B2 | Hindi and Tamil script replies | Shown on the live chat | Works, live |
| B3 | Voice call when there is no reply | In-browser call with audio and keypad works live | Works: day, time, read-back and yes by keys, 8 for STOP, 3 for a person. To be heard once by the author on a phone; a Tamil voice depends on the device |

## Screens

All built. All work at 380 px wide, with loading, empty and error states.

1. **Landing `/`**: one line on what this is, link to a customer chat, a button to the console that asks yes or no, health status.
2. **Customer chat `/c/:token`**: bubbles, quick-reply chips, typing indicator, live updates, "a person has joined" notice. `/call/:token` is the simulated phone call.
3. **Console `/console`**: open to guests on the demo, a name and a password on a desk with its own `OPS_PASSWORD`; metric tiles; one bar of all chats by stage, which filters the list; filters, search, period; live list, sorted by longest wait, newest or rupees at risk; a Demo menu: one test chat, or twelve simulated customers.
4. **Shipment `/console/chat/:id`**: five-step progress line, chat, timeline, proof of the outcome, masked customer details with reveal, takeover, reply, outcomes by hand, close, hand back.
5. **Numbers `/console/numbers`**: funnel; how the chats ended; questions the agent answered itself; breakdowns by reason, language, brand; what-if with sliders; TMS retries, recovered calls, duplicates prevented; cost per rescue.
6. **Brands `/console/brands`**: tone, allowed actions, languages, Hinglish openers, support contact.

**Look.** Four colours: cream, caramel, coffee, brownie. Together, as a gradient, they are an ornament (the road picture, the door, bars) and never lie
behind text. A state has an icon and words first, and a colour last, so every screen also works in black and white. One kind of card, one set of
icons, 28 px above every section. Text starts at the left. Buttons of one or two words, all of them give way when pressed. Dates as people say
them ("tomorrow evening, 28 Dec"). A product has a drawn picture; a customer has none, because the TMS sends no photo and we do not invent one.

## Out of scope

Real WhatsApp delivery, taking payments, courier routing, slot capacity, refunds or disputes, real phone calls,
languages beyond the four, more than one server instance.

## Later, if time allows

Final-outcome capture, handoff-to-test-case button. Built since: trace view, evidence card, reconciler,
finance what-if, everyday talk, the disputed attempt as a note and a count, and an alert to the desk's own chat tool when a chat
needs a person (the author's choice on 25 Dec; it carries no customer data). Cut, with reasons in `docs/PLAN.md`: autonomy dial. Rejected, see ARCHITECTURE: a circuit breaker for the TMS.

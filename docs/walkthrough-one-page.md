# Walkthrough on one page

We agree one fix, read it back, and write it once, only after a yes. [Long version](walkthrough.md).

## Demo route

1. Landing page: "Not reachable", "English", then "Open chat". Answer in Hinglish.
2. Type `kaun bol raha hai?`, `kal subah`, `nahi`, `shaam ko`. "Nothing is written yet."
3. Type `haan`. "Now it is booked." On a Saturday it offers Monday: no Sunday delivery.
4. Console, the same chat: five steps, timeline, "Proof".
   Still there: "Skip to reminder" on an unanswered chat. The customer's window rings, and keys book it.
5. Code, in `server/src`: `route` in `engine.ts`, `execute` in `outcome.ts`, `writeAlone` in `outbox.ts`.
6. `npm run replay:chaos`: lost answers, one booking each. Then the Numbers page.

## Role-play: "Your bot sent a courier at the wrong time"

1. **Own it.** "A courier made a run for nothing. I am sorry. Give me the parcel number."
2. **Show it.** "This is what they asked, what we read back, and their yes."
3. **Say which case.** "Our words were not clear", or "we misread it". Both are ours to fix.
4. **Fix it.** "I book the right time. The old run stays, so your desk tells the courier."
5. **Prevent it.** "This message is a test from today. On Friday we check 50 chats."
6. **"Never again?"** "I cannot promise that. You can switch booking off per brand."

## Scoping trade-offs

- **Web chat, not WhatsApp:** that needs a business account. It is the first thing to build next.
- **Fixed sentences, not a talking model:** stiffer, but it cannot promise a refund.
- **One process, one SQLite file:** easy to run, but one server only.
- **Week-1 split: built, off on the live link.** `DESK_SHARE_PCT=50` leaves half to the desk; Numbers shows both sides.

## Week 1 (limits are proposals, to agree with Ritu)

1. **Agent against desk,** half each by the last two AWB digits. Goal: 10 more rescued per 100.
2. **Wrong outcomes** in 50 checked chats: stop above 2.
3. **Double bookings, messages after a STOP:** one is an incident.
4. **Why a person was needed:** fix the biggest reason first. The RTO rate comes later, from scans.

## "Explain this line"

- **Why is nothing booked twice?** The key is saved before we send; every retry reuses it. `writeAlone`, `outbox.ts`
- **What is in the key?** A hash of tenant, NDR, action, payload. `idempotencyKey`, `crypto.ts`
- **The TMS answer is lost?** We read the shipment. Not there? A job retries. `sendAndSettle`, `outbox.ts`
- **30 calls a minute?** We stop at 28; background work gets 12, reading new failures 4 of its own. `acquire`, `rateLimiter.ts`
- **Who decides it was a yes?** Fixed rules, never the model. `isYes`, `confirm.ts`
- **What does the model see?** Only everyday words from our list. `maskForLlm`, `mask.ts`
- **STOP?** Saved here first, then sent to the TMS, then silence. `optOut`, `stop.ts`
- **Who writes the sentences?** We did: templates in four languages. `render`, `templates.ts`

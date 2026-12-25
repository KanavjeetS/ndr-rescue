# Progress

The project's memory between sessions. Claude reads it at the start of every session.
Update it before each commit: tick items, add the proof, keep it under 80 lines.

**Now:** live on Railway, Free plan, US West. **Next step:** `DESK_ALERT_URL` on Railway by the author, native readers, walkthrough rehearsal.
**Live URL:** https://ndr-rescue-production-8f4de423.up.railway.app (screens also at https://ndr-rescue-iota.vercel.app) **Last live replay:** 24 Dec 20:35Z (25 Dec, 02:05 IST) on that URL, with everyday talk live: 300 of 300; address chats 219 of 240, all misses known.

## Handover, 25 Dec (work stopped halfway; nothing of it is live)

- Branch `fix/talk2` holds everything finished since the last push. Not merged into `main`, not pushed, not tried on the real sandbox.
- Blind side-by-side rounds: round 1 (60 pairs) new 47, old 4, ties 9; round 2 (60 pairs) new 38, old 2, ties 20.
- Yes gate on 315 lines from an independent tester who had not seen the code: 155 of 155 messages that are no yes were held back;
  84 of 160 clear yeses were taken at once, the other 76 get another question. That second number is the next thing to improve.
- Unfinished and untested, one WIP commit each: `fix/addr3` (chat taken for an address), `fix/talk3` (fraud question, money, claims).
- Known wrong: "thursday raat ko lautunga. friday ko bhej dena" is read as Thursday, "friday hi chahiye" then gets the 3-day limit.
- Next: the 76 yeses, the two WIP branches, `replay:chaos` and the web build on the new code, docs and walkthrough, merge, push,
  live test on both addresses, then the Jev trial (needs the author's account, key, spend and consent).
- Notes for the docs, the numbers and the 315 lines: `docs-todo.md`, `numbers.md`, `blind1.mjs` in the shared `.git` folder.

## Done

- [x] P0: public repo, CI green, sandbox probed (`npm run probe`; findings in `docs/SYSTEM_DESIGN.md`), adapters and fake TMS corrected
- [x] P0: both booking gaps closed, limits on login and eval hooks, default `APP_SECRET` refused in production
- [x] P1: `tools/replay-live.ts`; Docker image built, run, restarted, chats kept; deployed; all 300 samples passed on the live link; a chat booked there in the browser
- [x] P2: landing page, customer chat, simulated voice call. Seen at 380 and 1280 px on the fake TMS
- [x] P3: console with list, shipment, numbers, brands. Takeover, reply, manual outcome, reveal, hand back seen working
- [x] P4: safety review, twelve findings fixed with tests; three unseen test sets (74%, 71%, 68% at first); extras 1 to 6
- [x] Own sandbox tenant: 200 NDRs ingested by polling, a Hindi chat booked, three writes compared later, on the real TMS
- [x] P5, local part: README, runbook, system design, `docs/walkthrough.md`
- [x] Language model measured (Groq, gpt-oss-120b): 182 to 198 of 256 at first sight, 16 fixed, none broken, no wrong booking added
- [x] Model on for the live link: 8 of 8 chats that the rules cannot read, right in the real TMS
- [x] Address wording: three new sets of 80 chats. Unseen, the old code got 14 and 14 of 80, the new code 39 and 43
- [x] 25 Dec: everyday talk (13 topics, four languages), wording reviewed by two AI readers, the desk redesigned with motion
- [x] 25 Dec: a tester broke the first talk version (98 of 255 requests misread, four chats with a wrong write); fixed, 16 left, none a sure talk
- [x] 25 Dec: second address on Vercel, deployed by the author; pages, API, live updates and a booking checked through it
- [x] 25 Dec: everyday talk on the live link: seven typed chats, one fault found and fixed there (`docs/eval-report.md`)
- [x] 25 Dec: desk alerts (`server/src/alerts.ts`): seven tests against a stand-in chat tool; not yet sent to a real one
- [x] 25 Dec, `fix/desk2`: the judge's desk gaps (promise guard, time from the failed attempt, phone search, last words in the queue, pincode against city, brand changes, keyboard). Seen at 1366 and 390 px on the fake TMS, not live

## Open

- [ ] Address wording is still the weakest point: about half was saved word for word at first sight on 24 Dec
- [ ] P5: two walkthrough rehearsals, final smoke test, checklist in `docs/PLAN.md`

## Facts learned

- 24 Dec, probe: a new idempotency key adds a second booking; the same key returns the first answer.
- 24 Dec, probe: all test NDRs share one customer phone, so eval opt-outs are stored per shipment.
- 24 Dec, probe: 30 calls per key per clock minute. `Retry-After` is honest, so we wait instead of failing.
- 24 Dec, live: a hidden test that shares one key across chats will use that budget up. The slowest answer was 48.6 s.
- 24 Dec, burst of 48 simulated customers: writes that found no budget were kept and all landed, none twice.
- 24 Dec, own tenant: 45% of failed attempts are logged at night and the feed holds old NDRs, so "within 30 minutes" is low.
- 24 Dec, Railway: its proxies change with every call, so limits per visitor must use `X-Real-IP`. `railway.json` is ignored.
- 24 Dec, unseen sets: new wording keeps coming. Without a model expect about 70% at first sight, mostly a question too many.
- 25 Dec, live: "koi nahi aaya tha, jhooth mat bolo" was closed as abuse. Calling our record a lie is now a complaint, with a test.

## Decisions made

- 24 Dec: one outcome per NDR is written by the agent. Any later change goes to the desk, because the TMS adds bookings.
- 24 Dec: a yes is made of yes-words, politeness and the read-back said again. 25 Dec: a note, a harmless question or the reason may
  stand beside it (`yesAnd.ts`); a condition, a number or another day may not. The model's yes never counts after a read-back.
- 24 Dec: names, addresses and numbers are hidden in the console, chat included, until someone reveals them; that is logged.
- 24 Dec: the demo password is shown on the landing page only while it is the published default. All data is test data.
- 24 Dec: while an address is the subject, nothing goes to the LLM.
- 25 Dec: wishes for the courier go into the booking's note as fixed sentences; an hour inside the slot is passed on, never promised.
- 24 Dec: the autonomy dial is cut. 25 Dec: a disputed attempt is noted on the timeline and counted; nothing goes to the TMS.
- 25 Dec: everyday talk is looked for last and never covers a no, a STOP or a request. The model still never writes to the customer.
- 25 Dec: the desk is alerted in its own chat tool by one webhook line of codes and a link. No customer data, no alert for silence.
- 25 Dec: no Next.js and no animation library: plain React and CSS, 65 lines of hooks. The server stays on Railway (SQLite, timers, SSE).

## Waiting on the author

- A look at the console on the live link: log in with the password on the start page, take over a chat, fix it by hand
- Railway usage: the Free plan stops the site when $5 is used up in a month
- Replace the Groq key in `.env` and on Railway once before hand-in
- A Hindi and a Tamil reader for `server/src/agent/templates.ts` and `answers.ts`
- Desk alerts: make an incoming webhook (Slack, Google Chat or Discord) and set `DESK_ALERT_URL` on Railway; steps in `docs/runbook.md`
- Listen to the voice call once in a normal browser
- Read `docs/walkthrough.md`, then rehearse twice

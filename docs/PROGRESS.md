# Progress

The project's memory between sessions. Claude reads it at the start of every session.
Update it before each commit: tick items, add the proof, keep it under 80 lines.

**Now:** live on Railway, Free plan, US West; the fixes of the fourteenth round are in. After that run: the desk's top bar, its "TMS differs" alarm, the start page asks again after a lost answer, and the papers the form asks for (`ARCHITECTURE.md` moved to the root). **Next step:** the author submits; `DESK_ALERT_URL` by the author, native readers, walkthrough rehearsal.
**Live URL:** https://ndr-rescue-production-8f4de423.up.railway.app (screens also at https://ndr-rescue-iota.vercel.app) **Last live replay:** 26 Dec 12:55Z (18:25 IST) on that URL, version `ae0a97a`: 300 of 300 in the real sandbox, which saves again since 11:33Z.

## 26 Dec

- Four blind testers, one per language, on `11bbdaa`: 11 to 12 of 20. About 40 chats with a wrong write among them. Fixed. Code tidied, same replies in all 933 chats. Two more blind rounds and a second look at the write path (`notes-landmarks-days`, `change-of-mind`, `restarts-and-races`); the desk without a password; then three fresh judges on `585f753`: 87 of 100, bonus 28 of 30. Fixed (`open-desk`).
- Four more judges on `118a4ca`: conversation 16.5 and 15 of 20, TMS 13.5, write-back 14, desk 13.5, engineering 13 of 15, safety 7 to 9 of 10, bonus 26 of 30. All findings fixed (`stop-person-refusal`, `tms-busy-hour`), except one wait we keep.
- Sixth round on `33fd262` and seventh on `64cc0e1` (`judged-chats`, `writes-late`, `desk-after-outcome`, `test:web`). The sandbox made no test parcels from this morning until 17:03 IST (500), so the start page offers a labelled stand-in (`tms/standIn.ts`). Scores of every round: `docs/eval-report.md`.
- Eighth round on `710ea5b`: conversation 17.5 and 17, TMS 13.5, write-back 13.5, desk 13.5, safety 8.5 to 9.5, engineering 13, discovery 9.5, bonus 27. Fixed: room for look and write together (30 yeses in a minute: 14 booked at once, before 0), prepaid switched elsewhere, a return made elsewhere, the courier's note, the laptop layout. Built: the pilot's split (`DESK_SHARE_PCT`).
- Ninth round on `297beff`: conversation 17 and 14.5, TMS 14.5, write-back 13, desk 13.5, safety 7.5 to 9.5, engineering 14.5, discovery 9.5, bonus 26. Fixed: the desk looks at the TMS before it books (`desk-sees-the-tms`), and the chat faults (`round-nine`). 564 tests.
- Tenth round on `69d786f`: conversation 17 and 16, TMS 14, write-back 12.5, desk 13, safety 8 to 9, engineering 13.5, discovery 9, bonus 26. Fixed: the retry job looks for the desk too, a restart waits for answers (`desk-and-retry`, `writeback/plans.ts`), and the chat faults. 575 tests.
- Eleventh round on `2e52015`: conversation 16.5 and 16, TMS 14, write-back 14, desk 13.5, safety 8 to 9, engineering 13.5, discovery 9.5, bonus 27. Fixed: a STOP that only the TMS knew, the desk's STOP on the other parcels, no desk booking without a look, a limit per guest (`judged-round-eleven`), shorter rows on a laptop, and the chat faults (`nlu/plainly.ts`). 582 tests. After that, found on the live link: the desk's figures took 12 s for want of an index; now 41 ms with 1,500 chats. Then the author's checklist: packed files, login in a cookie, a role for leads, daily copy, p95, skeletons (591 tests, six stories). What is not built and why: ARCHITECTURE.
- Twelfth round on `9657d25`: conversation 16.5 and 17, TMS 14, write-back 14, desk 13, look 8 of 10, safety 8.5 to 9, engineering 14, discovery 9.5, bonus 27. Fixed: calm retries, the key replaced in place, two runs flagged, the remark masked (`judged-round-twelve`), screens and chat faults. 599 tests. The sandbox reads but saves nothing (500), so no live replay yet; 24 of 24 typed chats right on the live link, on our own copy of the TMS.
- Thirteenth round on `77dd931`: conversation 16 and 17, TMS 14, write-back 14, desk 13, look 8.5 of 10, safety 8.5 to 9, engineering 14, discovery 9, bonus 27. Fixed: retries within the background's calls, a customer ends a retry, unknown parcels end, an hour of lead (`judged-round-thirteen`), untrue texts at the desk, chat faults. 605 tests.
- New look, the author's wish: cream, caramel, coffee, brownie; own icon set, app icon, opening, short labels (`docs/PRD.md`, "Look"). Seen at 390, 820, 1366 and 1920 px on the fake TMS.
- The audit: six auditors, one part each; all but two small findings fixed (`audit-doors`, `audit-chats`, `audit-words`). 635 tests, eight stories, on the fake TMS. The live chats no longer need the author's computer: a GitHub job asks the sandbox every 20 minutes and plays all 300 when it saves again.
- Fourteenth round on `aa0467f`: conversation 18 and 16, TMS 14.5, write-back 14, desk 13.5, safety 9 to 9.5, engineering 14, discovery 9, bonus 26. Fixed (`judges-26dec`): "till 10" as "after 10", insisting on "never ordered", landmark and day together, "paid" in Tamil, a look for a STOP before the first message, the stale "TMS differs". 647 tests.

## Done

- [x] P0: public repo, CI green, sandbox probed (`npm run probe`; findings in `docs/SYSTEM_DESIGN.md`), adapters and fake TMS corrected; both booking gaps closed, limits on login and eval hooks, default `APP_SECRET` refused in production
- [x] P1: `tools/replay-live.ts`; Docker image built, run, restarted, chats kept; deployed; all 300 samples passed on the live link; a chat booked there in the browser
- [x] P2: landing page, customer chat, simulated voice call. Seen at 380 and 1280 px on the fake TMS
- [x] P3: console with list, shipment, numbers, brands. Takeover, reply, manual outcome, reveal, hand back seen working
- [x] P4: safety review, twelve findings fixed with tests; three unseen test sets (74%, 71%, 68% at first); extras 1 to 6
- [x] Own sandbox tenant: 200 NDRs ingested by polling, a Hindi chat booked, three writes compared later, on the real TMS
- [x] Language model measured (Groq, gpt-oss-120b): 182 to 198 of 256 at first sight, 16 fixed, none broken, no wrong booking added
- [x] Model on for the live link: 8 of 8 chats that the rules cannot read, right in the real TMS
- [x] Address wording: three new sets of 80 chats. Unseen, the old code got 14 and 14 of 80, the new code 39 and 43
- [x] 25 Dec: everyday talk (13 topics, four languages), wording reviewed by two AI readers, the desk redesigned with motion
- [x] 25 Dec: second address on Vercel, deployed by the author; pages, API, live updates and a booking checked through it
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
- 26 Dec, Windows only: Node can crash while a finished test file closes (`src\win\async.c`). The file is then shown as failed with no failed test in it. Run it again.

## Decisions made

- 24 Dec: one outcome per NDR is written by the agent. Any later change goes to the desk, because the TMS adds bookings.
- 24 Dec: a yes is made of yes-words, politeness and the read-back said again. 25 Dec: a note, a harmless question or the reason may
  stand beside it (`yesAnd.ts`); a condition, a number or another day may not. The model's yes never counts after a read-back.
- 24 Dec: names, addresses and numbers are hidden in the console, chat included, until someone reveals them; that is logged.
- 26 Dec: no password on the public demo, the author's wish: a yes opens the desk as "Guest 1234". A private `OPS_PASSWORD` brings the form back.
- 24 Dec: while an address is the subject, nothing goes to the LLM.
- 25 Dec: wishes for the courier go into the booking's note as fixed sentences; an hour inside the slot is passed on, never promised.
- 24 Dec: the autonomy dial is cut. 25 Dec: a disputed attempt is noted on the timeline and counted; nothing goes to the TMS.
- 25 Dec: everyday talk is looked for last and never covers a no, a STOP or a request. The model still never writes to the customer.
- 26 Dec: a time they are busy is a time they rule out. A gate or a floor goes to the courier as "ask our desk", never as a number: it may be a piece of an address.
- 25 Dec: the desk is alerted in its own chat tool by one webhook line of codes and a link. No customer data, no alert for silence.
- 25 Dec: no Next.js and no animation library: plain React and CSS, 65 lines of hooks. The server stays on Railway (SQLite, timers, SSE).

## Waiting on the author

- Railway usage: the Free plan stops the site when $5 is used up in a month
- Replace the Groq key in `.env` and on Railway once before hand-in
- A Hindi and a Tamil reader for `server/src/agent/templates.ts` and `answers.ts`
- Desk alerts: make an incoming webhook (Slack, Google Chat or Discord) and set `DESK_ALERT_URL` on Railway; steps in `docs/runbook.md`
- Listen to the voice call once in a normal browser
- Read `docs/walkthrough.md`, then rehearse twice

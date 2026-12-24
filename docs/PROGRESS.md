# Progress

The project's memory between sessions. Claude reads it at the start of every session.
Update it before each commit: tick items, add the proof, keep it under 80 lines.

**Now:** P4. P1 is built and proven locally; it waits for a hosting account. **Next step:** see "Waiting on the author".
**Live URL:** none yet. **Last live replay:** 24 Dec, 300 of 300, app on a developer machine, real sandbox, no LLM.

## Done

- [x] P0: public repo, CI green, sandbox probed (`docs/tms-probe.md`), adapters and fake TMS corrected
- [x] P0: both booking gaps closed, limits on login and eval hooks, default `APP_SECRET` refused in production
- [x] P1, local part: `tools/replay-live.ts`; Docker image built, run, restarted, chats kept; `railway.json`
- [x] P2: landing page, customer chat, simulated voice call. Seen at 380 and 1280 px on the fake TMS
- [x] P3: console with list, shipment, numbers, brands. Takeover, reply, manual outcome, reveal, hand back seen working
- [x] Own sandbox tenant: 200 NDRs ingested by polling, one Hindi chat from the landing page booked on the real TMS

## Open

- [ ] P1: deploy, then `npm run replay:live -- <url> --all`; LLM key, then check `llm.ts` against the real model
- [ ] P4: safety review findings, second unseen test set, remaining extras
- [ ] P5: walkthrough notes, two rehearsals, final smoke test, checklist in `docs/PLAN.md`

## Facts learned

- 24 Dec, probe: a new idempotency key adds a second booking; the same key returns the first answer.
- 24 Dec, probe: all test NDRs share one customer phone, so eval opt-outs are stored per shipment.
- 24 Dec, probe: 30 calls per key per clock minute. `Retry-After` is honest, so we wait instead of failing.
- 24 Dec, live: a hidden test that shares one key across chats will use that budget up. The slowest answer was 28.7 s.
- 24 Dec, burst of 48 simulated customers: writes that found no budget were kept and all landed, none twice.
- 24 Dec, own tenant: 45% of failed attempts are logged at night and the feed holds old NDRs, so "within 30 minutes" is low.

## Decisions made

- 24 Dec: one outcome per NDR is written by the agent. Any later change goes to the desk, because the TMS adds bookings.
- 24 Dec: a yes is a yes only if every word is a yes-word, a politeness or a repeat of the read-back.
- 24 Dec: names, addresses and numbers are hidden in the console, chat included, until someone reveals them; that is logged.
- 24 Dec: the demo password is shown on the landing page only while it is the published default. All data is test data.

## Waiting on the author

- Railway account and the go-ahead to deploy (`docs/runbook.md` has the steps)
- LLM API key, entered on the host by the author
- A Hindi and a Tamil reader for `server/src/agent/templates.ts`
- Listen to the voice call once in a normal browser

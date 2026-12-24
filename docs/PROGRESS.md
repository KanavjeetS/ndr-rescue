# Progress

The project's memory between sessions. Claude reads it at the start of every session.
Update it before each commit: tick items, add the proof, keep it under 80 lines.

**Now:** P0. **Next step:** create the public repo and make the first commit, then `/probe-sandbox`.
**Live URL:** none yet. **Last live replay:** never.

## Done

- [x] Server core, eval hooks, ops and chat APIs: 42 tests pass (24 Dec, fake TMS)
- [x] Replays: 300 of 300 samples, also with injected failures; 38 of 38 edge cases (fake TMS, rules only)

## P0 Repo and probe

- [ ] Public GitHub repo, first commit, CI green
- [ ] Sandbox probed; adapters and fake TMS corrected
- [ ] Gap 1: two bookings from two chats
- [ ] Gap 2: going back to an earlier slot
- [ ] Rate limits on login and eval hooks; refuse the default `APP_SECRET` in production

## P1 to P5

- [ ] P1 Live path
- [ ] P2 Customer chat
- [ ] P3 Ops console
- [ ] P4 Depth
- [ ] P5 Hand-in

## Facts learned

(Date, fact, how we know. For example what the real sandbox returns.)

## Decisions made

(Date, decision, reason.)

## Waiting on the author

- LLM API key, hosting account, Hindi reader, Tamil reader

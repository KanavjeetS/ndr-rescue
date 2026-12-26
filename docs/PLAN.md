# Plan

Deadline: Sunday 27 Dec 2026, 23:59 IST. Freeze at 18:00 that day, submit by 21:00.
Track progress in `docs/PROGRESS.md`; this file holds the order and the proof each milestone needs.

**Gate rule:** a milestone starts only when the one before it is proven. The eval-hook path comes first, because
about 60 of the 100 project points run through it.

| Milestone | When | Work | Proven by |
| --- | --- | --- | --- |
| P0 Repo and probe | Thu 24 Dec, night | Public repo, first commit, CI green; `/probe-sandbox`; fix adapters and the fake TMS; close the known gaps below | Probe questions answered; CI badge green |
| P1 Live path | Fri 25 Dec | Deploy with a volume; `tools/replay-live.ts`; add the LLM key and check `llm.ts`; finish `discovery.md` | One case per action and language correct on the public URL; conversations survive a restart |
| P2 Customer chat | Sat 26 Dec, morning | Landing page, chat screen, quick replies, live updates | A chat resolved on a phone |
| P3 Ops console | Sat 26 Dec, afternoon | Login, list, filters, conversation, timeline, takeover, actions, metrics, seeded demo | Takeover and a manual fix done on the live link; tiles match SQL counts |
| P4 Depth | Sun 27 Dec, morning | Full live replay, safety review, brand settings, then extras in the order below | `docs/eval-report.md` written, failures listed honestly |
| P5 Hand-in | Sun 27 Dec, from 14:00 | README, runbook, two walkthrough rehearsals, final smoke test | Checklist below complete |

## Known gaps, closed on 24 Dec

Both were reproduced against the fake TMS, then closed (`writeback/outbox.ts`, tests in `tests/flows.test.ts`).

1. **Two bookings from two chats.** If a second conversation on the same shipment confirms a different slot, a second
   re-attempt is written. The key differs because the payload differs. First learn from the probe whether the real TMS
   replaces or adds. If it adds, one NDR may have only one agent-written outcome, and later changes go to the desk.
2. **Going back to an earlier slot is reported but not sent.** Book A, change to B, change back to A: the outbox finds A
   already applied and skips it, so we say A while the TMS holds B.

The probe showed that the TMS adds. So the agent writes one booking or return per NDR; every later change goes to the desk.

Also closed: login and eval-hook rate limits; the default `APP_SECRET` is refused in production.

## Judged again on 25 Dec

Independent judges scored the whole project against the problem statement, on the code of that morning, and independent
programmers fixed what they found. Findings, scores and the blind comparison of the old and the new agent: `docs/eval-report.md`.

## Extras, in order

1. Evidence card and trace view. 2. Reliability panel. 3. Rupees-at-risk sort. 4. Reconciler.
5. Voice-call overlay (bonus). 6. Finance what-if. 7. Disputed-attempt tag. 8. Autonomy dial.

1 to 6 are built. 7 is built in a small form. 8 is cut:

- **Disputed-attempt tag.** None of the 300 pilot chats contains a customer who says that nobody came, so nothing is written to
  the TMS for it. Since 25 Dec the agent recognises the sentence, answers without arguing, notes `attempt_disputed` on the timeline
  and the Numbers screen counts such chats. Ask Fatima in week 1 how often she hears it and who should act.
- **Autonomy dial.** The agent already writes only after a clear yes, and a brand can turn each action off. A dial between
  "suggest" and "act" would add a second approval path that nobody has asked for.

If time runs short, cut from the end of this list, then the brand settings screen, then the webhook. Never cut the
eval-hook path, the console takeover, or walkthrough preparation.

## Sunday trap

On Fri 25 Dec, "day after tomorrow" is a Sunday. On Sat 26 Dec, "tomorrow" is. Live tests must expect the next valid day.

## Submission checklist

- [x] Public repo, created after 21 Dec, steady commits, CI green (created 24 Dec; the last runs are green)
- [x] Live URL always on; `EVAL_HOOKS_ENABLED=true`; both hooks checked from another network (a developer machine, over the internet: 300 of 300 on version `ae0a97a`)
- [x] M1 to M6 each shown on the live link (the console, M5, on 26 Dec: entered as a guest, chat taken over, written to, handed back, booked by hand)
- [x] `docs/discovery.md` is 2 pages at most
- [ ] Hindi and Tamil templates read by native speakers
- [x] No key, `.env` or real customer data in the repo (history scanned on 25 Dec; phone numbers are the pilot pack's or invented)
- [x] `docs/eval-report.md` states what was tested against what
- [ ] Author can explain every file in `server/src`
- [x] The form's own list, 26 Dec: `ARCHITECTURE.md` in the root with a data model; test logins, feature status and AI usage log in the README; no secret in the whole history; both links played in a private window
- [ ] The live link stays up until 31 Jan 2027: look at Railway's Usage once a week
- [ ] Submitted, and the submission page shows it

## Ask the organisers

1. Request timeout on the hooks? 2. Expected outcome for a Sunday request? 3. Is a re-attempt expected after an address
or prepaid change? 4. Accepted RTO `reason` values? 5. How is the single reminder tested? 6. Is the opener's language checked?

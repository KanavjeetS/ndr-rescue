---
name: live-replay
description: "Replay sample conversations through the deployed eval hooks against the real TMS sandbox and compare with gold. Use after every deploy."
argument-hint: "[base-url]"
---

Target URL: $ARGUMENTS (if empty, use `PUBLIC_URL` from the author).

1. If `tools/replay-live.ts` does not exist, build it. It must create NDRs in a fresh sandbox tenant with `POST /v1/sandbox/ndr`, drive the two hooks on the target URL, read `GET /v1/shipments/{awb}`, and compare with gold the way `tools/replay-eval.ts` does.
2. Stay under 30 TMS calls a minute for its own key, which the deployed app is also using. Start with one case per action and language.
3. Sundays: compute the expected date from today. When "tomorrow" or "day after" is a Sunday, the right result is the next valid day.
4. Report pass counts, slowest response time and every failure with its transcript. Append the summary to `docs/eval-report.md`.

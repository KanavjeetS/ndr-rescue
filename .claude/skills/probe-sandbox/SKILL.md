---
name: probe-sandbox
description: "Record how the real TMS sandbox answers and bring the client and fake TMS in line with it. Use first, and whenever a live call behaves unexpectedly."
---

1. Run `npm run probe`. Without `TMS_API_KEY` in `.env` it creates a sandbox tenant and prints a key once. Ask the author to paste it into `.env`; do not repeat it.
2. Read `docs/tms-probe.md` and answer every question at its end, with the evidence.
3. For each difference: change `tools/fake-tms.ts`, see a test fail, then fix the code. Places that guess today: `extractList`, `normaliseNdr`, `isPincodeServiceable` (`client.ts`), `shipmentShows` (`outbox.ts`), the error codes in `execute` (`agent/outcome.ts`), `handleWebhook` (`ingest.ts`).
4. Also learn: does a second re-attempt with a new key replace the first or add to it? See "Known gaps" in `docs/PLAN.md`.
5. Run `/verify`, then record the findings in `docs/PROGRESS.md` in words. The raw probe file is git-ignored.

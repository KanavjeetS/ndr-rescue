---
name: verify
description: "Run the full local proof before calling anything done or committing: types, tests, build and all three replays."
---

1. `npm run verify`
2. `npm run replay`, `npm run replay:chaos`, `npm run replay:adversarial`
3. If anything fails, find the cause. Never edit a test to make it pass unless the test itself is wrong, and say so if you do.
4. Report the real counts. Remember these run against the fake TMS, so say "against the fake TMS".

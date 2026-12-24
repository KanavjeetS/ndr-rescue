---
name: add-edge-case
description: "Turn a misread or risky customer message into a permanent test case, then fix it."
argument-hint: "[message and expected outcome]"
---

Case: $ARGUMENTS

1. Add a line to `tests/evalsets/adversarial.jsonl` in the existing format, with a `note`. No real customer data.
2. Run `npm run replay:adversarial` and confirm the new case fails. If it passes, say so and stop.
3. Fix the general pattern in `server/src/nlu` or `engine.ts`. Add two sibling cases in other languages.
4. Run `/verify`.

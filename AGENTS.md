# Agents

Who does what in this repo. `CLAUDE.md` imports this file, so Claude Code always has it. Other coding tools
that read `AGENTS.md` should also read `CLAUDE.md`: the eight rules there bind every tool.

The agents themselves are defined in `.claude/agents/`. Each starts with a fresh context, so the main session
must hand over the task, the files involved and the check that proves it done.

| Agent | Owns | May edit | Use it for |
| --- | --- | --- | --- |
| `tms-engineer` | TMS client, outbox, ingestion, fake TMS | `server/src/tms`, `writeback`, `ingest.ts`, `scheduler.ts`, `tools` | Sandbox mismatches, retries, idempotency, reconciler |
| `conversation-engineer` | Understanding, engine, templates | `server/src/nlu`, `server/src/agent`, `tests/evalsets` | Misread messages, new wording, LLM extractor |
| `web-builder` | Customer chat and ops console | `web/`, and `server/src/http` only when a screen needs a field | Every screen |
| `safety-reviewer` | The eight rules | Nothing (read-only) | Before each milestone closes |
| `qa-tester` | Tests, replay, live checks | `tests/`, `tools/replay-*` | Proving a change, hunting edge cases |
| `walkthrough-coach` | The author's understanding | `docs/walkthrough.md` | After each module, and on Sunday |

## How they work together

1. The main session reads `docs/PROGRESS.md`, picks the next open item, and says what will prove it done.
2. One builder agent makes the change. Give two builders work at once only when their "may edit" paths do not overlap.
3. `qa-tester` tries to break it. `safety-reviewer` reads the diff if it touches messages, logs, the LLM or TMS writes.
4. The main session runs `npm run verify`, commits, and updates `docs/PROGRESS.md`.
5. `walkthrough-coach` adds the module's notes the same day. The walkthrough is half the score.

Small fixes do not need an agent. Handing over costs more than a ten-line change.

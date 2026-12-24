# Skills, plugins and hooks

## Skills in this repo

Type the command in Claude Code. Claude can also start most of them itself.

| Command | Use it |
| --- | --- |
| `/probe-sandbox` | First, and when a live call surprises you |
| `/verify` | Before calling anything done |
| `/add-edge-case <message>` | When a message is misread |
| `/deploy` | When you decide to deploy (only you can start it) |
| `/live-replay <url>` | After every deploy |
| `/explain-module <file>` | To learn a file for the walkthrough |

## Plugins

Optional. The project works without any. Install inside Claude Code, reading what each adds first:

| Plugin | Why here | Install |
| --- | --- | --- |
| `typescript-lsp` | Finds type errors and usages faster | `/plugin install typescript-lsp@claude-plugins-official` |
| `playwright` | Lets Claude open and look at the screens | `/plugin install playwright@claude-plugins-official` |
| `frontend-design` | Better looking chat and console | `/plugin install frontend-design@claude-plugins-official` |
| `railway` | Deploy from Claude Code, if you choose Railway | `/plugin install railway@claude-plugins-official` |

Skip large workflow plugins (such as `superpowers` or `feature-dev`) for this project: they bring their own process,
which competes with the plan and agents here.

## Hooks

Set in `.claude/settings.json`. Claude Code asks you to trust the folder first.

| Hook | What it does |
| --- | --- |
| `session-context.mjs` | Puts the eight rules and `docs/PROGRESS.md` back in front of Claude at start, resume, clear and after compaction |
| `guard-bash.mjs` | Blocks commits when types or tests fail, committing `.env`, and force pushes |

`tests/rules.test.ts` enforces four rules in the code itself, in CI too.

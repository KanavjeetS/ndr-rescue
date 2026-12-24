# Prompts

You do not need to paste the rules each time: `CLAUDE.md` loads in every session and a hook repeats them.

## First session

```
Read CLAUDE.md, docs/PLAN.md, docs/PRD.md, docs/PROGRESS.md and docs/source/problem_statement.md.
Then run /verify and tell me the real result.

Work through docs/PLAN.md from P0, in order. For each item: tell me in two sentences what you will change and what
will prove it, build it, prove it, commit it, update docs/PROGRESS.md, then go on to the next item without waiting.

Stop and ask me only for: a key or account, spending money, publishing or deploying for the first time,
deleting something you did not create, or a choice that changes the scope in docs/PRD.md.

Use the agents in AGENTS.md where they help. Never say something works on the real sandbox or the live URL unless you
ran it there. After each module, have walkthrough-coach add its notes, because I must explain every line.
```

## Every later session

```
Continue from docs/PROGRESS.md. Same way of working as before.
```

## Closing a milestone

```
Before closing this milestone: run /verify, ask safety-reviewer to check the changes since the last milestone, and
ask qa-tester to try to break it. Fix what they find, then show me the proof listed in docs/PLAN.md.
```

## Rehearsal

```
Use walkthrough-coach. You are Ritu, the ops head. A courier went to an empty house because of our reschedule.
Ask me one question at a time and correct my answers.
```

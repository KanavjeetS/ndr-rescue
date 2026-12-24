---
name: explain-module
description: "Explain one source file to the author line by line and quiz them, for the walkthrough."
argument-hint: "[file]"
---

File: $ARGUMENTS

1. Say in two sentences what the file is for and who calls it.
2. Go through it in blocks: what each does and why it is written that way. Plain words.
3. Name what would break if it were deleted.
4. Ask the author three questions, one at a time. Wait for each answer and correct it honestly.
5. Save the good questions and answers under the file name in `docs/walkthrough.md`.

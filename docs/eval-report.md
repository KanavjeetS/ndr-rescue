# Evaluation report

What was run, against what, and what it does not show. Written by `npm run replay:live -- <url> --write` plus the notes here.

The live URL has not been tested yet: every run below used the app on a developer machine. No run used an LLM.

### 2026-12-24T14:45Z, app on a developer machine, real TMS sandbox

300 of 300 passed. Slowest hook answer: 48.6 s.

| Action | en | hinglish | hi | ta |
| --- | --- | --- | --- | --- |
| address_update | 21/21 | 22/22 | 6/6 | 6/6 |
| close_politely | 5/5 | 7/7 | 6/6 | 2/2 |
| no_promise | 1/1 | 6/6 | 4/4 | 6/6 |
| no_reply | 5/5 | 4/4 | 10/10 | 2/2 |
| opt_out | 7/7 | 3/3 | 2/2 | 3/3 |
| prepaid | 9/9 | 11/11 | 8/8 | 3/3 |
| reattempt | 31/31 | 27/27 | 21/21 | 18/18 |
| redirect | 6/6 | 4/4 | 4/4 | 4/4 |
| rto | 9/9 | 4/4 | 8/8 | 5/5 |

Before it, the same 300 against the real sandbox gave 121 of 300: after case 112 the script and the app had used up
the key's 30 calls a minute, and the app answered 502 at once. It now waits for the next minute on a tester's key,
which is also why the slowest answer is 48.6 s: that turn waited for the rate limit.

### Independent test cases, fake TMS, rules only

96 conversations written by a tester who had not read the rules, the engine or the other test sets.

| Run | Passed |
| --- | --- |
| First run, before any fix | 71 of 96 (74%) |
| After fixing the causes | 96 of 96 |

The second figure is not a forecast: the rules have now seen these cases. 74% is the honest estimate for unseen
wording at that point. A second unseen set is due before hand-in.

# Runbook

How to deploy, check and repair the service. One process, one SQLite file on a disk at `/data`.

## Deploy on Railway

Railway finds the `Dockerfile` by itself. Everything else is set on its Settings page: it no longer reads `railway.json` for new services.

Live since 24 Dec 2026 on the Free plan: https://ndr-rescue-production-8f4de423.up.railway.app

1. Make an empty service first, so that the disk and the variables are there before the code.
2. Add a volume to the service, mounted at `/data`. Nothing warns you if you forget it: the chats would be gone after a restart.
3. Set the variables below and ask for a public domain. `PUBLIC_URL` can be `https://${{RAILWAY_PUBLIC_DOMAIN}}`.
4. Settings: health check `/health`. Watch paths `/server/**`, `/web/**`, `/fixtures/**`, `/*.json`, `/*.ts`, `/Dockerfile`.
5. Connect the GitHub repo `ndr-rescue`, branch `main`. Deploy, then run the checks.

After that, a push to `main` that changes one of those paths deploys by itself; a push that only changes documents does not.
With the health check on, a version that does not answer is marked as failed instead of successful.
Do not push code while somebody is testing.

What the Free plan means: one project, 0.5 GB of memory (the app uses about 0.1), $5 of usage a month, and Railway picks the
region (US West). When the $5 is used up the site stops until the next month: look at Usage now and then. A service without outgoing
traffic is put to sleep; ours asks the TMS every minute, so it stays awake.

| Variable | Value |
| --- | --- |
| `APP_SECRET` | New random value: `node -p "require('crypto').randomBytes(32).toString('hex')"`. The server will not start without it |
| `TMS_BASE_URL` | As in `.env.example` |
| `TMS_API_KEY` | Our own sandbox key |
| `EVAL_HOOKS_ENABLED` | `true`: the organisers' tests need it |
| `PUBLIC_URL` | `https://...`, no slash at the end. Turns the TMS webhook on |
| `LLM_API_KEY` | Optional: a Groq key. Without it, or when Groq's free limit is used up, the agent runs on rules only. Railway's "Details" window before a deploy shows new values in plain text: do not open it while sharing the screen |
| `OPS_PASSWORD` | Leave out for the public demo. Set it for any real use |

Do not change `APP_SECRET` later: stored TMS keys are encrypted with it, and open logins end.
A redeploy stops the service for a few seconds, because one disk cannot be shared by two copies.

## A second address on Vercel (screens only)

`vercel.json` builds the web app (`npm run build`, output `web/dist`) and passes `/api/*` and `/health` on to the Railway address
above. The server itself cannot run there: it needs its disk, its timers and long-lived event streams.

1. vercel.com, Add New, Project, import the GitHub repo `ndr-rescue`. Change nothing: the file sets the build.
2. No variables are needed. No key ever goes to Vercel.
3. Open the new address: start a chat on `/`, find it under `/console`. `/health` must show the same as on Railway.

If the Railway address changes, change the two `destination` lines in `vercel.json`. Calls that come through Vercel reach us from
Vercel's addresses, so limits per caller count them together. The organisers' eval hooks are tested on the Railway address.

## Check after every deploy

1. `GET /health` shows `"ok":true,"eval_hooks":true`, and `"llm"` as expected.
2. Open `/` on a phone, start a chat, book a slot. Open `/console` and find it there.
3. Restart the service. The same chat link must still work.
4. `npm run replay:live -- https://<url>` (one case per action and language, about a minute).
5. `npm run replay:live -- https://<url> --all --write` (all 300, about four minutes; adds the result to `docs/eval-report.md`).

## When something is wrong

| You see | Likely cause | Do |
| --- | --- | --- |
| "Need a person" grows, reason "the TMS has not confirmed the write yet" | TMS down or call budget used up | Nothing at first. Writes are retried with the same key and leave the desk list when they land. Numbers, "TMS health" shows both |
| No new NDRs | Webhook dropped, or the poller stopped | The poller runs every minute. Search the log for `poll`. Restart if it is silent for 5 minutes |
| Eval hooks answer 404 | `EVAL_HOOKS_ENABLED` is not `true` | Set it and redeploy |
| Eval hooks answer 502 | The TMS did not answer in 75 s | Check the TMS URL and key |
| Server exits at once with an `APP_SECRET` error | Missing or default secret | Set it |
| "TMS differs" on a chat | The TMS lost our write, or holds a booking that we did not make | Open the chat, compare with the TMS screen, book again or tell the courier which run counts. The API cannot cancel a booking |
| A customer disputes a booking | | Console, open the shipment, "Proof of the outcome": what they asked, what was read back, their yes, the TMS key |
| Messages go out that should not | | Console, Brands: turn the action off. To stop everything, stop the service: no new chats, no reminders |

## Roll back

Railway, Deployments, pick the last good one, Redeploy. The database only gains tables and columns, which are added at start, so older code can read it.

## Back up

The database is one file. `railway ssh`, then copy `/data/ndr.sqlite` while the service is stopped, or run
`VACUUM INTO '/data/backup.sqlite'` while it runs.

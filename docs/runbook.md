# Runbook

How to deploy, check and repair the service. One process, one SQLite file on a disk at `/data`.

## Deploy on Railway

`railway.json` already sets the Dockerfile, the `/health` check, one instance, no sleeping and the `/data` disk.

1. New project, deploy from the GitHub repo `ndr-rescue`. Pick the Singapore region, the nearest to India.
2. Add a volume to the service, mounted at `/data`. The deploy is refused without it.
3. Set the variables below, then generate a public domain and put it in `PUBLIC_URL`.
4. Deploy, then run the checks.

| Variable | Value |
| --- | --- |
| `APP_SECRET` | New random value: `node -p "require('crypto').randomBytes(32).toString('hex')"`. The server will not start without it |
| `TMS_BASE_URL` | As in `.env.example` |
| `TMS_API_KEY` | Our own sandbox key |
| `EVAL_HOOKS_ENABLED` | `true`: the organisers' tests need it |
| `PUBLIC_URL` | `https://...`, no slash at the end. Turns the TMS webhook on |
| `LLM_API_KEY` | Optional. Without it the agent runs on rules only |
| `OPS_PASSWORD` | Leave out for the public demo. Set it for any real use |

Do not change `APP_SECRET` later: stored TMS keys are encrypted with it, and open logins end.
A redeploy stops the service for a few seconds, because one disk cannot be shared by two copies.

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

# Runbook

How to deploy, check and repair the service. One process, one SQLite file on a disk at `/data`.

## Deploy on Railway

Railway finds the `Dockerfile` by itself. Everything else is set on its Settings page: it no longer reads `railway.json` for new services.

Live since 24 Dec 2026 on the Free plan: https://ndr-rescue-production-8f4de423.up.railway.app

1. Make an empty service first, so that the disk and the variables are there before the code.
2. Add a volume to the service, mounted at `/data`. Nothing warns you if you forget it: the chats would be gone after a restart. Optional: set the variable `RAILWAY_DEPLOYMENT_DRAINING_SECONDS=15`, so that a deploy leaves the old server time to finish its answers.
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
| `OPS_PASSWORD` | Leave out for the public demo: then the console opens to every visitor after a yes. **Set it for any real use** |
| `OPS_LEAD_PASSWORD` | Optional: a second password for leads. With it, only they may change the brand settings; everybody else sees them |
| `TMS_REQUEST_TIMEOUT_MS` | Optional: the first try's time, 8000 by default. Later tries get twice and three times as long |
| `DESK_SHARE_PCT` | Optional: of every 100 failed deliveries, how many the desk gets without a word from the agent. 0 by default; 50 for the comparison of week 1 |
| `DESK_ALERT_URL` | Optional: the incoming webhook of the desk's chat tool, see "Alerts to the desk" below. A secret, like a key |

A new `TMS_API_KEY` for the same client is safe: chats, STOPs and idempotency keys stay, and the key is replaced in place. For another client start with a new database file.

Do not change `APP_SECRET` later: stored TMS keys are encrypted with it, and open logins end. A new `OPS_PASSWORD` ends them too.
A redeploy stops the service for a few seconds, because one disk cannot be shared by two copies.

## A second address on Vercel (screens only)

Live since 25 Dec 2026: https://ndr-rescue-iota.vercel.app

`vercel.json` builds the web app (`npm run build`, output `web/dist`) and passes `/api/*` and `/health` on to the Railway address
above. The server itself cannot run there: it needs its disk, its timers and long-lived event streams.

1. vercel.com, Add New, Project, import the GitHub repo `ndr-rescue`. Change nothing: the file sets the build.
2. No variables are needed. No key ever goes to Vercel.
3. Open the new address: start a chat on `/`, find it under `/console`. `/health` must show the same as on Railway.

If the Railway address changes, change the two `destination` lines in `vercel.json`. Calls that come through Vercel reach us from
Vercel's addresses, so limits per caller count them together. The organisers' eval hooks are tested on the Railway address,
and should be called there: Vercel gives up on a request it passes on after 120 s, while a busy key can keep ours waiting for up to
180 s. Railway ends a request only after 5 minutes without data (both figures from the providers' documentation, not measured by us).

## Alerts to the desk

One line goes to the desk's chat tool when a chat needs a person: the reason, the brand, the courier's reason code, the language and
a link to the chat. No customer data. Chats from the eval hooks and customers who simply do not answer send nothing.

1. Make an incoming webhook in the tool the desk uses. Slack: api.slack.com/apps, Create New App, Incoming Webhooks, Add New
   Webhook to Workspace, pick the channel. Google Chat: the space's menu, Apps and integrations, Webhooks. Discord: the channel's
   settings, Integrations, Webhooks, New Webhook, and add `/slack` to the end of the address it gives.
2. On Railway add the variable `DESK_ALERT_URL` with that address and deploy. Check that `PUBLIC_URL` is there too: the link in the
   alert is built from it.
3. `GET /health` must now show `"desk_alerts":"on"`.
4. Start a chat on `/` and write "please connect me to customer care". The line must appear in the channel within seconds.
   Numbers, "System health", shows how many were sent, not delivered and held back.

Whoever has the address can post into the channel. If it leaks, delete the webhook in the chat tool and make a new one.
`npm run demo` never uses the address in a local `.env`; to try alerts locally set `DEMO_ALERT_URL`.

## Check after every deploy

1. `GET /health` shows `"ok":true,"eval_hooks":true`, the commit as `version`, and `"llm"` as expected.
2. Open `/` on a phone, start a chat, book a slot. Open `/console` and find it there.
3. Restart the service. The same chat link must still work.
4. `npm run replay:live -- https://<url>` (one case per action and language, about a minute).
5. `npm run replay:live -- https://<url> --all --write` (all 300, about four minutes; adds the result to `docs/eval-report.md`).
6. While the sandbox saves nothing: the same with `--stand-in`, on the app's own copy of the TMS (300 take about 80 minutes, because one caller gets four new chats a minute).
   It shows the deployed app, not the real TMS. The job "live replay" on GitHub (`.github/workflows/live-replay.yml`) asks the sandbox every 20 minutes and plays the 300 as soon as it saves again,
   once per version, until the deadline. Its page shows the result.

## When something is wrong

| You see | Likely cause | Do |
| --- | --- | --- |
| "Need you" grows, reason "the TMS has not confirmed the write yet" | TMS down or call budget used up | Nothing at first. Writes are retried with the same key and leave the desk list when they land. Numbers, "System health" shows both |
| No new NDRs | Webhook dropped, or the poller stopped | The poller runs every minute. Search the log for `poll`. Restart if it is silent for 5 minutes |
| The start page says that the TMS sandbox gives no new test parcel | It answers reads, but 500 to everything it has to save: new tenants, new parcels, also a booking. Seen on 26 Dec | Nothing on our side. New chats, calls and the Demo menu run on our stand-in and say so; the sandbox is asked again once a minute and used as soon as it gives a parcel. Tell the organisers |
| Eval hooks answer 404 | `EVAL_HOOKS_ENABLED` is not `true` | Set it and redeploy |
| Bookings end as "noted", never as "booked" | The TMS needs more than 8 s for every call | Raise `TMS_REQUEST_TIMEOUT_MS` |
| Eval hooks answer 502 | The TMS was silent for 20 s, or the key's 30 calls a minute were used up for 180 s | Check the TMS URL and key. If many chats share one key, start fewer at once |
| Server exits at once with an `APP_SECRET` error | Missing or default secret | Set it |
| "Somebody else has booked a re-attempt" when you book | A run is in the TMS that did not come from this chat: a colleague by phone, or another system | Call the courier and ask which run counts. If yours is the right one, book again (the form warns that there will be two) and have the other one cancelled |
| "TMS differs" on a chat | The TMS lost our write, or holds more courier runs than we booked | Open the chat, compare with the TMS screen, book again or tell the courier which run counts. The API cannot cancel a booking |
| "The TMS already holds another plan" | Somebody booked this NDR in the TMS itself before our customer said yes. We look first and write nothing | Compare the two plans, call the customer if they differ, close the chat |
| A customer disputes a booking | | Console, open the shipment, "Proof of the outcome": what they asked, what was read back, their yes, the TMS key |
| No alert in the desk's channel | `DESK_ALERT_URL` missing, the webhook deleted, or more than 20 hand-overs in a minute | `/health` shows whether alerts are on. Numbers shows "not delivered" and "held back". The log line `desk alert not delivered` carries the status the chat tool gave |
| Messages go out that should not | | Console, Brands: turn the action off. To stop everything, stop the service: no new chats, no reminders |

## Roll back

Railway, Deployments, pick the last good one, Redeploy. The database only gains tables and columns, which are added at start, so older code can read it.

A version that does not even build never gets this far. To keep out one that fails its tests, turn on "Wait for CI" on the service's Settings page
(Source): then Railway deploys only what GitHub Actions has passed.

## Back up

The service makes a copy by itself: at a start and then hourly it looks whether the last one is a day old. The newest three are in `/data/backups`.
Numbers, "System health", shows when the last one was made. They are on the same disk, so they help against a damaged file or a wrong
deletion, not when the disk is lost. For that, take one away: step 4 below with a file from that folder. To make one by hand:

Never copy `/data/ndr.sqlite` by itself. SQLite keeps the newest data in a second file, `ndr.sqlite-wal`: in our test the copy without
it did not hold one table. `VACUUM INTO` writes one complete file while the service runs. The image has no `sqlite3` program, so Node does it.

1. `railway ssh` opens a shell in the running service (Railway's CLI, linked to the project with `railway link`).
2. Paste this line. A warning that SQLite is experimental is normal:

   ```
   rm -f /data/backup.sqlite; node -e 'new (require("node:sqlite").DatabaseSync)("/data/ndr.sqlite", { readOnly: true }).prepare("VACUUM INTO ?").run("/data/backup.sqlite")'
   ```

3. Check it. It must say `ok` and a number of chats that you believe:

   ```
   node -e 'const d = new (require("node:sqlite").DatabaseSync)("/data/backup.sqlite", { readOnly: true }); console.log(d.prepare("PRAGMA integrity_check").get(), d.prepare("SELECT COUNT(*) AS chats, MAX(opened_at) AS newest FROM conversations").get())'
   ```

4. Copy it off, from your own machine. Your SSH key must be registered with Railway:

   ```
   scp ndr-rescue-production-8f4de423.up.railway.app@ssh.railway.com:/data/backup.sqlite .
   ```

5. Back in the shell: `rm /data/backup.sqlite`. The copy holds names, phones and addresses. Keep it like customer data, never in the repo.

## Restore

Only when the database is lost or damaged. Everything after the backup is gone: chats, bookings in our list, and STOPs. The poller then
finds the open NDRs of that time again and writes to those customers a second time. A booking they already have in the TMS is not made
twice, because the agent looks there first.

1. Copy the file in under a new name. Never write over the file that the service has open:

   ```
   scp backup.sqlite ndr-rescue-production-8f4de423.up.railway.app@ssh.railway.com:/data/restore.sqlite
   ```

2. If the old file can still be read, carry the STOPs over, in the shell of `railway ssh`. It prints how many were added:

   ```
   node -e 'const d = new (require("node:sqlite").DatabaseSync)("/data/restore.sqlite"); d.prepare("ATTACH ? AS old").run("/data/ndr.sqlite"); console.log(d.prepare("INSERT OR IGNORE INTO optouts SELECT * FROM old.optouts").run().changes)'
   ```

   If it cannot be read, take the STOPs since the backup from the TMS team before you go on.
3. Set the variable `DB_PATH` to `/data/restore.sqlite` and deploy. `APP_SECRET` must be the one from the time of the backup.
4. `GET /health` shows `"ok":true`. Open the console: the chats are there. The old file stays on the disk until you delete it.

**What was tried.** On 25 December the three `node` lines ran in our own image (Node 22.24, its `sh`) on a database that the app had made
against the fake TMS: 20 chats backed up, copied off with `docker cp`, copied back, and the service started on the restored file. One
chat opened after the backup was gone, and the poller opened its NDR again. The STOP line carried one STOP over. **Not tried on Railway:** `railway ssh` and `scp` are from Railway's documentation.

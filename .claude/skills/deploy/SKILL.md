---
name: deploy
description: "Deploy the app and prove the live URL is ready for the organisers' tests. Run only when the author asks."
disable-model-invocation: true
---

1. `/verify` must be green and the work committed and pushed.
2. The host must be always on, with a persistent volume at `/data`, in the region the plan allows (US West on Railway's Free plan; nearer to India is better). Free tiers that sleep will fail the tests.
3. Set every variable in `.env.example` on the host. `APP_SECRET` must be a new long random value, `EVAL_HOOKS_ENABLED=true`, `PUBLIC_URL` the real URL. The author enters secrets; do not ask for them in chat.
4. After deploy check: `/health` shows `eval_hooks: true`; an unknown key on the start hook gives a clean error; restart the service and confirm earlier conversations are still there.
5. Run `/live-replay`. Record the URL, commit and result in `docs/PROGRESS.md`.

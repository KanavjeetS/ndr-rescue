// npm run demo: the whole product on this machine, wired to the fake TMS. No key and no .env needed, nothing is saved.
import { startFakeTms } from './fake-tms.ts';

const fake = await startFakeTms({ chaos: { errorRate: 0.05, lostResponseRate: 0.05, latencyMs: 60 } });
// Set before the server starts, so these win over a local .env.
Object.assign(process.env, {
  TMS_BASE_URL: fake.url,
  TMS_API_KEY: fake.createTenant('demo', Number(process.env.FAKE_SEED ?? 120)),
  PORT: process.env.DEMO_PORT ?? '8090',
  DB_PATH: ':memory:',
  EVAL_HOOKS_ENABLED: 'true',
  OPS_PASSWORD: '',
  LLM_API_KEY: '',
  PUBLIC_URL: '',
  // The demo must never write into a real desk's channel, whatever a local .env says.
  DESK_ALERT_URL: process.env.DEMO_ALERT_URL ?? '',
});
await import('../server/src/index.ts');
console.log(`Open http://localhost:${process.env.PORT}`);

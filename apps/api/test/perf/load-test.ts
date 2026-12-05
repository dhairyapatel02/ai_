/**
 * P14 load test (PERF_REPORT.md): the read endpoints of the dashboard at 50 RPS against the heavy
 * seed, with server time taken from the API's own request logs (pino-http `responseTime`).
 *
 *   npm run build --workspace=apps/api
 *   npx tsx apps/api/prisma/scripts/seed-heavy.ts          # once
 *   npx tsx apps/api/test/perf/load-test.ts [--rate 50] [--duration 30] [--out /path/report.json]
 *
 * Starts a local JWKS (test key) and `node dist/main` on :4100 with the user rate limit lifted, then
 * runs autocannon (pinned, root devDependency) per endpoint and for a mixed scenario.
 */
import { spawn } from 'node:child_process';
import { createWriteStream, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import autocannon from 'autocannon';

import { HEAVY_EMAIL } from '../../prisma/scripts/seed-heavy';
import { loadEnvFiles } from '../../src/config/load-env';
import { createPrismaClient } from '../../src/prisma/create-client';
import { signTestToken, startJwksServer } from '../utils/auth';

loadEnvFiles();

const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? (process.argv[i + 1] ?? fallback) : fallback;
};
const RATE = Number(arg('rate', '50'));
const DURATION = Number(arg('duration', '30'));
const OUT = arg('out', join(process.cwd(), 'load-report.json'));
const PORT = 4100;
const LOG = join(process.env.TMPDIR ?? '/tmp', `devimpact-load-${Date.now()}.log`);

const day = (msAgo: number) => new Date(Date.now() - msAgo).toISOString().slice(0, 10);
const ENDPOINTS: Record<string, string> = {
  overview: '/api/metrics/overview',
  timeseries: `/api/metrics/timeseries?metric=prs_merged&from=${day(89 * 86_400_000)}&to=${day(0)}&interval=week`,
  feed: '/api/activity/feed?limit=40',
  documents: '/api/documents',
  providers: '/api/metrics/providers',
  issues: '/api/activity/issues',
};

function pct(sorted: number[], q: number) {
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)] : 0;
}

async function waitHealthy(url: string) {
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('API did not become healthy');
}

function serverTimes(since: number, path: string): number[] {
  const out: number[] = [];
  for (const line of readFileSync(LOG, 'utf8').split('\n')) {
    if (!line.includes('responseTime')) continue;
    try {
      const e = JSON.parse(line) as {
        time?: number;
        responseTime?: number;
        req?: { url?: string };
      };
      if ((e.time ?? 0) >= since && e.req?.url?.split('?')[0] === path.split('?')[0]) {
        out.push(e.responseTime ?? 0);
      }
    } catch {
      /* not JSON */
    }
  }
  return out.sort((a, b) => a - b);
}

async function main() {
  const prisma = createPrismaClient();
  const heavy = await prisma.user.findUniqueOrThrow({ where: { email: HEAVY_EMAIL } });
  await prisma.$disconnect();
  const jwks = await startJwksServer();
  const token = signTestToken(heavy.id, { expiresIn: 3600 });

  const log = createWriteStream(LOG);
  const api = spawn('node', ['dist/main'], {
    cwd: join(__dirname, '../..'),
    env: {
      ...process.env,
      API_PORT: String(PORT),
      AUTH_JWKS_URL: jwks.url,
      RATE_LIMIT_DEFAULT_PER_MINUTE: '1000000',
      RUN_WORKER_IN_API: 'false',
      LOG_LEVEL: 'info',
      LOG_FORMAT: 'json',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  api.stdout.pipe(log);
  api.stderr.pipe(log);
  const report: Record<string, unknown> = {
    rate: RATE,
    duration: DURATION,
    at: new Date().toISOString(),
  };
  try {
    await waitHealthy(`http://127.0.0.1:${PORT}/api/health`);
    const headers = { authorization: `Bearer ${token}` };
    const results: Record<string, unknown> = {};
    for (const [name, path] of Object.entries(ENDPOINTS)) {
      // Warm-up (fills the score cache like a returning user, JIT warm).
      await autocannon({
        url: `http://127.0.0.1:${PORT}${path}`,
        headers,
        amount: 50,
        connections: 5,
      });
      const since = Date.now();
      const r = await autocannon({
        url: `http://127.0.0.1:${PORT}${path}`,
        headers,
        connections: 10,
        overallRate: RATE,
        duration: DURATION,
      });
      await new Promise((res) => setTimeout(res, 300));
      const st = serverTimes(since, path);
      results[name] = {
        path,
        requests: r.requests.total,
        non2xx: r.non2xx,
        errors: r.errors,
        latencyMs: {
          p50: r.latency.p50,
          p97_5: r.latency.p97_5,
          p99: r.latency.p99,
          max: r.latency.max,
        },
        serverMs: { n: st.length, p50: pct(st, 0.5), p95: pct(st, 0.95), p99: pct(st, 0.99) },
      };
      process.stdout.write(`${name.padEnd(11)} ${JSON.stringify(results[name])}\n`);
    }
    report.endpoints = results;

    // Mixed: every endpoint in one run at the same total rate.
    const since = Date.now();
    const mixed = await autocannon({
      url: `http://127.0.0.1:${PORT}`,
      headers,
      connections: 12,
      overallRate: RATE,
      duration: DURATION,
      requests: Object.values(ENDPOINTS).map((path) => ({ method: 'GET' as const, path })),
    });
    await new Promise((res) => setTimeout(res, 300));
    const all = Object.values(ENDPOINTS)
      .flatMap((p) => serverTimes(since, p))
      .sort((a, b) => a - b);
    report.mixed = {
      requests: mixed.requests.total,
      non2xx: mixed.non2xx,
      latencyMs: { p50: mixed.latency.p50, p97_5: mixed.latency.p97_5, p99: mixed.latency.p99 },
      serverMs: { n: all.length, p50: pct(all, 0.5), p95: pct(all, 0.95), p99: pct(all, 0.99) },
    };
    process.stdout.write(`mixed       ${JSON.stringify(report.mixed)}\n`);

    // Capacity: unthrottled for 10 s on the heaviest endpoint.
    const cap = await autocannon({
      url: `http://127.0.0.1:${PORT}${ENDPOINTS.overview}`,
      headers,
      connections: 20,
      duration: 10,
    });
    report.capacityOverview = {
      rps: cap.requests.average,
      p99: cap.latency.p99,
      non2xx: cap.non2xx,
    };
    process.stdout.write(`capacity    ${JSON.stringify(report.capacityOverview)}\n`);
    writeFileSync(OUT, JSON.stringify(report, null, 2));
  } finally {
    api.kill('SIGTERM');
    await jwks.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});

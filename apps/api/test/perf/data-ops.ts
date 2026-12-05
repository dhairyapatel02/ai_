/**
 * P14: cost of the heavy data operations on the heavy seed (PERF_REPORT.md § Data operations):
 * `GET /me/export` (size, time, event-loop responsiveness of the API meanwhile), the unsubscribe
 * endpoint (valid / invalid token), and `DELETE /me` (time, rows left behind = 0).
 *
 *   npm run build --workspace=apps/api && npx tsx apps/api/test/perf/data-ops.ts
 *
 * DELETE /me removes the heavy user: re-run `npx tsx apps/api/prisma/scripts/seed-heavy.ts` after.
 */
import { join } from 'node:path';

import { HEAVY_EMAIL } from '../../prisma/scripts/seed-heavy';
import { loadEnvFiles } from '../../src/config/load-env';
import { createUnsubscribeToken } from '../../src/email/unsubscribe-token';
import { createPrismaClient } from '../../src/prisma/create-client';
import { signTestToken } from '../utils/auth';
import { startApi } from './harness';

loadEnvFiles();
const PORT = 4101;
const base = `http://127.0.0.1:${PORT}/api`;

async function timed<T>(fn: () => Promise<T>): Promise<[T, number]> {
  const start = performance.now();
  const value = await fn();
  return [value, Math.round(performance.now() - start)];
}

async function main() {
  const prisma = createPrismaClient();
  const heavy = await prisma.user.findUniqueOrThrow({ where: { email: HEAVY_EMAIL } });
  const counts = async () => ({
    commits: await prisma.commit.count({ where: { userId: heavy.id } }),
    pullRequests: await prisma.pullRequest.count({ where: { userId: heavy.id } }),
    reviews: await prisma.pullRequestReview.count({ where: { userId: heavy.id } }),
    snapshots: await prisma.metricSnapshot.count({ where: { userId: heavy.id } }),
  });
  const before = await counts();
  const { stop } = await startApi(
    PORT,
    join(process.env.TMPDIR ?? '/tmp', 'devimpact-data-ops.log'),
    {
      RATE_LIMIT_DATA_EXPORT_PER_DAY: '1000',
    },
  );
  const auth = { authorization: `Bearer ${signTestToken(heavy.id, { expiresIn: 3600 })}` };
  const out: Record<string, unknown> = { before };
  try {
    // Export, while probing a cheap endpoint every 20 ms to see whether the event loop stalls.
    const probes: number[] = [];
    let exporting = true;
    const probe = (async () => {
      while (exporting) {
        const [, ms] = await timed(() => fetch(`${base}/health/live`).then((r) => r.text()));
        probes.push(ms);
        await new Promise((r) => setTimeout(r, 20));
      }
    })();
    const [body, exportMs] = await timed(async () => {
      const res = await fetch(`${base}/me/export`, { headers: auth });
      if (!res.ok) throw new Error(`export ${res.status}`);
      return res.arrayBuffer();
    });
    exporting = false;
    await probe;
    probes.sort((a, b) => a - b);
    out.export = {
      ms: exportMs,
      bytes: body.byteLength,
      liveProbe: {
        n: probes.length,
        p50: probes[Math.floor(probes.length / 2)],
        max: probes.at(-1),
      },
    };

    // Unsubscribe: verify + one indexed update (valid), verify only (invalid).
    const secret = process.env.UNSUBSCRIBE_TOKEN_SECRET ?? '';
    const valid = createUnsubscribeToken(secret, { userId: heavy.id, list: 'digest' }, 30);
    const post = (token: string) =>
      timed(() =>
        fetch(`${base}/notifications/unsubscribe`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ token }),
        }).then((r) => r.status),
      );
    const validMs: number[] = [];
    const invalidMs: number[] = [];
    for (let i = 0; i < 20; i++) {
      validMs.push((await post(valid))[1]);
      invalidMs.push((await post(`${valid.slice(0, -4)}AAAA`))[1]);
    }
    const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
    out.unsubscribe = { validMedianMs: med(validMs), invalidMedianMs: med(invalidMs), samples: 20 };

    // Account deletion.
    const [status, deleteMs] = await timed(() =>
      fetch(`${base}/me`, {
        method: 'DELETE',
        headers: { ...auth, 'content-type': 'application/json' },
        body: JSON.stringify({ confirmEmail: HEAVY_EMAIL }),
      }).then(async (r) => `${r.status} ${(await r.text()).slice(0, 120)}`),
    );
    out.delete = { status, ms: deleteMs, after: await counts() };
  } finally {
    await stop();
    await prisma.$disconnect();
  }
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});

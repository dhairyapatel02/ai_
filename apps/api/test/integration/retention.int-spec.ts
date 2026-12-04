import { ConfigService } from '@nestjs/config';

import { RetentionService } from '../../src/maintenance/retention.service';
import { createTestApp, type TestApp } from '../utils/app';
import { resetDatabase, resetRedisState } from '../utils/db';
import { buildFactories, type Factories } from '../utils/factories';

import type { SyncStatus } from '@prisma/client';

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY);

/** Retention job (OPS-18, DATA_MODEL_V2 §6). Built in a test app: the worker module isn't loaded in tests. */
describe('Retention (integration, OPS-18)', () => {
  let t: TestApp;
  let f: Factories;
  let retention: RetentionService;

  beforeAll(async () => {
    t = await createTestApp();
    f = buildFactories(t.prisma);
    retention = new RetentionService(t.prisma, t.app.get(ConfigService));
  });

  beforeEach(async () => {
    await resetDatabase(t.prisma);
    await resetRedisState();
  });

  afterAll(async () => {
    await t.close();
  });

  const run = (
    userId: string,
    integrationId: string,
    finishedDaysAgo: number | null,
    status: SyncStatus = 'SUCCEEDED',
  ) =>
    t.prisma.syncRun.create({
      data: {
        userId,
        integrationId,
        trigger: 'SCHEDULED',
        kind: 'INCREMENTAL',
        status,
        queuedAt: ago(finishedDaysAgo ?? 0),
        finishedAt: finishedDaysAgo === null ? null : ago(finishedDaysAgo),
      },
    });

  it('sync runs: 90 days and 200 per integration; keeps active runs and the latest success', async () => {
    const user = await f.user();
    const a = await f.integration(user.id, { externalAccountId: 'A' });
    const lastSuccess = await run(user.id, a.id, 120, 'SUCCEEDED');
    await run(user.id, a.id, 100, 'FAILED');
    await run(user.id, a.id, 95, 'SUCCEEDED');
    const old = await run(user.id, a.id, 91, 'FAILED');
    const active = await run(user.id, a.id, null, 'QUEUED');
    await t.prisma.syncRun.update({ where: { id: active.id }, data: { queuedAt: ago(200) } });
    const recent = await run(user.id, a.id, 5, 'FAILED');

    const b = await f.integration(user.id, { externalAccountId: 'B', provider: 'GITLAB' });
    await t.prisma.syncRun.createMany({
      data: Array.from({ length: 205 }, (_, i) => ({
        userId: user.id,
        integrationId: b.id,
        trigger: 'WEBHOOK' as const,
        kind: 'TARGETED' as const,
        status: 'SUCCEEDED' as const,
        queuedAt: new Date(Date.now() - (i + 1) * 60_000),
        finishedAt: new Date(Date.now() - (i + 1) * 60_000),
      })),
    });

    const result = await retention.run();
    const left = await t.prisma.syncRun.findMany({ where: { integrationId: a.id } });
    const ids = left.map((r) => r.id).sort();
    // Older than 90 days goes, except the active run; the latest success (95 d) is kept.
    expect(ids).not.toContain(old.id);
    expect(ids).not.toContain(lastSuccess.id);
    expect(ids).toEqual(expect.arrayContaining([active.id, recent.id]));
    expect(left.find((r) => r.status === 'SUCCEEDED')?.finishedAt?.getTime()).toBeLessThan(
      ago(94).getTime(),
    );
    expect(await t.prisma.syncRun.count({ where: { integrationId: b.id } })).toBe(200);
    expect(result.syncRuns).toBe(3 + 5);
    // Idempotent.
    expect((await retention.run()).syncRuns).toBe(0);
  });

  it('webhook deliveries 14 d, sessions/verifications expiry + 7 d, AI usage 13 months, digests 12 months', async () => {
    const user = await f.user();
    await t.prisma.webhookDelivery.createMany({
      data: [
        { id: 'old', provider: 'GITHUB', event: 'push', receivedAt: ago(15) },
        { id: 'new', provider: 'GITHUB', event: 'push', receivedAt: ago(13) },
      ],
    });
    await t.prisma.session.createMany({
      data: [
        { userId: user.id, token: 's-old', expiresAt: ago(8) },
        { userId: user.id, token: 's-grace', expiresAt: ago(6) },
      ],
    });
    await t.prisma.verification.createMany({
      data: [
        { identifier: 'v-old', value: 'x', expiresAt: ago(8) },
        { identifier: 'v-live', value: 'x', expiresAt: ago(-1) },
      ],
    });
    const usage = (createdAt: Date) => ({
      userId: user.id,
      feature: 'RESUME' as const,
      promptId: 'resume',
      promptVersion: 1,
      model: 'm',
      inputTokens: 1,
      outputTokens: 1,
      costMicroUsd: 1n,
      latencyMs: 1,
      status: 'SUCCEEDED' as const,
      countsTowardQuota: true,
      createdAt,
    });
    await t.prisma.aiUsage.createMany({ data: [usage(ago(400)), usage(ago(380))] });
    await t.prisma.digestDelivery.createMany({
      data: [
        { userId: user.id, weekStart: new Date('2025-01-06'), status: 'SENT', sentAt: ago(370) },
        { userId: user.id, weekStart: new Date('2026-01-05'), status: 'SENT', sentAt: ago(300) },
      ],
    });

    const result = await retention.run();
    expect(result).toMatchObject({
      webhookDeliveries: 1,
      sessions: 1,
      verifications: 1,
      aiUsage: 1,
      digestDeliveries: 1,
    });
    expect((await t.prisma.webhookDelivery.findMany()).map((d) => d.id)).toEqual(['new']);
    expect((await t.prisma.session.findMany()).map((s) => s.token)).toEqual(['s-grace']);
  });

  it('document versions: last 50 per document plus the current one; old score versions after 13 months', async () => {
    const user = await f.user();
    const doc = await f.document(user.id);
    await t.prisma.documentVersion.createMany({
      data: Array.from({ length: 59 }, (_, i) => ({
        documentId: doc.id,
        version: i + 2,
        source: 'USER_EDIT' as const,
        content: {},
      })),
    });
    // The user restored version 3 as current: it must survive although it is not in the last 50.
    await t.prisma.generatedDocument.update({ where: { id: doc.id }, data: { currentVersion: 3 } });
    const score = (scoreVersion: string, computedAt: Date, periodStart: string) => ({
      userId: user.id,
      periodType: 'MONTH' as const,
      periodStart: new Date(periodStart),
      periodEnd: new Date(periodStart),
      scoreVersion,
      metricsVersion: 'm1',
      status: 'OK' as const,
      timezone: 'UTC',
      inputs: {},
      explanation: '',
      computedAt,
    });
    await t.prisma.impactScore.createMany({
      data: [score('legacy-0', ago(400), '2025-01-01'), score('legacy-0', ago(100), '2025-02-01')],
    });

    const result = await retention.run();
    const versions = (
      await t.prisma.documentVersion.findMany({ where: { documentId: doc.id } })
    ).map((v) => v.version);
    expect(versions).toHaveLength(51);
    expect(versions).toContain(3);
    expect(Math.min(...versions.filter((v) => v !== 3))).toBe(11);
    expect(result.documentVersions).toBe(9);
    expect(result.oldScores).toBe(1);
  });
});

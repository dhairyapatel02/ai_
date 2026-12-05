import { getQueueToken } from '@nestjs/bullmq';
import request from 'supertest';

import { TRACE_DATA_KEY } from '../../src/observability/queue-trace';
import { ShutdownState } from '../../src/observability/shutdown';
import { SYNC_QUEUE } from '../../src/sync/sync.constants';
import { createTestApp, type TestApp } from '../utils/app';
import { bearer } from '../utils/auth';
import { resetDatabase, resetRedisState } from '../utils/db';
import { buildFactories, type Factories } from '../utils/factories';

import type { Queue } from 'bullmq';

/** P14 operations: trace ids end to end, queue dashboard access, readiness while draining. */
describe('Operations (integration, P14)', () => {
  let t: TestApp;
  let f: Factories;
  const ADMIN = 'cmadminuser0000000000000';
  const METRICS_TOKEN = 'metrics-token-0123456789abcdef';
  const server = () => t.app.getHttpServer();

  beforeAll(async () => {
    process.env.ADMIN_USER_IDS = ADMIN;
    process.env.METRICS_TOKEN = METRICS_TOKEN;
    t = await createTestApp(undefined, { setup: { ADMIN_USER_IDS: [ADMIN] } });
    f = buildFactories(t.prisma);
  });

  beforeEach(async () => {
    await resetDatabase(t.prisma);
    await resetRedisState();
  });

  afterAll(async () => {
    delete process.env.ADMIN_USER_IDS;
    delete process.env.METRICS_TOKEN;
    await t.close();
  });

  describe('trace ids (OPS-13)', () => {
    it('continues a valid traceparent, replaces invalid ones, and echoes X-Trace-Id', async () => {
      const traceId = '4bf92f3577b34da6a3ce929d0e0e4736';
      const res = await request(server())
        .get('/api/health/live')
        .set('traceparent', `00-${traceId}-00f067aa0ba902b7-01`)
        .expect(200);
      expect(res.headers['x-trace-id']).toBe(traceId);
      for (const bad of ['garbage', `00-${'0'.repeat(32)}-00f067aa0ba902b7-01`, '']) {
        const other = await request(server()).get('/api/health/live').set('traceparent', bad);
        expect(other.headers['x-trace-id']).toMatch(/^[0-9a-f]{32}$/);
        expect(other.headers['x-trace-id']).not.toBe(traceId);
      }
    });

    it('jobs enqueued by a request carry its trace id to the worker', async () => {
      const user = await f.user();
      const integration = await f.integration(user.id, { externalAccountId: 'U_trace' });
      const traceId = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
      const res = await request(server())
        .post('/api/sync')
        .set('authorization', bearer(user.id))
        .set('traceparent', `00-${traceId}-bbbbbbbbbbbbbbbb-00`)
        .send({ integrationId: integration.id })
        .expect(202);
      const queue = t.app.get<Queue>(getQueueToken(SYNC_QUEUE));
      const jobs = await queue.getJobs(['waiting', 'delayed', 'prioritized']);
      const job = jobs.find(
        (j) => (j.data as { syncRunId?: string }).syncRunId === res.body.data.syncRun.id,
      );
      expect((job?.data as Record<string, unknown>)[TRACE_DATA_KEY]).toBe(traceId);
    });
  });

  describe('queue dashboard (ADMIN_USER_IDS)', () => {
    it('non-admins get 404 for a ticket; the board refuses requests without a session', async () => {
      const user = await f.user();
      await request(server())
        .post('/api/admin/session')
        .set('authorization', bearer(user.id))
        .expect(404);
      await request(server()).post('/api/admin/session').expect(401);
      await request(server()).get('/api/admin/queues/').expect(401);
      await request(server()).get('/api/admin/queues/api/queues').expect(401);
      await request(server()).get('/api/admin/queues/enter?ticket=nope').expect(401);
    });

    it('admin: single-use ticket → HttpOnly cookie → board; cross-origin writes refused', async () => {
      await f.user({ id: ADMIN });
      const { body } = await request(server())
        .post('/api/admin/session')
        .set('authorization', bearer(ADMIN))
        .expect(200);
      expect(body.data.url).toMatch(/^\/api\/admin\/queues\/enter\?ticket=[A-Za-z0-9_-]{43}$/);
      const enter = await request(server()).get(body.data.url).expect(303);
      const cookie = enter.headers['set-cookie']?.[0] ?? '';
      expect(cookie).toMatch(/^di_admin=[A-Za-z0-9_-]{43};/);
      expect(cookie).toMatch(/HttpOnly/);
      expect(cookie).toMatch(/SameSite=Lax/);
      expect(cookie).toMatch(/Path=\/api\/admin\/queues/);
      // The ticket is single use.
      await request(server()).get(body.data.url).expect(401);

      const session = cookie.split(';')[0];
      const queues = await request(server())
        .get('/api/admin/queues/api/queues')
        .set('cookie', session)
        .expect(200);
      expect(JSON.stringify(queues.body)).toContain('sync');
      await request(server())
        .put('/api/admin/queues/api/queues/sync/pause')
        .set('cookie', session)
        .set('origin', 'https://evil.example')
        .expect(403);
    });
  });

  it('Prometheus endpoint: Bearer METRICS_TOKEN only; aggregates without identifiers', async () => {
    const user = await f.user();
    const integration = await f.integration(user.id, { externalAccountId: 'U_metrics' });
    await t.prisma.syncRun.create({
      data: {
        userId: user.id,
        integrationId: integration.id,
        trigger: 'SCHEDULED',
        kind: 'INCREMENTAL',
        status: 'SUCCEEDED',
        finishedAt: new Date(),
      },
    });
    await request(server()).get('/api/ops/metrics').expect(401);
    await request(server())
      .get('/api/ops/metrics')
      .set('authorization', 'Bearer wrong-token-0123456789abcdef')
      .expect(401);
    const res = await request(server())
      .get('/api/ops/metrics')
      .set('authorization', `Bearer ${METRICS_TOKEN}`)
      .expect(200);
    expect(res.headers['content-type']).toMatch(/^text\/plain/);
    expect(res.text).toContain('devimpact_queue_jobs{queue="sync",state="waiting"}');
    expect(res.text).toContain('devimpact_sync_runs_24h{status="SUCCEEDED"} 1');
    expect(res.text).toContain('devimpact_integrations{status="ACTIVE"} 1');
    expect(res.text).not.toContain(user.id);
  });

  it('readiness answers 503 once a graceful shutdown starts; liveness stays 200', async () => {
    await request(server()).get('/api/health').expect(200);
    t.app.get(ShutdownState).beginDrain();
    const res = await request(server()).get('/api/health').expect(503);
    expect(res.body.error.details).toEqual({ status: 'draining' });
    await request(server()).get('/api/health/live').expect(200);
  });
});

import { createHmac } from 'node:crypto';
import { Writable } from 'node:stream';

import { getQueueToken } from '@nestjs/bullmq';
import request from 'supertest';

import { createUnsubscribeToken } from '../../src/email/unsubscribe-token';
import { IntegrationTokensService } from '../../src/sync/integration-tokens.service';
import { SyncEngine } from '../../src/sync/sync-engine.service';
import { SyncTargetedService } from '../../src/sync/sync-targeted.service';
import { SYNC_QUEUE, targetedJobId } from '../../src/sync/sync.constants';
import { seedOctoberActivity } from '../utils/ai-fixtures';
import { createTestApp, type TestApp } from '../utils/app';
import { bearer } from '../utils/auth';
import { resetDatabase, resetRedisState } from '../utils/db';
import { buildFactories, type Factories } from '../utils/factories';
import { autoReply, startFakeAnthropic, type FakeAnthropic } from '../utils/fake-anthropic';
import {
  gitlabDataset,
  installFakeProviders,
  type FakeProviderKind,
  type FakeProvidersState,
} from '../utils/fake-providers';
import { TEST_SECRETS } from '../utils/test-env';

import type { TargetedJobData } from '../../src/webhooks/webhooks.service';
import type { Queue } from 'bullmq';

/**
 * P14 hardening checks that cut across modules (SECURITY_REPORT §3):
 * - no secret, token, OAuth code or signature header ever reaches the logs;
 * - invalid webhook signatures are capped per IP; bursts of valid deliveries collapse to at most
 *   two syncs per integration (SEC-19);
 * - concurrent refreshes of a rotating refresh token make exactly one grant per provider;
 * - the monthly generation quota cannot be bypassed with parallel requests (SEC-23).
 */
/** Every secret the test environment configures (test/utils/test-env.ts). */
const ENV_SECRET_NAMES = [
  'GITHUB_APP_CLIENT_SECRET',
  'GITHUB_WEBHOOK_SECRET',
  'GITLAB_CLIENT_SECRET',
  'GITLAB_WEBHOOK_SECRET',
  'JIRA_CLIENT_SECRET',
  'JIRA_WEBHOOK_SECRET',
  'LINEAR_CLIENT_SECRET',
  'LINEAR_WEBHOOK_SECRET',
] as const;
const env = (name: (typeof ENV_SECRET_NAMES)[number]) => process.env[name]!;

describe('P14 security hardening (integration)', () => {
  let t: TestApp;
  let f: Factories;
  let fake: FakeProvidersState;
  let restore: () => void;
  let anthropic: FakeAnthropic;
  const lines: string[] = [];
  const server = () => t.app.getHttpServer();
  const queue = () => t.app.get<Queue<TargetedJobData>>(getQueueToken(SYNC_QUEUE));

  beforeAll(async () => {
    anthropic = await startFakeAnthropic(autoReply);
    process.env.ANTHROPIC_API_KEY = 'test-key';
    process.env.ANTHROPIC_BASE_URL = anthropic.url;
    const stream = new Writable({
      write(chunk: Buffer, _enc, done) {
        lines.push(...chunk.toString('utf8').split('\n').filter(Boolean));
        done();
      },
    });
    t = await createTestApp(undefined, { logStream: stream });
    f = buildFactories(t.prisma);
  });

  beforeEach(async () => {
    await resetDatabase(t.prisma);
    await resetRedisState();
    ({ state: fake, restore } = installFakeProviders());
  });

  afterEach(() => {
    restore();
  });

  afterAll(async () => {
    await t.close();
    await anthropic.close();
    delete process.env.ANTHROPIC_API_KEY;
    process.env.ANTHROPIC_BASE_URL = 'http://127.0.0.1:9';
  });

  function registerAccount(provider: FakeProviderKind, token: string) {
    if (provider === 'gitlab') gitlabDataset(fake, token);
    if (provider === 'jira') {
      fake.jira.me.set(token, {
        account_id: 'acc-dana',
        email: 'dana@example.test',
        name: 'Dana',
        nickname: 'dana',
        picture: null,
      });
    }
    if (provider === 'linear') {
      fake.linear.viewers.set(token, {
        id: 'lin-user-dana',
        name: 'Dana',
        displayName: 'dana',
        email: 'dana@example.test',
        avatarUrl: null,
        organization: { id: 'org-acme', name: 'Acme', urlKey: 'acme' },
      });
    }
  }

  async function connect(provider: FakeProviderKind, userId: string, expiresIn?: number) {
    const as = bearer(userId);
    const start = await request(server())
      .post(`/api/integrations/${provider}/connect`)
      .set('authorization', as)
      .send({ returnTo: '/settings/integrations' })
      .expect(200);
    const state = new URL(start.body.data.url).searchParams.get('state');
    const token = `${provider}-access-${userId}`;
    const refresh = `${provider}-refresh-${userId}`;
    const code = `${provider}-code-${userId}`;
    registerAccount(provider, token);
    fake.codes.set(code, { provider, accessToken: token, refreshToken: refresh, expiresIn });
    const callback = await request(server())
      .post(`/api/integrations/${provider}/callback`)
      .set('authorization', as)
      .send({ code, state })
      .expect(201);
    const integrationId = callback.body.data.integration.id as string;
    await t.app.get(SyncEngine).run(callback.body.data.syncRun.id as string, userId);
    return { integrationId, token, refresh, code, state: state! };
  }

  const gitlabHook = (uuid: string, token = env('GITLAB_WEBHOOK_SECRET')) =>
    request(server())
      .post('/api/webhooks/gitlab')
      .set('content-type', 'application/json')
      .set('x-gitlab-event', 'Merge Request Hook')
      .set('x-gitlab-event-uuid', uuid)
      .set('x-gitlab-token', token)
      .send(
        JSON.stringify({
          object_kind: 'merge_request',
          project: { id: 42, web_url: 'https://gitlab.invalid/acme/platform/billing' },
          user: { id: 20 },
          object_attributes: { author_id: 10, action: 'update' },
        }),
      );
  const uuid = (n: number) => `6f2d0e64-0000-4000-8000-${String(n).padStart(12, '0')}`;

  it('logs never contain tokens, refresh tokens, OAuth codes/state, webhook or client secrets, bearer JWTs or unsubscribe tokens', async () => {
    lines.length = 0;
    const user = await f.user();
    const authorization = bearer(user.id);
    const secrets: string[] = [
      authorization.slice('Bearer '.length),
      ...Object.values(TEST_SECRETS)
        .flatMap((v) => v.split(/[,:]/))
        .filter((v) => v.length > 8),
      ...ENV_SECRET_NAMES.map(env),
      'sh-secret', // self-managed GitLab client secret (GITLAB_INSTANCES_JSON)
    ];

    for (const provider of ['gitlab', 'jira', 'linear'] as const) {
      // One user per provider (the FREE plan caps connected sources).
      const owner = provider === 'gitlab' ? user : await f.user();
      secrets.push(bearer(owner.id).slice('Bearer '.length));
      // Expiring access token → the backfill refreshes it with a rotating refresh token.
      fake.refreshGrants.set(`${provider}-refresh-${owner.id}`, {
        provider,
        accessToken: `${provider}-rotated-${owner.id}`,
        refreshToken: `${provider}-refresh2-${owner.id}`,
        expiresIn: 7200,
      });
      registerAccount(provider, `${provider}-rotated-${owner.id}`);
      const c = await connect(provider, owner.id, 60);
      secrets.push(
        c.token,
        c.refresh,
        c.code,
        c.state,
        `${provider}-rotated-${owner.id}`,
        `${provider}-refresh2-${owner.id}`,
      );
    }

    await gitlabHook(uuid(1)).expect(202);
    await gitlabHook(uuid(2), 'wrong-gitlab-token').expect(401);
    const jiraBody = JSON.stringify({
      webhookEvent: 'jira:issue_updated',
      issue: { key: 'PAY-1' },
    });
    await request(server())
      .post('/api/webhooks/jira')
      .set('content-type', 'application/json')
      .set('x-atlassian-webhook-identifier', '901')
      .set(
        'x-hub-signature',
        `sha256=${createHmac('sha256', env('JIRA_WEBHOOK_SECRET')).update(jiraBody).digest('hex')}`,
      )
      .send(jiraBody);
    const linearBody = JSON.stringify({
      type: 'Issue',
      action: 'update',
      organizationId: 'org-acme',
      data: { assigneeId: 'lin-user-dana' },
      webhookTimestamp: Date.now(),
    });
    const linearSig = createHmac('sha256', env('LINEAR_WEBHOOK_SECRET'))
      .update(linearBody)
      .digest('hex');
    secrets.push(linearSig);
    await request(server())
      .post('/api/webhooks/linear')
      .set('content-type', 'application/json')
      .set('linear-event', 'Issue')
      .set('linear-delivery', 'aaaaaaaa-1111-4000-8000-000000000009')
      .set('linear-signature', linearSig)
      .send(linearBody);
    const githubBody = JSON.stringify({ zen: 'Keep it logically awesome.', hook_id: 1 });
    const githubSig = `sha256=${createHmac('sha256', env('GITHUB_WEBHOOK_SECRET')).update(githubBody).digest('hex')}`;
    secrets.push(githubSig.slice('sha256='.length));
    await request(server())
      .post('/api/webhooks/github')
      .set('content-type', 'application/json')
      .set('x-github-event', 'ping')
      .set('x-github-delivery', '11111111-2222-4333-8444-555555555555')
      .set('x-hub-signature-256', githubSig)
      .send(githubBody);

    const unsubscribe = createUnsubscribeToken(
      TEST_SECRETS.UNSUBSCRIBE_TOKEN_SECRET,
      { userId: user.id, list: 'digest' },
      60,
    );
    secrets.push(unsubscribe);
    await request(server()).post('/api/notifications/unsubscribe').send({ token: unsubscribe });
    await request(server())
      .get('/api/me')
      .set('authorization', 'Bearer eyJhbGciOiJub25lIn0.eyJzdWIiOiJ4In0.forged-jwt-signature')
      .expect(401);
    secrets.push('forged-jwt-signature');

    // Refresh actually happened (the rotated tokens were in play), and logs were written.
    expect(fake.exchanges.filter((e) => e.grant_type === 'refresh_token')).toHaveLength(3);
    expect(lines.length).toBeGreaterThan(10);
    const logs = lines.join('\n');
    for (const secret of secrets) {
      expect(secret.length).toBeGreaterThan(8);
      if (logs.includes(secret)) throw new Error(`secret leaked into logs: ${secret.slice(0, 6)}…`);
    }
    expect(logs).not.toMatch(/x-gitlab-token|x-hub-signature|linear-signature/i);
  });

  it('invalid webhook signatures are capped per IP: the 31st bad delivery in a minute answers 429', async () => {
    for (let i = 0; i < 30; i += 1) {
      await gitlabHook(uuid(100 + i), 'wrong-gitlab-token').expect(401);
    }
    const capped = await gitlabHook(uuid(200), 'wrong-gitlab-token').expect(429);
    expect(capped.body.error).toMatchObject({ code: 'RATE_LIMITED' });
    // While capped, even a valid delivery from the same IP waits (fail closed).
    await gitlabHook(uuid(201)).expect(429);
    await resetRedisState();
    await gitlabHook(uuid(202)).expect(202);
  });

  it('a burst of valid deliveries for one integration starts at most one sync now and one trailing sync (SEC-19)', async () => {
    const user = await f.user();
    const { integrationId } = await connect('gitlab', user.id);
    for (let i = 0; i < 10; i += 1) {
      await gitlabHook(uuid(300 + i)).expect(202);
    }
    const targeted = t.app.get(SyncTargetedService);
    for (let i = 0; i < 10; i += 1) {
      const job = await queue().getJob(targetedJobId(`gl-${uuid(300 + i)}`));
      expect(job).toBeDefined();
      await targeted.handle(job!.data);
    }
    expect(await t.prisma.syncRun.count({ where: { integrationId, trigger: 'WEBHOOK' } })).toBe(1);
    const delayed = await queue().getDelayed();
    const trailing = delayed.filter((j) => j.id?.startsWith(`sync-wh-${integrationId}-`));
    expect(trailing).toHaveLength(1);
    expect(trailing[0].delay).toBeGreaterThan(0);
  });

  it.each(['gitlab', 'jira', 'linear'] as const)(
    '%s: five concurrent token reads on an expiring token make exactly one refresh grant',
    async (provider) => {
      const user = await f.user();
      const rotated = `${provider}-rotated-${user.id}`;
      registerAccount(provider, rotated);
      fake.refreshGrants.set(`${provider}-refresh-${user.id}`, {
        provider,
        accessToken: rotated,
        refreshToken: `${provider}-refresh2-${user.id}`,
        expiresIn: 7200,
      });
      // The backfill itself refreshes; give it a fresh expiring token afterwards.
      const { integrationId } = await connect(provider, user.id, 60);
      await t.prisma.integration.update({
        where: { id: integrationId },
        data: { accessTokenExpiresAt: new Date(Date.now() + 60_000) },
      });
      fake.refreshGrants.set(`${provider}-refresh2-${user.id}`, {
        provider,
        accessToken: `${provider}-rotated3-${user.id}`,
        refreshToken: `${provider}-refresh3-${user.id}`,
        expiresIn: 7200,
      });
      const before = fake.exchanges.filter((e) => e.grant_type === 'refresh_token').length;
      const tokens = t.app.get(IntegrationTokensService);
      const results = await Promise.all(
        Array.from({ length: 5 }, () => tokens.accessToken(user.id, integrationId)),
      );
      expect(new Set(results)).toEqual(new Set([`${provider}-rotated3-${user.id}`]));
      expect(fake.exchanges.filter((e) => e.grant_type === 'refresh_token')).toHaveLength(
        before + 1,
      );
      const row = await t.prisma.integration.findUniqueOrThrow({ where: { id: integrationId } });
      expect(row.status).toBe('ACTIVE');
    },
  );

  it('two users connecting the same provider account at once: one wins, the other gets 409 (identity uniqueness)', async () => {
    const users = [await f.user(), await f.user()];
    registerAccount('linear', 'shared-linear-token');
    const states = await Promise.all(
      users.map(async (u) => {
        const start = await request(server())
          .post('/api/integrations/linear/connect')
          .set('authorization', bearer(u.id))
          .send({})
          .expect(200);
        fake.codes.set(`code-${u.id}`, {
          provider: 'linear',
          accessToken: 'shared-linear-token',
          refreshToken: null,
        });
        return new URL(start.body.data.url).searchParams.get('state');
      }),
    );
    const results = await Promise.all(
      users.map((u, i) =>
        request(server())
          .post('/api/integrations/linear/callback')
          .set('authorization', bearer(u.id))
          .send({ code: `code-${u.id}`, state: states[i] }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(results.find((r) => r.status === 409)?.body.error.code).toBe(
      'INTEGRATION_ACCOUNT_IN_USE',
    );
    expect(await t.prisma.integration.count({ where: { provider: 'LINEAR' } })).toBe(1);
  });

  it('parallel generations at limit − 1 start exactly one document (quota race, SEC-23)', async () => {
    const user = await f.user();
    await seedOctoberActivity(f, user.id);
    await t.prisma.aiUsage.createMany({
      data: Array.from({ length: 14 }, () => ({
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
      })),
    });
    const responses = await Promise.all(
      Array.from({ length: 6 }, () =>
        request(server())
          .post('/api/documents')
          .set('authorization', bearer(user.id))
          .send({ type: 'resume', period: 'month:2026-10', role: 'backend', regenerate: true }),
      ),
    );
    const statuses = responses.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 402, 402, 402, 402, 402]);
    expect(await t.prisma.generatedDocument.count({ where: { userId: user.id } })).toBe(1);
  });
});

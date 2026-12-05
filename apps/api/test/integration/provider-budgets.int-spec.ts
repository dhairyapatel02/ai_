import request from 'supertest';

import { planSlices, SyncEngine } from '../../src/sync/sync-engine.service';
import { createTestApp, type TestApp } from '../utils/app';
import { bearer } from '../utils/auth';
import { resetDatabase, resetRedisState } from '../utils/db';
import { buildFactories, type Factories } from '../utils/factories';
import {
  gitlabDataset,
  installFakeProviders,
  jiraIssue,
  linearIssue,
  type FakeProviderKind,
  type FakeProvidersState,
} from '../utils/fake-providers';

/**
 * OPS-19: provider request budgets on a large fake account (P14). Counts every request the sync
 * makes per provider for a 12-month backfill and a following incremental sync, and pins them to the
 * documented budgets (docs/v2/qa/PERF_REPORT.md § Provider budgets). A change that adds requests
 * per item (an N+1) fails here before it meets a real rate limit.
 */
const DAY = 86_400_000;
const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();

const SIZE = {
  projects: 25,
  authoredMrs: 300,
  reviewedMrs: 600,
  commits: 1_500,
  jiraIssues: 2_000,
  linearIssues: 1_500,
};

describe('Provider request budgets on a large account (OPS-19)', () => {
  let t: TestApp;
  let f: Factories;
  let fake: FakeProvidersState;
  let restore: () => void;

  beforeAll(async () => {
    t = await createTestApp();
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
  });

  function largeGitLab(token: string) {
    gitlabDataset(fake, token);
    const g = fake.gitlab;
    const dana = { id: 10, username: 'dana' };
    const sam = { id: 20, username: 'sam' };
    g.projects = Array.from({ length: SIZE.projects }, (_, i) => ({
      id: 100 + i,
      path: `svc-${i}`,
      path_with_namespace: `acme/svc-${i}`,
      namespace: { full_path: 'acme' },
      visibility: 'private',
      default_branch: 'main',
      web_url: `https://gitlab.invalid/acme/svc-${i}`,
    }));
    g.mrs = [];
    g.notes = new Map();
    const total = SIZE.authoredMrs + SIZE.reviewedMrs;
    for (let n = 0; n < total; n++) {
      const authored = n < SIZE.authoredMrs;
      const at = (5 + (n % 330)) * DAY;
      const mr = Object.assign(
        {
          id: 50_000 + n,
          iid: n + 1,
          project_id: 100 + (n % SIZE.projects),
          title: `MR ${n}`,
          description: 'Body',
          state: 'merged' as const,
          author: authored ? dana : sam,
          labels: [],
          target_branch: 'main',
          web_url: `https://gitlab.invalid/acme/svc-${n % SIZE.projects}/-/merge_requests/${n + 1}`,
          created_at: iso(at + DAY),
          updated_at: iso(at),
          merged_at: iso(at),
        },
        authored ? {} : { reviewers: ['dana'] },
      );
      g.mrs.push(mr);
      g.notes.set(mr.id, [
        {
          id: n * 10 + 1,
          body: 'LGTM',
          system: false,
          author: authored ? sam : dana,
          created_at: iso(at + 3600_000),
        },
        {
          id: n * 10 + 2,
          body: 'approved this merge request',
          system: true,
          author: authored ? sam : dana,
          created_at: iso(at + 1800_000),
        },
      ]);
    }
    g.commits = new Map();
    for (let p = 0; p < SIZE.projects; p++) g.commits.set(100 + p, []);
    for (let c = 0; c < SIZE.commits; c++) {
      g.commits.get(100 + (c % SIZE.projects))!.push({
        id: c.toString(16).padStart(40, 'c'),
        title: `Commit ${c}`,
        message: `Commit ${c}`,
        author_email: 'dana@example.test',
        authored_date: iso((2 + (c % 330)) * DAY),
        parent_ids: ['p'],
        stats: { additions: 3, deletions: 1 },
      });
    }
    g.events = g.projects.map((p) => ({
      project_id: p.id,
      created_at: iso(10 * DAY),
      push_data: { commit_count: SIZE.commits / SIZE.projects },
    }));
  }

  async function connectAndSync(provider: FakeProviderKind, userId: string) {
    const as = bearer(userId);
    const start = await request(t.app.getHttpServer())
      .post(`/api/integrations/${provider}/connect`)
      .set('authorization', as)
      .send({ returnTo: '/settings/integrations' })
      .expect(200);
    const state = new URL(start.body.data.url).searchParams.get('state');
    const token = `${provider}-token-${userId}`;
    if (provider === 'gitlab') largeGitLab(token);
    if (provider === 'jira') {
      fake.jira.me.set(token, {
        account_id: 'acc-dana',
        email: 'dana@example.test',
        name: 'Dana',
        nickname: 'dana',
        picture: null,
      });
      fake.jira.issues = Array.from({ length: SIZE.jiraIssues }, (_, i) =>
        jiraIssue(`OPS-${i + 1}`, {
          accountId: 'acc-dana',
          updatedMsAgo: (2 + (i % 330)) * DAY,
          points: 3,
        }),
      );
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
      fake.linear.issues = Array.from({ length: SIZE.linearIssues }, (_, i) =>
        linearIssue(`ENG-${i + 1}`, {
          assigneeId: 'lin-user-dana',
          updatedMsAgo: (2 + (i % 330)) * DAY,
        }),
      );
    }
    const code = `code-${provider}-${userId}`;
    fake.codes.set(code, { provider, accessToken: token, refreshToken: `${provider}-refresh` });
    const callback = await request(t.app.getHttpServer())
      .post(`/api/integrations/${provider}/callback`)
      .set('authorization', as)
      .send({ code, state })
      .expect(201);
    fake.log.length = 0;
    const started = Date.now();
    await t.app.get(SyncEngine).run(callback.body.data.syncRun.id, userId);
    const run = await t.prisma.syncRun.findUniqueOrThrow({
      where: { id: callback.body.data.syncRun.id },
    });
    return {
      run,
      integrationId: callback.body.data.integration.id as string,
      ms: Date.now() - started,
    };
  }

  async function incremental(userId: string, integrationId: string) {
    fake.log.length = 0;
    const res = await request(t.app.getHttpServer())
      .post('/api/sync')
      .set('authorization', bearer(userId))
      .send({ integrationId })
      .expect(202);
    await t.app.get(SyncEngine).run(res.body.data.syncRun.id, userId);
    return t.prisma.syncRun.findUniqueOrThrow({ where: { id: res.body.data.syncRun.id } });
  }

  /** Backfill slices (recent window + monthly): every paginated listing restarts per slice. */
  const slicesOf = (run: { kind: string; windowFrom: Date | null; windowTo: Date | null }) =>
    planSlices(run.kind as never, run.windowFrom!, run.windowTo!).length;

  const count = (provider: FakeProviderKind, test: (path: string) => boolean = () => true) =>
    fake.log.filter((e) => e.provider === provider && test(e.path)).length;

  it('GitLab: backfill = pages + one notes request per MR; incremental stays small', async () => {
    const user = await f.user();
    const { run, integrationId, ms } = await connectAndSync('gitlab', user.id);
    expect(run.status).toBe('SUCCEEDED');
    const notes = count('gitlab', (p) => p.endsWith('/notes'));
    const mrPages = count('gitlab', (p) => p === '/api/v4/merge_requests');
    const commitPages = count('gitlab', (p) => p.endsWith('/repository/commits'));
    const total = count('gitlab');
    const summary = { total, notes, mrPages, commitPages, ms };
    process.stdout.write(`OPS-19 gitlab backfill ${JSON.stringify(summary)}\n`);
    // Notes are the documented N+1: exactly one request per MR read (no list endpoint for notes).
    expect(notes).toBe(SIZE.authoredMrs + SIZE.reviewedMrs);
    const slices = slicesOf(run);
    // Budget: notes + MR pages (50/page per role, + 1 per slice) + commit pages (100/page per
    // project and slice) + ≤ 20 fixed (user, emails, projects, events).
    expect(total).toBeLessThanOrEqual(notes + mrPages + commitPages + 20);
    expect(mrPages).toBeLessThanOrEqual(
      Math.ceil(SIZE.authoredMrs / 50) + Math.ceil(SIZE.reviewedMrs / 50) + 2 * slices,
    );
    expect(commitPages).toBeLessThanOrEqual(SIZE.projects * slices + Math.ceil(SIZE.commits / 100));
    expect(await t.prisma.pullRequest.count({ where: { userId: user.id } })).toBe(
      SIZE.authoredMrs + SIZE.reviewedMrs,
    );

    const inc = await incremental(user.id, integrationId);
    expect(inc.status).toBe('SUCCEEDED');
    process.stdout.write(`OPS-19 gitlab incremental ${count('gitlab')}\n`);
    expect(count('gitlab')).toBeLessThanOrEqual(SIZE.projects + 10);
  }, 120_000);

  it('Jira: one search page per 50 issues (changelog inline), no per-issue requests', async () => {
    const user = await f.user();
    const { run, integrationId, ms } = await connectAndSync('jira', user.id);
    expect(run.status).toBe('SUCCEEDED');
    const searches = count('jira', (p) => p.endsWith('/search/jql'));
    const total = count('jira');
    process.stdout.write(`OPS-19 jira backfill ${JSON.stringify({ total, searches, ms })}\n`);
    expect(searches).toBeLessThanOrEqual(Math.ceil(SIZE.jiraIssues / 50) + slicesOf(run));
    expect(total).toBeLessThanOrEqual(searches + 5);
    expect(await t.prisma.issue.count({ where: { userId: user.id } })).toBe(SIZE.jiraIssues);
    await incremental(user.id, integrationId);
    process.stdout.write(`OPS-19 jira incremental ${count('jira')}\n`);
    expect(count('jira')).toBeLessThanOrEqual(5);
  }, 120_000);

  it('Linear: one GraphQL page per 50 issues; incremental is a single page', async () => {
    const user = await f.user();
    const { run, integrationId, ms } = await connectAndSync('linear', user.id);
    expect(run.status).toBe('SUCCEEDED');
    const total = count('linear');
    process.stdout.write(`OPS-19 linear backfill ${JSON.stringify({ total, ms })}\n`);
    expect(total).toBeLessThanOrEqual(Math.ceil(SIZE.linearIssues / 50) + slicesOf(run) + 3);
    expect(await t.prisma.issue.count({ where: { userId: user.id } })).toBe(SIZE.linearIssues);
    await incremental(user.id, integrationId);
    process.stdout.write(`OPS-19 linear incremental ${count('linear')}\n`);
    expect(count('linear')).toBeLessThanOrEqual(3);
  }, 120_000);
});

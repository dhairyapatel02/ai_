import { reportError, scrubEvent, scrubText, setErrorReporterForTests } from './error-reporter';
import { installQueueTracing, runJobInTrace, TRACE_DATA_KEY } from './queue-trace';
import { currentTraceId, parseTraceparent, runWithTrace, traceparentFor } from './trace-context';

import type { Queue } from 'bullmq';

describe('trace context (OPS-13)', () => {
  it('parses W3C traceparent and rejects malformed or zero ids', () => {
    const id = '4bf92f3577b34da6a3ce929d0e0e4736';
    expect(parseTraceparent(`00-${id}-00f067aa0ba902b7-01`)).toBe(id);
    expect(parseTraceparent(`00-${id.toUpperCase()}-00f067aa0ba902b7-01`)).toBe(id);
    expect(parseTraceparent(`00-${'0'.repeat(32)}-00f067aa0ba902b7-01`)).toBeNull();
    expect(parseTraceparent(`00-${id}-${'0'.repeat(16)}-01`)).toBeNull();
    expect(parseTraceparent('01-x')).toBeNull();
    expect(parseTraceparent(undefined)).toBeNull();
    expect(parseTraceparent(traceparentFor(id))).toBe(id);
  });

  it('queued jobs carry the producer trace; workers restore it', async () => {
    const added: unknown[] = [];
    const queue = {
      add: (_n: string, data: unknown) => Promise.resolve(added.push(data)),
      addBulk: (jobs: { data: unknown }[]) =>
        Promise.resolve(added.push(...jobs.map((j) => j.data))),
    } as unknown as Queue;
    installQueueTracing(queue);
    installQueueTracing(queue); // idempotent
    await queue.add('x', { a: 1 }); // outside a trace: unchanged
    await runWithTrace('a'.repeat(32), async () => {
      await queue.add('x', { a: 2 });
      await queue.addBulk([{ name: 'y', data: { b: 1 } }]);
    });
    expect(added).toEqual([
      { a: 1 },
      { a: 2, [TRACE_DATA_KEY]: 'a'.repeat(32) },
      { b: 1, [TRACE_DATA_KEY]: 'a'.repeat(32) },
    ]);
    const job = { data: added[1], name: 'x', queueName: 'q', attemptsMade: 0, opts: {} };
    await expect(runJobInTrace(job, () => Promise.resolve(currentTraceId()))).resolves.toBe(
      'a'.repeat(32),
    );
    const fresh = await runJobInTrace({ ...job, data: {} }, () =>
      Promise.resolve(currentTraceId()),
    );
    expect(fresh).toMatch(/^[0-9a-f]{32}$/);
  });
});

describe('error reporter (OPS-13)', () => {
  afterEach(() => {
    setErrorReporterForTests(null);
  });

  it('scrubs tokens, JWTs, emails and sensitive query values from text', () => {
    const text = scrubText(
      'Bearer abc.def.ghi failed for dana@example.test with ghp_' +
        'a'.repeat(36) +
        ' glpat-' +
        'b'.repeat(20) +
        ' eyJhbGciOiJFZERTQSJ9.eyJzdWIiOiJ1c2VyIn0.sig ?code=oauth-code&x=1 sk-ant-' +
        'c'.repeat(20),
    );
    for (const leaked of [
      'abc.def.ghi',
      'dana@example.test',
      'ghp_',
      'glpat-',
      'eyJhbGci',
      'oauth-code',
      'sk-ant-',
    ]) {
      expect(text).not.toContain(leaked);
    }
    expect(text).toContain('x=1');
  });

  it('drops request headers, bodies, query strings, breadcrumbs and user fields except the id', () => {
    const event = scrubEvent({
      message: 'boom for dana@example.test',
      request: {
        method: 'POST',
        url: 'https://api.test/api/x?token=secret',
        headers: { authorization: 'Bearer t' },
        cookies: 'a=b',
        data: '{"code":"c"}',
      },
      user: { id: 'cmuser', email: 'dana@example.test', ip_address: '1.2.3.4' },
      breadcrumbs: [{ message: 'x' }],
      extra: { token: 'x' },
      contexts: { job: { refresh_token: 'r', name: 'sync' } },
    });
    expect(event).toEqual({
      message: 'boom for [EMAIL]',
      request: { method: 'POST', url: 'https://api.test/api/x' },
      user: { id: 'cmuser' },
      contexts: { job: { refresh_token: '[REDACTED]', name: 'sync' } },
    });
  });

  it('reports with trace id and user id; job failures only on the last attempt', async () => {
    const captured: { error: unknown; tags: Record<string, string>; user: unknown }[] = [];
    setErrorReporterForTests({
      init: () => undefined,
      close: () => Promise.resolve(true),
      captureException: () => '',
      withScope: (fn) => {
        const entry = {
          error: null as unknown,
          tags: {} as Record<string, string>,
          user: null as unknown,
        };
        fn({
          setTag: (k, v) => {
            entry.tags[k] = v;
          },
          setUser: (u) => {
            entry.user = u;
          },
        });
        captured.push(entry);
      },
    });
    runWithTrace('b'.repeat(32), () => {
      reportError(new Error('x'), { userId: 'u1', tags: { route: '/r' } });
    });
    expect(captured[0]).toMatchObject({
      tags: { traceId: 'b'.repeat(32), route: '/r' },
      user: { id: 'u1' },
    });

    const failing = () => Promise.reject(new Error('job failed'));
    const job = {
      data: { userId: 'u2' },
      name: 'sync.run',
      queueName: 'sync',
      opts: { attempts: 3 },
    };
    await expect(runJobInTrace({ ...job, attemptsMade: 0 }, failing)).rejects.toThrow('job failed');
    expect(captured).toHaveLength(1); // retried later: not reported
    await expect(runJobInTrace({ ...job, attemptsMade: 2 }, failing)).rejects.toThrow('job failed');
    expect(captured[1]).toMatchObject({
      tags: { queue: 'sync', job: 'sync.run' },
      user: { id: 'u2' },
    });
  });
});

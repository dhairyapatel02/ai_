import { describe, expect, it } from 'vitest';

import { newTraceparent, traceIdOf } from './api/trace';
import { scrubEvent, scrubText } from './scrub';

describe('error report scrubbing (OPS-13)', () => {
  it('redacts tokens, JWTs, emails and sensitive URL values', () => {
    const text = scrubText(
      'Bearer abc failed for dana@example.test eyJhbGciOiJFZERTQSJ9.eyJzdWIiOiJ1c2VyIn0.sig /unsubscribe?token=t.s&x=1 #ticket=k',
    );
    for (const leaked of ['Bearer abc', 'dana@example.test', 'eyJhbGci', 'token=t.s', 'ticket=k']) {
      expect(text).not.toContain(leaked);
    }
    expect(text).toContain('x=1');
  });

  it('reduces request to method + path and user to id', () => {
    expect(
      scrubEvent({
        request: {
          method: 'GET',
          url: 'https://app.test/unsubscribe?token=x',
          headers: { cookie: 'c' },
        },
        user: { id: 'u1', email: 'dana@example.test' },
        breadcrumbs: [{}],
        tags: { token: 'secret' },
      }),
    ).toEqual({
      request: { method: 'GET', url: 'https://app.test/unsubscribe' },
      user: { id: 'u1' },
      tags: { token: '[REDACTED]' },
    });
  });

  it('builds W3C traceparent values', () => {
    const value = newTraceparent();
    expect(value).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-00$/);
    expect(traceIdOf(value)).toHaveLength(32);
    expect(newTraceparent()).not.toBe(value);
  });
});

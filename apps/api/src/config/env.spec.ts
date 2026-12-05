import { EnvValidationError, validateEnv } from './env';

const key = (fill: number) => Buffer.alloc(32, fill).toString('base64');

const base = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
  TOKEN_ENCRYPTION_KEYS: `1:${key(1)}`,
  TOKEN_ENCRYPTION_ACTIVE_KEY: '1',
  OAUTH_STATE_SECRET: 'x'.repeat(40),
};

describe('validateEnv', () => {
  it('applies defaults for optional settings', () => {
    expect(validateEnv(base)).toMatchObject({
      NODE_ENV: 'development',
      API_PORT: 4000,
      WEB_URL: 'http://localhost:3000',
      WEB_ORIGINS: ['http://localhost:3000'],
      AUTH_JWT_ISSUER: 'http://localhost:3000',
      AUTH_JWT_AUDIENCE: 'devimpact-api',
      AUTH_JWKS_URL: 'http://localhost:3000/api/auth/jwks',
      RUN_WORKER_IN_API: true,
    });
  });

  it('falls back to PORT for PaaS hosts', () => {
    expect(validateEnv({ ...base, PORT: '8080' }).API_PORT).toBe(8080);
    expect(validateEnv({ ...base, PORT: '8080', API_PORT: '4001' }).API_PORT).toBe(4001);
  });

  it('accepts a comma-separated WEB_URL allow-list; the first entry is the redirect base', () => {
    const env = validateEnv({
      ...base,
      WEB_URL: 'https://app.example.com/, https://preview.example.com',
    });
    expect(env.WEB_URL).toBe('https://app.example.com');
    expect(env.WEB_ORIGINS).toEqual(['https://app.example.com', 'https://preview.example.com']);
    expect(env.AUTH_JWKS_URL).toBe('https://app.example.com/api/auth/jwks');
  });

  it('parses RUN_WORKER_IN_API booleans and treats empty strings as unset', () => {
    expect(validateEnv({ ...base, RUN_WORKER_IN_API: 'false' }).RUN_WORKER_IN_API).toBe(false);
    expect(validateEnv({ ...base, ANTHROPIC_API_KEY: '' }).ANTHROPIC_API_KEY).toBeUndefined();
  });

  it('validates the token encryption key list (32-byte keys, active key present)', () => {
    const env = validateEnv({
      ...base,
      TOKEN_ENCRYPTION_KEYS: `1:${key(1)},2:${key(2)}`,
      TOKEN_ENCRYPTION_ACTIVE_KEY: '2',
    });
    expect([...env.TOKEN_ENCRYPTION_KEYS.keys()]).toEqual([1, 2]);

    expect(() =>
      validateEnv({ ...base, TOKEN_ENCRYPTION_KEYS: `1:${Buffer.alloc(16).toString('base64')}` }),
    ).toThrow(/exactly 32 bytes/);
    expect(() => validateEnv({ ...base, TOKEN_ENCRYPTION_ACTIVE_KEY: '3' })).toThrow(
      /must name a version listed/,
    );
    expect(() => validateEnv({ ...base, TOKEN_ENCRYPTION_KEYS: 'not-a-key' })).toThrow(
      /<version>:<base64 key>/,
    );
  });

  it('refuses the .env.example secrets in production', () => {
    const example = {
      ...base,
      NODE_ENV: 'production',
      TOKEN_ENCRYPTION_KEYS: '1:ZGV2LW9ubHktdG9rZW4ta2V5LWRvLW5vdC11c2UtISE=',
      OAUTH_STATE_SECRET: 'dev-only-oauth-state-secret-change-me-0123456789',
    };
    expect(() => validateEnv(example)).toThrow(/must not be used in production/);
    expect(() => validateEnv({ ...example, NODE_ENV: 'development' })).not.toThrow();
  });

  it('production requires the GitHub webhook secret once the App is configured (SEC-18)', () => {
    const prod = {
      ...base,
      NODE_ENV: 'production',
      UNSUBSCRIBE_TOKEN_SECRET: 'a-real-unsubscribe-secret-0123456789abcdef',
      GITHUB_APP_ID: '12345',
    };
    expect(() => validateEnv(prod)).toThrow(/GITHUB_WEBHOOK_SECRET: is required in production/);
    expect(() => validateEnv({ ...prod, GITHUB_WEBHOOK_SECRET: 'short' })).toThrow(
      /at least 20 characters/,
    );
    expect(() =>
      validateEnv({ ...prod, GITHUB_WEBHOOK_SECRET: 'a-long-random-webhook-secret-123' }),
    ).not.toThrow();
    expect(() => validateEnv({ ...prod, GITLAB_WEBHOOK_SECRET: 'weak' })).toThrow(
      /GITLAB_WEBHOOK_SECRET/,
    );
    // Not configured → not required; development never requires it.
    const { GITHUB_APP_ID: _id, ...noApp } = prod;
    expect(() => validateEnv(noApp)).not.toThrow();
    expect(() => validateEnv({ ...prod, NODE_ENV: 'development' })).not.toThrow();
  });

  it('parses ADMIN_USER_IDS and the retention / shutdown defaults', () => {
    const env = validateEnv({ ...base, ADMIN_USER_IDS: ' cmabc123 , cmdef456 ,' });
    expect(env.ADMIN_USER_IDS).toEqual(['cmabc123', 'cmdef456']);
    expect(validateEnv(base).ADMIN_USER_IDS).toEqual([]);
    expect(() => validateEnv({ ...base, ADMIN_USER_IDS: 'x;drop' })).toThrow(/ADMIN_USER_IDS/);
    expect(validateEnv(base)).toMatchObject({
      RETENTION_SYNC_RUNS_DAYS: 90,
      RETENTION_SYNC_RUNS_PER_INTEGRATION: 200,
      RETENTION_WEBHOOK_DELIVERIES_DAYS: 14,
      RETENTION_AI_USAGE_MONTHS: 13,
      SHUTDOWN_GRACE_MS: 25_000,
    });
  });

  it('reports every missing or malformed required variable in one readable error', () => {
    let error: unknown;
    try {
      validateEnv({ REDIS_URL: 'http://nope' });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(EnvValidationError);
    const message = (error as Error).message;
    expect(message).toContain('DATABASE_URL: DATABASE_URL is required');
    expect(message).toContain('REDIS_URL: REDIS_URL must be a redis:// or rediss:// URL');
    expect(message).toContain('TOKEN_ENCRYPTION_KEYS');
    expect(message).toContain('.env.example');
  });
});

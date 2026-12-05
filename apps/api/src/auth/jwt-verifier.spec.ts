import { createHmac, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { createServer, type Server } from 'node:http';

import { AppException } from '../common/app-exception';
import { JwtVerifierService } from './jwt-verifier.service';

import type { Env } from '../config/env';
import type { ConfigService } from '@nestjs/config';

/**
 * JWT/JWKS edge cases (P14 SECURITY_REPORT §4): algorithm confusion, unknown and rotated keys,
 * an unreachable JWKS host (fail closed), claim checks and size limits. A local JWKS server
 * stands in for the web app; keys can be rotated while the verifier runs.
 */
const ISSUER = 'http://localhost:3000';
const AUDIENCE = 'devimpact-api';
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

interface Key {
  kid: string;
  publicKey: KeyObject;
  privateKey: KeyObject;
}
const newKey = (kid: string): Key => ({ kid, ...generateKeyPairSync('ed25519') });
const jwk = (key: Key) => ({
  ...(key.publicKey.export({ format: 'jwk' }) as Record<string, string>),
  kid: key.kid,
  alg: 'EdDSA',
  use: 'sig',
});

function token(
  key: Key,
  claims: Record<string, unknown> = {},
  header: Record<string, unknown> = {},
): string {
  const now = Math.floor(Date.now() / 1000);
  const input = `${b64({ alg: 'EdDSA', kid: key.kid, typ: 'JWT', ...header })}.${b64({
    sub: 'user_1',
    iss: ISSUER,
    aud: AUDIENCE,
    iat: now,
    exp: now + 900,
    ...claims,
  })}`;
  return `${input}.${sign(null, Buffer.from(input), key.privateKey).toString('base64url')}`;
}

describe('JwtVerifierService (JWKS edge cases)', () => {
  let server: Server;
  let url: string;
  let keys: Key[];
  let fetches: number;
  let mode: 'ok' | 'down' | 'garbage';
  let verifier: JwtVerifierService;

  const config = (jwksUrl: string) =>
    ({
      get: (name: keyof Env) =>
        ({ AUTH_JWT_ISSUER: ISSUER, AUTH_JWT_AUDIENCE: AUDIENCE, AUTH_JWKS_URL: jwksUrl })[
          name as string
        ],
    }) as unknown as ConfigService<Env, true>;

  const rejects = async (jwt: string, message = 'Invalid access token') => {
    const error = await verifier.verify(jwt).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).message).toBe(message);
  };

  beforeAll(async () => {
    server = createServer((_req, res) => {
      fetches += 1;
      if (mode === 'down') {
        res.writeHead(503).end();
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(mode === 'garbage' ? '{"keys": "nope"' : JSON.stringify({ keys: keys.map(jwk) }));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address() as { port: number };
    url = `http://127.0.0.1:${address.port}/api/auth/jwks`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) =>
      server.close(() => {
        resolve();
      }),
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  beforeEach(() => {
    keys = [newKey('k1')];
    fetches = 0;
    mode = 'ok';
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    verifier = new JwtVerifierService(config(url));
  });

  it('accepts a valid EdDSA token and caches the key set', async () => {
    await expect(verifier.verify(token(keys[0]))).resolves.toEqual({ id: 'user_1' });
    await verifier.verify(token(keys[0], { sub: 'user_2' }));
    expect(fetches).toBe(1);
  });

  it('rejects alg "none" and unsigned tokens', async () => {
    const none = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({
      sub: 'user_1',
      iss: ISSUER,
      aud: AUDIENCE,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 900,
    })}.`;
    await rejects(none);
    await rejects(none.slice(0, -1));
  });

  it('rejects HS256 signed with the public key (algorithm confusion)', async () => {
    const pub = JSON.stringify(jwk(keys[0]));
    const input = `${b64({ alg: 'HS256', kid: 'k1', typ: 'JWT' })}.${b64({
      sub: 'user_1',
      iss: ISSUER,
      aud: AUDIENCE,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 900,
    })}`;
    const forged = `${input}.${createHmac('sha256', pub).update(input).digest('base64url')}`;
    await rejects(forged);
  });

  it('rejects a token signed by an unknown key that claims a trusted kid', async () => {
    const attacker = { ...newKey('k1') };
    await rejects(token(attacker));
  });

  it('key rotation: an unknown kid refetches the key set once; retired keys stop working', async () => {
    await verifier.verify(token(keys[0]));
    expect(fetches).toBe(1);
    const k2 = newKey('k2');
    keys = [keys[0], k2]; // web app publishes the new key next to the old one
    // Within 30 s of the last fetch the cooldown holds: the new kid is refused (fail closed)…
    await rejects(token(k2));
    expect(fetches).toBe(1);
    // …after it, the unknown kid triggers exactly one refetch.
    const realNow = Date.now.bind(Date);
    jest.spyOn(Date, 'now').mockImplementation(() => realNow() + 31_000);
    await expect(verifier.verify(token(k2, { sub: 'user_9' }))).resolves.toEqual({ id: 'user_9' });
    expect(fetches).toBe(2);
    // Old key retired: a fresh verifier (new process / cache expiry) refuses old-key tokens.
    const old = keys[0];
    keys = [k2];
    verifier = new JwtVerifierService(config(url));
    await rejects(token(old));
    await expect(verifier.verify(token(k2))).resolves.toEqual({ id: 'user_1' });
  });

  it('unknown kids cannot force a refetch storm (30 s cooldown)', async () => {
    await verifier.verify(token(keys[0]));
    for (let i = 0; i < 5; i += 1) await rejects(token(newKey(`rand-${i}`)));
    expect(fetches).toBeLessThanOrEqual(2);
  });

  it('fails closed when the JWKS host is down or returns garbage', async () => {
    mode = 'down';
    await rejects(token(keys[0]));
    verifier = new JwtVerifierService(config(url));
    mode = 'garbage';
    await rejects(token(keys[0]));
    verifier = new JwtVerifierService(config('http://127.0.0.1:9/api/auth/jwks'));
    await rejects(token(keys[0]));
  });

  it('checks iss, aud, exp (60 s tolerance), nbf, iat and sub', async () => {
    const now = Math.floor(Date.now() / 1000);
    await rejects(token(keys[0], { iss: 'https://evil.example' }));
    await rejects(token(keys[0], { aud: 'another-api' }));
    await rejects(token(keys[0], { exp: now - 120 }), 'Access token expired');
    await expect(verifier.verify(token(keys[0], { exp: now - 30 }))).resolves.toBeDefined();
    await rejects(token(keys[0], { nbf: now + 600 }));
    await rejects(token(keys[0], { iat: undefined }));
    await rejects(token(keys[0], { exp: undefined }));
    await rejects(token(keys[0], { sub: undefined }));
    await rejects(token(keys[0], { sub: '' }));
    await rejects(token(keys[0], { sub: 'x'.repeat(65) }));
    await rejects(token(keys[0], { sub: 42 }));
  });

  it('rejects empty and oversized tokens without fetching keys', async () => {
    await rejects('');
    await rejects(token(keys[0], { pad: 'x'.repeat(5000) }));
    expect(fetches).toBe(0);
  });
});

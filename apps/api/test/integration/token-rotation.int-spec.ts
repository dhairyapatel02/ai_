import { reencryptTokens } from '../../src/crypto/reencrypt-tokens';
import { TokenCipher } from '../../src/crypto/token-cipher';
import { createTestApp, type TestApp } from '../utils/app';
import { resetDatabase, resetRedisState } from '../utils/db';
import { buildFactories, type Factories } from '../utils/factories';

/**
 * Token-encryption key rotation drill (ADR-0005, P14 runbook token-key-rotation.md): tokens
 * written with key v1 are re-encrypted to v2; the script never overwrites a token that a worker
 * refreshed mid-run; a missing key is reported, never silently dropped.
 */
describe('Token encryption key rotation (integration, P14 drill)', () => {
  let t: TestApp;
  let f: Factories;
  const k1 = Buffer.alloc(32, 1);
  const k2 = Buffer.alloc(32, 2);
  const v1 = new TokenCipher(new Map([[1, k1]]), 1);
  const v2 = new TokenCipher(
    new Map([
      [1, k1],
      [2, k2],
    ]),
    2,
  );

  beforeAll(async () => {
    t = await createTestApp();
    f = buildFactories(t.prisma);
  });

  beforeEach(async () => {
    await resetDatabase(t.prisma);
    await resetRedisState();
  });

  afterAll(async () => {
    await t.close();
  });

  async function integrationWith(cipher: TokenCipher, access: string, refresh: string | null) {
    const user = await f.user();
    const row = await f.integration(user.id, { externalAccountId: `acct-${user.id}` });
    return t.prisma.integration.update({
      where: { id: row.id },
      data: {
        accessTokenEnc: cipher.encrypt(access, TokenCipher.aad(row.id, 'accessToken')),
        refreshTokenEnc: refresh
          ? cipher.encrypt(refresh, TokenCipher.aad(row.id, 'refreshToken'))
          : null,
      },
    });
  }

  it('re-encrypts v1 tokens with v2, is idempotent, and the values still decrypt', async () => {
    const a = await integrationWith(v1, 'access-a', 'refresh-a');
    const b = await integrationWith(v1, 'access-b', null);
    const c = await integrationWith(v2, 'access-c', 'refresh-c');

    const first = await reencryptTokens(t.prisma, v2);
    expect(first).toMatchObject({ updated: 3, skipped: 0, failed: 0, remaining: 0 });
    const second = await reencryptTokens(t.prisma, v2);
    expect(second).toMatchObject({ updated: 0, failed: 0, remaining: 0 });

    const v2Only = new TokenCipher(new Map([[2, k2]]), 2); // old key removed (runbook step 3)
    for (const [row, access, refresh] of [
      [a, 'access-a', 'refresh-a'],
      [b, 'access-b', null],
      [c, 'access-c', 'refresh-c'],
    ] as const) {
      const now = await t.prisma.integration.findUniqueOrThrow({ where: { id: row.id } });
      expect(TokenCipher.versionOf(now.accessTokenEnc!)).toBe(2);
      expect(v2Only.decrypt(now.accessTokenEnc!, TokenCipher.aad(row.id, 'accessToken'))).toBe(
        access,
      );
      if (refresh) {
        expect(v2Only.decrypt(now.refreshTokenEnc!, TokenCipher.aad(row.id, 'refreshToken'))).toBe(
          refresh,
        );
      }
    }
  });

  it('never overwrites a token refreshed while the script runs (compare-and-set)', async () => {
    const row = await integrationWith(v1, 'access-old', 'refresh-old');
    const refreshed = {
      accessTokenEnc: v2.encrypt('access-new', TokenCipher.aad(row.id, 'accessToken')),
      refreshTokenEnc: v2.encrypt('refresh-new', TokenCipher.aad(row.id, 'refreshToken')),
    };
    // A worker refreshes the token between the script's scan and its write.
    const racing = {
      integration: {
        findMany: t.prisma.integration.findMany.bind(t.prisma.integration),
        updateMany: async (args: Parameters<typeof t.prisma.integration.updateMany>[0]) => {
          await t.prisma.integration.update({ where: { id: row.id }, data: refreshed });
          return t.prisma.integration.updateMany(args);
        },
      },
    } as unknown as Parameters<typeof reencryptTokens>[0];

    const result = await reencryptTokens(racing, v2);
    expect(result).toMatchObject({ updated: 0, skipped: 2, failed: 0, remaining: 0 });
    const now = await t.prisma.integration.findUniqueOrThrow({ where: { id: row.id } });
    expect(v2.decrypt(now.refreshTokenEnc!, TokenCipher.aad(row.id, 'refreshToken'))).toBe(
      'refresh-new',
    );
  });

  it('reports tokens whose key is missing instead of dropping them', async () => {
    const k3 = new TokenCipher(new Map([[3, Buffer.alloc(32, 3)]]), 3);
    const row = await integrationWith(k3, 'access-x', null);
    const result = await reencryptTokens(t.prisma, v2);
    expect(result).toMatchObject({ updated: 0, failed: 1, remaining: 1 });
    expect(result.failures).toEqual([{ integrationId: row.id, field: 'accessToken' }]);
    const now = await t.prisma.integration.findUniqueOrThrow({ where: { id: row.id } });
    expect(now.accessTokenEnc).toBe(row.accessTokenEnc);
  });
});

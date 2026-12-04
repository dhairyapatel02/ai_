import { TokenCipher, type TokenField } from './token-cipher';

import type { PrismaClient } from '@prisma/client';

const COLUMNS = [
  ['accessToken', 'accessTokenEnc'],
  ['refreshToken', 'refreshTokenEnc'],
] as const satisfies readonly (readonly [TokenField, string])[];

export interface ReencryptResult {
  /** Token columns rewritten with the active key. */
  updated: number;
  /** Columns that changed concurrently (e.g. a token refresh); they are already current or retried next run. */
  skipped: number;
  /** Columns that could not be decrypted (a key is missing from TOKEN_ENCRYPTION_KEYS). */
  failed: number;
  /** Columns still encrypted with an older key after this run. */
  remaining: number;
  failures: { integrationId: string; field: TokenField }[];
}

/**
 * Re-encrypts every stored integration token with the active key (ADR-0005 key rotation).
 * Each column is swapped with a compare-and-set (`WHERE column = <value read>`), so a token
 * refresh that lands mid-run is never overwritten with the stale token (P14). Idempotent.
 * Never logs or returns token values.
 */
export async function reencryptTokens(
  prisma: Pick<PrismaClient, 'integration'>,
  cipher: TokenCipher,
): Promise<ReencryptResult> {
  const result: ReencryptResult = { updated: 0, skipped: 0, failed: 0, remaining: 0, failures: [] };
  // user-scope: maintenance job over all rows, by design.
  const rows = await prisma.integration.findMany({
    where: { OR: [{ accessTokenEnc: { not: null } }, { refreshTokenEnc: { not: null } }] },
    select: { id: true, accessTokenEnc: true, refreshTokenEnc: true },
  });
  for (const row of rows) {
    for (const [field, column] of COLUMNS) {
      const value = row[column];
      if (!value || TokenCipher.versionOf(value) === cipher.active) continue;
      const aad = TokenCipher.aad(row.id, field);
      let next: string;
      try {
        next = cipher.encrypt(cipher.decrypt(value, aad), aad);
      } catch {
        result.failed++;
        result.failures.push({ integrationId: row.id, field });
        continue;
      }
      // user-scope: row id from the scan above; compare-and-set on the value read.
      const { count } = await prisma.integration.updateMany({
        where: { id: row.id, [column]: value },
        data: { [column]: next },
      });
      if (count === 1) result.updated++;
      else result.skipped++;
    }
  }
  // user-scope: maintenance count over all rows.
  const stale = await prisma.integration.findMany({
    where: { OR: [{ accessTokenEnc: { not: null } }, { refreshTokenEnc: { not: null } }] },
    select: { accessTokenEnc: true, refreshTokenEnc: true },
  });
  for (const row of stale) {
    for (const [, column] of COLUMNS) {
      const value = row[column];
      if (value && TokenCipher.versionOf(value) !== cipher.active) result.remaining++;
    }
  }
  return result;
}

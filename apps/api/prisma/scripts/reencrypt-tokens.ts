/**
 * Token key rotation (ADR-0005, runbook docs/runbooks/token-key-rotation.md): re-encrypts every
 * stored integration token with the active key. Idempotent and safe to run while workers refresh
 * tokens (compare-and-set per column, P14).
 *
 *   1. Add the new key to TOKEN_ENCRYPTION_KEYS ("1:<old>,2:<new>") and set TOKEN_ENCRYPTION_ACTIVE_KEY=2.
 *   2. Deploy, then run:  npm run tokens:reencrypt --workspace=apps/api
 *   3. Once it reports 0 remaining, remove the old key from TOKEN_ENCRYPTION_KEYS.
 *
 * Never prints token values.
 */
import { validateEnv } from '../../src/config/env';
import { loadEnvFiles } from '../../src/config/load-env';
import { reencryptTokens } from '../../src/crypto/reencrypt-tokens';
import { TokenCipher } from '../../src/crypto/token-cipher';
import { createPrismaClient } from '../../src/prisma/create-client';

async function main() {
  loadEnvFiles();
  const env = validateEnv(process.env);
  const cipher = new TokenCipher(env.TOKEN_ENCRYPTION_KEYS, env.TOKEN_ENCRYPTION_ACTIVE_KEY);
  const prisma = createPrismaClient();
  try {
    const result = await reencryptTokens(prisma, cipher);
    for (const failure of result.failures) {
      console.error(
        `integration ${failure.integrationId}: ${failure.field} could not be decrypted (missing key?)`,
      );
    }
    console.log(
      `Re-encrypted ${result.updated} token(s) with key v${cipher.active}; ` +
        `${result.skipped} changed concurrently; ${result.failed} failure(s); ` +
        `${result.remaining} remaining on older keys.`,
    );
    if (result.failed > 0 || result.remaining > 0) process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

void main();

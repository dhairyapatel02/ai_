/**
 * E2E helper (P14, UJ-8): sets the status of a seeded user's integration, e.g. to simulate a revoked
 * GitHub token and restore it afterwards. Development databases only: refuses NODE_ENV=production.
 *
 *   npx tsx apps/api/prisma/scripts/set-integration-status.ts <email> <provider> <STATUS> [reason]
 *
 * Tokens are left as they are (the seed's tokens are fakes), so restoring ACTIVE is lossless.
 */
import { IntegrationStatus, Provider } from '@prisma/client';

import { loadEnvFiles } from '../../src/config/load-env';
import { createPrismaClient } from '../../src/prisma/create-client';

loadEnvFiles();

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Refusing to run in production');
  const [email, provider, status, reason] = process.argv.slice(2);
  const providerValue = provider?.toUpperCase() as Provider | undefined;
  const statusValue = status?.toUpperCase() as IntegrationStatus | undefined;
  if (
    !email ||
    !providerValue ||
    !Object.values(Provider).includes(providerValue) ||
    !statusValue ||
    !Object.values(IntegrationStatus).includes(statusValue)
  ) {
    throw new Error('Usage: set-integration-status.ts <email> <provider> <STATUS> [reason]');
  }
  const prisma = createPrismaClient();
  try {
    const user = await prisma.user.findUniqueOrThrow({ where: { email }, select: { id: true } });
    const { count } = await prisma.integration.updateMany({
      where: { userId: user.id, provider: providerValue },
      data: { status: statusValue, statusReason: reason ?? null },
    });
    console.log(`Set ${count} ${providerValue} integration(s) of ${email} to ${statusValue}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});

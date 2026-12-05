/**
 * SEC-16 legacy-user linking policy (P14, D-031): v0.1 accounts were created by a public dev
 * login that accepted any email, so their `email_verified` is false and Better Auth refuses to
 * link a GitHub/Google sign-in to them (`/sign-in?error=account_not_linked`). They are never
 * linked automatically. An operator links one only after proving ownership out of band (e.g. the
 * person replies from that address to a support ticket); this script then marks the email
 * verified, so the next social sign-in whose provider reports the same *verified* email links.
 *
 *   npm run legacy:verify-email --workspace=apps/api -- someone@example.com --confirm
 *
 * Refuses users who already have a social account (they are not legacy) and prints nothing secret.
 */
import { loadEnvFiles } from '../../src/config/load-env';
import { createPrismaClient } from '../../src/prisma/create-client';

loadEnvFiles();

async function main() {
  const args = process.argv.slice(2);
  const email = args
    .find((a) => !a.startsWith('--'))
    ?.trim()
    .toLowerCase();
  if (!email || !args.includes('--confirm')) {
    console.error(
      'Usage: npm run legacy:verify-email --workspace=apps/api -- <email> --confirm\n' +
        'Only after the owner of <email> proved control of it out of band.',
    );
    process.exitCode = 2;
    return;
  }
  const prisma = createPrismaClient();
  try {
    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, emailVerified: true, accounts: { select: { providerId: true } } },
    });
    if (!user) {
      console.error(`No user with email ${email}`);
      process.exitCode = 1;
      return;
    }
    if (user.emailVerified) {
      console.log(`${email} is already verified; nothing to do.`);
      return;
    }
    const social = user.accounts.filter((a) => a.providerId !== 'credential');
    if (social.length > 0) {
      console.error(`${email} already has a social sign-in (${social[0]?.providerId}); refusing.`);
      process.exitCode = 1;
      return;
    }
    await prisma.user.update({ where: { id: user.id }, data: { emailVerified: true } });
    console.log(
      `Marked ${email} verified. The next GitHub/Google sign-in with this verified email links.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

void main();

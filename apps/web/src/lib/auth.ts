import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { jwt } from 'better-auth/plugins';

import { getServerEnv, isDevLoginEnabled } from '@/env';

import { getPrisma } from './prisma';

const DAY = 60 * 60 * 24;

function createAuth() {
  const env = getServerEnv();
  const prisma = getPrisma();
  const devLogin = isDevLoginEnabled();

  return betterAuth({
    appName: 'DevImpact AI',
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: env.WEB_ORIGINS,
    database: prismaAdapter(prisma, { provider: 'postgresql' }),

    // Sign-in identities only (ADR-0004): GitHub OAuth App + Google, identity scopes.
    socialProviders: {
      ...(env.github ? { github: { ...env.github, scope: ['read:user', 'user:email'] } } : {}),
      ...(env.google ? { google: { ...env.google, scope: ['openid', 'email', 'profile'] } } : {}),
    },
    // Email/password exists only to back the dev login (never in production, no sign-up).
    emailAndPassword: { enabled: devLogin, disableSignUp: true },

    account: {
      encryptOAuthTokens: true,
      // Same email across GitHub/Google → one user, but only when the *provider* says the email
      // is verified and the local user's email is verified too (SEC-22, P14): no
      // `trustedProviders`, which would skip the provider-side check and let a GitHub account
      // with an unverified primary email take over a Google-verified account. Legacy v0.1 users
      // (unverified local emails) are linked by an operator: SEC-16 policy, docs/OPERATIONS.md → Admin tasks.
      accountLinking: { enabled: true, trustedProviders: [], requireLocalEmailVerified: true },
    },
    session: { expiresIn: 30 * DAY, updateAge: DAY },
    user: {
      additionalFields: {
        plan: { type: 'string', input: false, defaultValue: 'FREE', required: false },
      },
    },
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            await prisma.userSettings.upsert({
              where: { userId: user.id },
              update: {},
              create: { userId: user.id },
            });
          },
        },
      },
    },
    advanced: {
      // Ids come from Prisma (`@default(cuid())`), like every other table.
      database: { generateId: false },
      useSecureCookies: env.NODE_ENV === 'production',
    },
    plugins: [
      // Short-lived EdDSA API tokens verified by NestJS via /api/auth/jwks (ADR-0003).
      jwt({
        jwks: {
          keyPairConfig: { alg: 'EdDSA', crv: 'Ed25519' },
          // P14 (D-031): rotate the signing key every 90 days. Retired keys stay in the JWKS for a
          // day (tokens live 15 minutes); the API refetches the JWKS on an unknown `kid`.
          rotationInterval: 90 * 24 * 60 * 60,
          gracePeriod: 24 * 60 * 60,
        },
        jwt: {
          issuer: env.AUTH_JWT_ISSUER,
          audience: env.AUTH_JWT_AUDIENCE,
          expirationTime: '15m',
          // Only the subject: the API loads everything else itself.
          definePayload: () => ({}),
        },
      }),
    ],
  });
}

type Auth = ReturnType<typeof createAuth>;
const globalForAuth = globalThis as unknown as { devimpactAuth?: Auth };

/** Lazily created Better Auth instance (env is read at request time, not at build time). */
export function getAuth(): Auth {
  globalForAuth.devimpactAuth ??= createAuth();
  return globalForAuth.devimpactAuth;
}

# DevImpact v2.0 — Security report (P14)

Scope:
- The v2.0 code on `claude/vigilant-ritchie-u9ztkp`: API, web, worker, the five providers (GitHub,
  GitLab, Jira, Linear, Google sign-in), email and AI.
- Its dependencies and git history.

Method:
- A whole-codebase security review (manual reading plus an agent-assisted pass; every finding
  verified against the code before it was accepted).
- Targeted integration and unit tests for each attack class.
- `npm audit`, and gitleaks over the full history.

**Result:** no open 🔴 or 🟠 security issue.
- Four new issues were found and fixed (SEC-20…SEC-23). The audit backlog items due in P14 are
  closed: SEC-08, SEC-16, SEC-17, SEC-18.
- SEC-19 is accepted with mitigations.
- SEC-14 (container hardening) stays with P15, where the images are deployed.

## 1. Issues fixed in P14

| ID | Sev | Finding | Fix | Test |
|---|---|---|---|---|
| SEC-08 | 🟠 | Web had no CSP (API had helmet since P05) | Nonce-based CSP per request in `proxy.ts`: `script-src 'self' 'nonce-…' 'strict-dynamic'`, no `unsafe-eval`, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, `connect-src` limited to the app, the API and (when set) the error tracker origins. Static headers: `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, HSTS in production over HTTPS. Zod runs `jitless` so nothing needs `eval` | `security-headers.test.ts`; Lighthouse best practices 100 with 0 CSP violations on 13 pages; full E2E suite under the CSP |
| SEC-16 | 🟡 | Legacy v0.1 users (unverified local email) could not link automatically | Policy: an operator verifies the email out of band and runs `npm run legacy:verify-email -w apps/api -- <email>`; then normal linking works. Documented in docs/OPERATIONS.md → Admin tasks | Script refuses unknown users and users who already have a social sign-in; idempotent |
| SEC-17 | ⚪ | No `trust proxy`: behind a load balancer every anonymous client shared one rate-limit bucket | `TRUST_PROXY_HOPS` (default 0): Express trusts exactly that many hops, so the IP-keyed `public` class sees the client address | Config only; docs/OPERATIONS.md, docs/DEPLOYMENT.md |
| SEC-18 | 🟡 | Production could start without webhook secrets | Production env validation requires `GITHUB_WEBHOOK_SECRET` once the GitHub App is configured, and ≥ 20 characters for every webhook secret that is set | `env.spec.ts` |
| SEC-20 | 🟡 | The request logger serialised all request headers. Webhook secrets (`X-Gitlab-Token`), signatures and cookies could reach the logs | Header **allow-list**: host, user agent, content type and length, accept, origin, referer, request and trace ids, provider event and delivery ids. Everything else is dropped; `authorization` and `cookie` only show as `[REDACTED]` | `security-p14.int-spec.ts` log grep: sends real-looking tokens through three providers, four webhooks, unsubscribe and a forged JWT, then asserts none appears in the captured logs |
| SEC-21 | 🟡 | GitHub push webhooks matched the user by `author.username`. That field comes from the commit author **email**, which anyone can set. A forged push could trigger syncs of another user's repositories | Push events only touch repositories the integration already syncs; payload content is never trusted (it only schedules an incremental sync, which reads from GitHub with the user's own token) | Regression test in `webhooks.int-spec.ts` |
| SEC-22 | 🟠 | `accountLinking.trustedProviders: ['github','google']` skipped the provider's own email-verified check. A GitHub account with an **unverified** primary email matching a victim's Google-verified email could sign in as the victim | `trustedProviders: []`, `requireLocalEmailVerified: true`: linking needs a provider-verified email **and** a verified local email (verified against the library source) | Config reviewed; `auth.spec.ts` covers the `account_not_linked` path |
| SEC-23 | 🟡 | AI quota race: parallel generation requests could each pass the monthly quota check before any row existed | Quota check and generation create run in one transaction under a per-user `pg_advisory_xact_lock` | `security-p14.int-spec.ts`: 6 parallel requests at quota − 1 → exactly 1 × 201 and 5 × 402. Mutation-tested: without the lock, 4 × 201 |

## 2. Hardening added in P14 (no prior issue)

- **Webhook abuse:**
  - invalid signatures are capped per IP (`WEBHOOK_INVALID_SIGNATURES_PER_MINUTE`, default 30, then
    429);
  - bursts of valid webhooks coalesce per integration into one run plus one trailing run
    (`WEBHOOK_SYNC_COOLDOWN_SECONDS`).
- **Token refresh concurrency:** GitLab, Jira and Linear refresh under a per-integration lock, so
  three concurrent syncs make one refresh grant. This matters because rotating refresh tokens
  invalidate each other.
- **Key rotation:** `tokens:reencrypt` uses compare-and-set, so a token refreshed during the run is
  not overwritten with stale ciphertext. Drill: 10 tokens v1 → v9 in 1.0 s; idempotent rerun;
  [runbook](../../runbooks/token-key-rotation.md).
- **JWT verifier edge cases:** `alg: none`, HS256 key confusion, a foreign key with the same `kid`,
  oversize tokens, wrong claims, JWKS down, garbage or unreachable (fail closed), and capped refetch
  storms (an unknown `kid` refetches at most once per 30 s). The web app's signing key rotates
  every 90 days with a 1-day grace period.
- **Concurrent connects:** two connects of the same provider account answer 409, not a 500 from a
  unique-constraint race.
- **Email:** RFC 8058 one-click unsubscribe (`List-Unsubscribe-Post`) with HMAC tokens; header
  values are validated against CR/LF injection.
- **Prompt injection:** the eval persona now includes hostile Jira and Linear issue titles
  (P08 evidence escaping covers them).
- **Operations surfaces:**
  - `/api/ops/metrics` requires `METRICS_TOKEN` (constant-time compare);
  - Bull Board at `/api/admin/queues` is only for user ids in `ADMIN_USER_IDS`: a signed-in admin
    gets a 15-minute HttpOnly cookie;
  - both are off when the variables are unset.
- **Error tracking:** optional Sentry (`SENTRY_DSN`), off by default. `beforeSend` drops request
  data and every user field except the id, and scrubs the rest.

## 3. Verified safe in the review

Each item was traced in code; tests named where they exist.

| Area | Result |
|---|---|
| Authorization / IDOR | Every Prisma query on a user-owned model filters by `userId`; a static guard test fails otherwise. Integration specs read and write across users and expect 404 |
| SQL injection | Raw SQL only through tagged `$queryRaw` templates; no `$queryRawUnsafe` or `$executeRawUnsafe` anywhere |
| OAuth `state` / PKCE | HMAC-signed, user-bound, single-use (Redis `GETDEL`), 10 minutes, on every provider; PKCE where the provider supports it (GitHub, GitLab, Linear) |
| SSRF | Provider base URLs are fixed or come from operator configuration (self-managed GitLab instances in env); users cannot supply a host; webhook payloads never supply URLs that are fetched |
| Crypto | AES-256-GCM with a random IV per token and AAD bound to the integration; keys versioned; HMAC and token compares use `timingSafeEqual` |
| Exports | `GET /me/export` returns only the caller's rows and never tokens; rate-limited 3/day |
| Email | User content HTML-escaped in templates; CR/LF in recipients and header names or values rejected (`email.spec.ts`) |
| Dev login | Web route only, 404 when `NODE_ENV=production` (E2E against `next start`); no API endpoint |
| Account deletion | Revokes provider tokens, deletes every row, purges queued jobs and cached metrics (int spec checks every user-data model) |
| Secrets in production | Boot fails on `.env.example` values for `TOKEN_ENCRYPTION_KEYS`, `OAUTH_STATE_SECRET`, `UNSUBSCRIBE_TOKEN_SECRET` (API) and `BETTER_AUTH_SECRET` (web) |
| Logs | Request bodies are not logged; header allow-list (SEC-20); log grep test above |

## 4. Dependencies and secrets

**`npm audit --omit=dev --audit-level=high`:** 0 vulnerabilities in the root, `apps/api` and
`apps/web`.
- Before: `npm audit fix` raised cross-spawn 7.0.6 → 7.1.2 (critical, reached through the Prisma
  CLI) and terser 5.51.2 → 5.51.4 (moderate).
- The full tree, dev tools included, has 19 moderate advisories: `glob` ≤ 14.0.5 through Jest 30
  and `@nestjs/cli`. The fix needs breaking majors of those tools. **Accepted:** dev-only and not
  in any image.
- CI gates production audits (`quality` job).

**Dependabot** (`.github/dependabot.yml`):
- npm at the root, weekly on Monday; production and development minor/patch updates grouped
  separately;
- GitHub Actions;
- Docker base images of `apps/api` and `apps/web`.

**gitleaks 8.30.1 over the full history** (`--log-opts=--all`, 105 commits): 3 findings, all false
positives:
- an example URL in a test;
- a fixture unsubscribe token signed with the public `.env.example` secret, which production
  refuses (verified by recomputing the HMAC);
- the integration-test secret.

They are fingerprinted in `.gitleaksignore` with reasons. The rescan is clean, so no rotation was
needed. The working tree, untracked files included, shows only library strings inside `.next`.
CI job **`secrets`** runs the pinned `zricethezav/gitleaks:v8.30.1` image over the full history
on every PR.

## 5. Open or accepted

| ID | Sev | Status | Rationale |
|---|---|---|---|
| SEC-14 | 🟡 | Open → P15 | Images run as root and ship dev dependencies; fixed with the deploy work (non-root user, `npm ci --omit=dev`, Next standalone) |
| SEC-19 | ⚪ | Accepted | One deployment-wide webhook secret per provider (GitLab/Jira/Linear). A holder can only trigger incremental syncs of matching integrations: no data is returned or written from the payload. Mitigated by the per-IP signature cap and per-integration coalescing above. Per-integration secrets → v2.1 |
| — | — | Accepted | 19 moderate dev-only `glob` advisories (above) |
| AI-10 | — | P15 | Live eval, prompt-injection persona included, needs a real Anthropic key |

## 6. For P15 (deploy)

- Set every production secret from a secret manager. A missing required secret, or one of the
  example values above, fails at boot.
- Set `TRUST_PROXY_HOPS` to the number of proxies in front of the API.
- Serve over HTTPS so HSTS is sent.
- Set `METRICS_TOKEN` and `ADMIN_USER_IDS` only on hosts where the ops surfaces should exist.
- Register the real provider apps with the minimum scopes listed in docs/SETUP_OAUTH.md, and
  set webhook secrets of ≥ 20 random characters.
- Rotate the token encryption key and the auth signing key once after launch to prove the
  runbooks on production infrastructure.

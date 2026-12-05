# Security policy

## Reporting a vulnerability

**Please do not open a public issue, pull request or discussion for a security problem.**

Report it privately through GitHub: repository → **Security** → **Report a vulnerability**
(private vulnerability reporting). If that button is missing, contact the maintainers through the
security contact listed on the repository profile and ask for a private channel; do not include
details until you have one.

Please include: what is affected (URL, endpoint, component, version — the footer shows it), how to
reproduce it, the impact you expect, and whether you have shared it with anyone else.

What to expect:

| Step | Target |
| --- | --- |
| Acknowledgement | 3 working days |
| First assessment (severity, affected versions) | 7 working days |
| Fix or mitigation for critical and high severity | 30 days |
| Public advisory and credit (if you want it) | When a fixed release is available |

Good-faith research is welcome. Stay within your own accounts and data, do not run denial-of-service
or high-volume automated scans against hosted instances, do not access or change other people's
data, and give us reasonable time to fix before disclosure.

## Supported versions

| Version | Supported |
| --- | --- |
| 2.0.x | Yes |
| < 2.0 (v0.1) | No: upgrade (`docs/DEPLOYMENT.md` → Upgrading from v0.1) |

## Security model (summary)

The v2.0 security review, its fixes and the verified-safe areas are in
[`docs/v2/qa/SECURITY_REPORT.md`](v2/qa/SECURITY_REPORT.md).

- **Authentication:** Better Auth sessions in the web app; the API accepts only 15-minute EdDSA
  JWTs verified against the web app's JWKS (issuer, audience, signature). No cookies on the API.
- **Authorization:** every query is scoped to the authenticated user; a test fails the build on an
  unscoped query. Admin surfaces (metrics, queue dashboard) are off unless configured.
- **Provider access:** read-only scopes (`SETUP_OAUTH.md`). Tokens are AES-256-GCM encrypted with
  versioned keys and associated data bound to the integration, refreshed under a row lock, never
  logged, exported or returned by the API.
- **OAuth flows:** HMAC-signed, single-use, 10-minute `state`; PKCE where supported. Account linking
  requires a verified email on both sides; legacy v0.1 accounts link only after an operator check.
- **Webhooks:** signature or token checked over the raw body (timing-safe), deduplicated by
  delivery id, per-IP cap on invalid signatures, bursts coalesced.
- **Web:** nonce-based CSP with `'strict-dynamic'`, `frame-ancestors 'none'`, HSTS in production,
  `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, COOP.
  The API uses helmet and a strict CORS allow-list.
- **Abuse:** rate limits on every route class (`API.md`), body size limits, AI quotas.
- **Secrets:** production refuses to start with the `.env.example` values or with missing required
  secrets; webhook secrets must be at least 20 characters.
- **Logs and errors:** allow-listed request headers only, no bodies or query strings; error reports
  scrubbed of tokens, emails, headers and bodies (tested).
- **Containers:** multi-stage images, non-root `node` user, no npm in the API runtime image, base
  images pinned by digest, migrations as a separate release step.
- **Supply chain:** exact dependency pins, `npm audit` in CI (no high/critical production
  findings), gitleaks over the full history, Dependabot for npm, Actions and base images, SBOM and
  provenance on release images.

## Secrets and rotation

Generate secrets with the commands in `.env.example` and keep them only in the platform's secret
store (`DEPLOYMENT.md` → Variables per platform).

| Secret | Rotate | Effect |
| --- | --- | --- |
| `BETTER_AUTH_SECRET` | After a suspected leak | Also encrypts the JWT signing keys: after changing it, `DELETE FROM jwks;` so a new key pair is generated; everyone signs in again |
| `TOKEN_ENCRYPTION_KEYS` | Yearly, or after a suspected leak | Zero-downtime: [`docs/runbooks/token-key-rotation.md`](runbooks/token-key-rotation.md) |
| `OAUTH_STATE_SECRET` | After a suspected leak | Connect flows in progress fail and are retried |
| `UNSUBSCRIBE_TOKEN_SECRET` | After a suspected leak | Unsubscribe links in emails already sent stop working |
| Webhook secrets | After a suspected leak | Change on the provider and in the platform together; deliveries signed with the old secret are rejected |
| OAuth client secrets, GitHub App private key | Yearly, or when someone with access leaves | Create the new one on the provider, deploy, then revoke the old one |
| `METRICS_TOKEN` | Yearly, or when someone with access leaves | Update the Prometheus secret file at the same time |
| `ANTHROPIC_API_KEY`, `RESEND_API_KEY`, database and Redis passwords | Yearly, or after a suspected leak | Update the platform store and redeploy |

JWT signing keys rotate automatically every 90 days with a 1-day grace period.

## Privacy

What DevImpact stores and how users control it: [`PRIVACY.md`](PRIVACY.md), also shown in the app
at `/privacy`.

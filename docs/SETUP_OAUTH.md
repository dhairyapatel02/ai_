# OAuth and provider setup

DevImpact uses **six registrations**. None is needed to run the app locally on demo data (use the
dev login). Register each one **once per environment** (development, staging, production), because
the callback URLs contain the environment's domain.

| # | Registration | Purpose | Required? |
| --- | --- | --- | --- |
| 1 | GitHub **OAuth App** | Sign in with GitHub (identity only) | One of 1–2 for sign-in in production |
| 2 | Google OAuth client | Sign in with Google (identity only) | One of 1–2 for sign-in in production |
| 3 | GitHub **App** | Data source: read-only pull requests, reviews, commits | For the GitHub integration |
| 4 | GitLab OAuth application | Data source: merge requests, reviews, commits | Optional |
| 5 | Atlassian OAuth 2.0 (3LO) app | Data source: Jira Cloud issues assigned to you | Optional |
| 6 | Linear OAuth application | Data source: Linear issues assigned to you | Optional |

Sign-in and the GitHub data source are **two separate GitHub registrations** on purpose
(ADR-0003, ADR-0004): sign-in needs identity scopes only, and the data source is a GitHub App with
fine-grained, read-only, per-repository permissions that the user chooses on GitHub.

## Callback URLs

Replace `WEB` with the environment's web origin and `API` with its API origin.

| Environment | `WEB` | `API` |
| --- | --- | --- |
| Development | `http://localhost:3000` | `http://localhost:4000` |
| Staging | `https://staging.devimpact.example.com` | `https://api.staging.devimpact.example.com` |
| Production | `https://devimpact.example.com` | `https://api.devimpact.example.com` |

(The `example.com` domains are placeholders until the real domains are chosen; see
`docs/DEPLOYMENT.md`.)

| Registration | Callback / redirect URL | Webhook URL |
| --- | --- | --- |
| GitHub OAuth App | `WEB/api/auth/callback/github` | — |
| Google OAuth client | `WEB/api/auth/callback/google` | — |
| GitHub App | `WEB/integrations/github/callback` (also the Setup URL) | `API/api/webhooks/github` |
| GitLab | `WEB/integrations/gitlab/callback` | `API/api/webhooks/gitlab` |
| Jira (Atlassian) | `WEB/integrations/jira/callback` | `API/api/webhooks/jira` |
| Linear | `WEB/integrations/linear/callback` | `API/api/webhooks/linear` |

The code builds these from the first origin in `WEB_URL` (`apps/web/src/lib/auth.ts`,
`apps/api/src/integrations/integrations.service.ts`, `apps/api/src/providers/*/`). A mismatch
fails with the provider's "redirect_uri mismatch" error.

## 1. Sign in with GitHub (OAuth App)

1. GitHub → Settings → Developer settings → **OAuth Apps** → **New OAuth App** (create it under the
   organization that operates DevImpact for staging and production).
2. Homepage URL: `WEB`. Authorization callback URL: `WEB/api/auth/callback/github`.
3. Copy the client ID and generate a client secret.
4. Set `GITHUB_SIGNIN_CLIENT_ID` and `GITHUB_SIGNIN_CLIENT_SECRET` on the **web** app.

Scopes requested: `read:user user:email` (identity only; nothing about repositories).

## 2. Sign in with Google

1. Google Cloud Console → APIs & Services → **OAuth consent screen**: External, app name
   "DevImpact", support email, the privacy notice URL `WEB/privacy`, scopes `openid`, `email`,
   `profile` (non-sensitive, so no Google verification review is needed).
2. Credentials → **Create credentials → OAuth client ID** → Web application.
3. Authorized JavaScript origin: `WEB`. Authorized redirect URI: `WEB/api/auth/callback/google`.
4. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` on the **web** app.

Accounts with the same verified email are linked (GitHub ↔ Google). Legacy v0.1 accounts need an
operator step before they link (`docs/OPERATIONS.md` → Legacy v0.1 users).

## 3. GitHub App (data source)

1. GitHub → Settings → Developer settings → **GitHub Apps** → **New GitHub App**.
2. **Identifying and authorizing users**
   - Callback URL: `WEB/integrations/github/callback`.
   - Check **Expire user authorization tokens**.
   - Check **Request user authorization (OAuth) during installation**.
3. **Post installation**: Setup URL `WEB/integrations/github/callback`, check **Redirect on update**.
4. **Webhook**: active; URL `API/api/webhooks/github`; secret from `openssl rand -hex 32` →
   `GITHUB_WEBHOOK_SECRET` (at least 20 characters; production refuses to start without it once the
   App is configured). Locally, forward deliveries (`docs/CONTRIBUTING.md` → Webhooks locally).
5. **Repository permissions — all read-only, nothing else:** Metadata, Contents, Pull requests.
   No account or organization permissions, no write access.
6. **Subscribe to events:** Pull request, Pull request review, Push. (`installation`,
   `installation_repositories` and `github_app_authorization` are always delivered.)
7. Where can it be installed: **Any account**.
8. After creating it, set on the **API and worker**:
   - `GITHUB_APP_ID` — the App ID.
   - `GITHUB_APP_SLUG` — from the public URL `github.com/apps/<slug>`.
   - `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET` — Client ID and a new client secret.
   - `GITHUB_APP_PRIVATE_KEY` — generate a private key (PEM as-is, with `\n` escapes, or base64), or
     mount the file and set `GITHUB_APP_PRIVATE_KEY_FILE`.

Users connect it from **Settings → Integrations → Connect** (or onboarding). The `state` parameter
is HMAC-signed with `OAUTH_STATE_SECRET`, single-use and valid for 10 minutes; tokens are stored
AES-256-GCM encrypted (`TOKEN_ENCRYPTION_KEYS`).

## 4. GitLab (gitlab.com or self-managed)

1. GitLab → your user or group → **Applications** (Admin → Applications for an instance-wide app).
2. Redirect URI: `WEB/integrations/gitlab/callback`. Confidential: yes.
3. Scopes: **`read_api` and `read_user`** only. (PKCE S256 is used as well.)
4. Set on the API and worker: `GITLAB_CLIENT_ID`, `GITLAB_CLIENT_SECRET`, and `GITLAB_URL`
   (`https://gitlab.com` or one self-managed origin, no path).
5. More than one instance: list them in `GITLAB_INSTANCES_JSON`
   (`[{"url":"https://gitlab.example.com","clientId":"…","clientSecret":"…","label":"…"}]`). Origins
   that are not configured are refused (SSRF guard).
6. Webhook (optional; a daily sync runs regardless): project or group → Webhooks → URL
   `API/api/webhooks/gitlab`, secret token = `GITLAB_WEBHOOK_SECRET`, triggers: merge request
   events, comments, push events.

## 5. Jira Cloud (Atlassian OAuth 2.0 3LO)

1. developer.atlassian.com → **Developer console → Create → OAuth 2.0 integration**.
2. Permissions → Jira API → add **`read:jira-work`** and **`read:jira-user`** (classic scopes).
   `offline_access` is requested at authorization time for refresh tokens.
3. Authorization → Callback URL: `WEB/integrations/jira/callback`.
4. Settings → copy the client ID and secret → `JIRA_CLIENT_ID`, `JIRA_CLIENT_SECRET` (API and
   worker). Atlassian has no PKCE; the signed single-use state and the client secret protect the
   exchange.
5. Distribution: switch to **Sharing** so people outside your Atlassian organization can connect.
6. Webhook (optional): Jira admin → System → WebHooks → URL `API/api/webhooks/jira`, secret =
   `JIRA_WEBHOOK_SECRET`, events: issue created, updated, deleted.

## 6. Linear

1. Linear → Settings → API → **OAuth applications → New**.
2. Callback URL: `WEB/integrations/linear/callback`. Scope requested: **`read`** (PKCE S256).
3. Set `LINEAR_CLIENT_ID`, `LINEAR_CLIENT_SECRET` (API and worker).
4. Webhook (optional): enable webhooks on the application, URL `API/api/webhooks/linear`, resource
   **Issues**; copy the signing secret → `LINEAR_WEBHOOK_SECRET`.

## Checklist per environment

- [ ] Callback URLs use this environment's origins (no `localhost` in staging or production).
- [ ] Secrets are stored only in the platform's secret store (Vercel / Render environment
      variables, or the self-hosted `.env` with mode 600) — never in the repository or chat.
- [ ] Every webhook secret is at least 20 characters and differs per provider.
- [ ] Sign in with each configured provider, then connect each configured source and run **Sync
      now** (`docs/DEPLOYMENT.md` → First deploy).
- [ ] Rotate a client secret on the provider and in the platform store together.

Local development without any account: `npm run providers:mock --workspace=apps/api` serves fake
GitLab / Atlassian / Linear endpoints (ports 4021–4025), and E2E tests intercept the GitHub round
trip in the browser.

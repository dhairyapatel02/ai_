# DevImpact privacy notice (draft)

> **Draft for legal review (P15).** Written in P14 from what the v2.0 code actually does. The
> operator's legal name, contact address, hosting provider, email provider and data-processing
> agreements are filled in at launch (P15). Where this draft and the code disagree, the code is
> the bug: report it.

DevImpact turns your engineering activity (pull requests, reviews, commits and issues) into
metrics and written documents such as a résumé, an appraisal or a promotion case. This notice says
what we collect, why, where it goes, how long we keep it and how you control it.

## What we collect

**Your account**

| Data | Source | Why |
|---|---|---|
| Email, display name, avatar URL | GitHub or Google sign-in | Sign-in, the account page, emails you opted into |
| Session records (expiry, IP address and user agent as stored by the sign-in library) | Your browser | Keeping you signed in; revoking sessions |
| Settings (time zone, role, career level, notification and digest preferences, privacy toggles) | You | Personalising periods, documents and emails |

**Your work activity — only from sources you connect, only what you authored, reviewed or were
assigned**

| Source | What we store |
|---|---|
| GitHub (read-only GitHub App; you choose the repositories on GitHub) | Repositories you contributed to (name, owner, URL, default branch); your pull requests (title, description, URL, labels, branches, state, timestamps, line counts); reviews **you** wrote (state, time, whether it had a comment, comment count — **not** the review text); your commits (SHA, message, branch, line counts) |
| GitLab | The same for merge requests, your reviews and your commits |
| Jira Cloud, Linear | Issues you created or were assigned (key, title, URL, labels, status, project, cycle, timestamps) |

We do **not** store other people's review comments, the descriptions of pull requests you only
reviewed, source code or diffs. You can exclude any repository; excluded data stops counting in
metrics and is never sent to the AI.

**What DevImpact computes or you create:** metric snapshots, impact scores, achievements, goals,
generated documents and their versions, and AI usage records (model, token counts, cost estimate,
latency and status — **not** the prompt or the answer text).

**Integration tokens** issued by the providers are encrypted (AES-256-GCM, bound to the
integration) and decrypted only at the moment a sync calls the provider. They are never shown to
you, logged, exported or sent anywhere else.

## How we use it

- To compute your metrics and impact score (methodology published in the app and in
  `docs/v2/blueprint/KPI_METHODOLOGY.md`).
- To generate documents **when you ask for one** (see "AI processing").
- To send the emails you chose: the weekly digest (opt-in, one-click unsubscribe in every email)
  and notifications (sync problems, document ready).
- To keep the service running: error reports and aggregate operational metrics.

We do not sell data, show ads, build profiles for anyone but you, or use your data to train AI
models. v2.0 has **no product analytics and no third-party trackers**.

## AI processing

When you generate a document or use a quick action, DevImpact sends the evidence for that request
to Anthropic's Claude API: titles and descriptions of your pull requests and issues, commit
messages, repository names, and your metrics for the period. With **"Redact private repository
names in AI output"** on (Settings → Privacy & data), private repository names are replaced before
anything is sent. Nothing is sent to Anthropic without a request from you, and excluded
repositories are never sent. Anthropic processes these requests under its commercial API terms
[link and data-retention specifics to be confirmed in legal review].

## Where it goes (sub-processors)

| Sub-processor | Purpose | Data |
|---|---|---|
| Hosting provider [P15] | Runs the app and database (encrypted at rest, encrypted backups) | Everything above |
| GitHub, GitLab, Atlassian (Jira), Linear | The sources **you** connect; we only read | Your OAuth tokens are used to call them |
| Anthropic | AI document generation, on request | The evidence of that request |
| Email provider [P15] | Sending digest and notification emails | Your email address and the email content |
| Error tracking (Sentry-compatible) [optional, operator's choice] | Crash reports | Stack traces and the request route; scrubbed of tokens, emails, headers, bodies and query strings |

## How long we keep it

| Data | Kept |
|---|---|
| Your account, activity, metrics, documents | Until you delete them or your account |
| Sync run history | 90 days, at most 200 runs per integration |
| Webhook delivery records | 14 days |
| Sessions | Until expiry + 7 days |
| Scores from older scoring versions | 13 months |
| Document versions | The last 50 per document (+ the current one) |
| AI usage records | 13 months |
| Digest delivery records | 12 months |
| Backups | 7 daily + 4 weekly: deleted data disappears from backups within 4 weeks |

## Your controls

| You want to | Where | What happens |
|---|---|---|
| See everything we hold | Settings → Privacy & data → **Export** (`GET /api/me/export`, 3 per day) | A JSON file with every table above that holds your data; tokens are never included |
| Stop counting a repository | Settings → Integrations → Repositories | Metrics recompute in about a minute; excluded data is never sent to the AI |
| Disconnect a source | Settings → Integrations → Disconnect | Tokens are revoked (where the provider allows) and deleted; optionally all its activity is purged too |
| Delete your account | Settings → Privacy & data → **Delete account** (`DELETE /api/me`, confirm with your email) | Tokens are revoked and every row is deleted at once; queued jobs and cached data are purged; backups age out within 4 weeks |
| Stop emails | The **Unsubscribe** link in any email (one click, no sign-in) or Settings → Notifications | Takes effect immediately |
| Correct your data | Your sources are the record: fix it there and the next sync updates DevImpact; profile fields are editable in Settings | |

## Cookies and local storage

- A session cookie from the sign-in library (HttpOnly, Secure, SameSite=Lax) — required to stay
  signed in.
- A short-lived sign-in state cookie during GitHub/Google sign-in and provider connection.
- Your light/dark theme choice in the browser's local storage.
- Operators only: a 15-minute cookie for the queue dashboard.

No advertising, analytics or cross-site tracking cookies.

## Security

Read-only provider permissions; encrypted tokens with key rotation; per-user data isolation
enforced in every query and tested; HTTPS only, strict Content-Security-Policy and security
headers; rate limits on every endpoint; secrets and personal data kept out of logs and error
reports. Details: `docs/v2/qa/SECURITY_REPORT.md`.

## Contact

[Operator name, address, privacy contact and response time for data requests — P15, legal
review.]

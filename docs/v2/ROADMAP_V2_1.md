# DevImpact v2.1 roadmap

Work deliberately left out of v2.0.0 (P15, 2026-12). Each item names its source: an
[`ISSUES.md`](audit/ISSUES.md) row, a plan amendment (P03) or a P15 decision. Nothing here is
started. Order within a theme is a suggestion; the owner prioritises.

GitLab, Jira and Linear (originally Phase 13) shipped in v2.0 (D-029); only their follow-ups are
listed here, under Integrations.

## Product

| Item | Source | Scope |
| --- | --- | --- |
| Manager and team views | P03 amendment, ADR-0014 (v2.1) | Teams, invitations, consented sharing of a member's KPIs and documents with a manager; per-team aggregates without rankings. Needs the TEAM plan, a permission model and a user-scope test for shared reads |
| Stripe billing | P03 amendment, D-014 | Checkout + customer portal for PRO/TEAM, webhooks → `Subscription`, plan from Stripe instead of `plan:set`; tax and invoices. Entitlements already centralised in `entitlements.ts` |
| Share links | P03 amendment | Read-only, expiring, revocable links to one document version (no account needed), access log, no evidence beyond what the document cites |
| In-app notifications + monthly digest | P03 amendment | Notification centre (sync problems, document ready, goal reached), monthly digest variant of the weekly email |
| Consented product analytics | D-031 | Opt-in, first-party, aggregate events only; privacy notice and settings toggle; no third-party trackers |
| Goals in appraisals | GAP-19 | Appraisal prompt v3 takes the user's goals for "Next goals"; re-record live evals |
| Section-scoped regenerate | AI-12 | Per-section prompts so regenerating one section costs one section, not a full generation and quota unit |
| Durable "Delete → Undo" | GAP-17 | Server soft-delete (`deletedAt`) + purge job instead of the client-side 7 s timer |
| "Evidence removed" chip | GAP-20 | Keep a denormalised evidence reference on achievements so purged links show as removed instead of disappearing |
| Live sync progress (SSE) | GAP-11 | `GET /sync/stream` per API_CONTRACT_V2 §8; polling stays as fallback |
| Name the organization when approval is pending | GAP-12 | Only if GitHub starts sending the organization with `setupAction=request` |

## Integrations

| Item | Source | Scope |
| --- | --- | --- |
| GitLab MR sizes | GAP-22 | Read line counts per authored MR (`/diffs` or `changes_count`) within the request budget, so small-PR ratio covers GitLab work |
| Jira sprints, long changelogs, dynamic webhooks | GAP-23 | Capture the sprint as `cycleName`, page the changelog for `startedAt`, register OAuth dynamic webhooks instead of an admin secret |
| Cross-provider PR dedup | GAP-24 | Match mirrored PR ↔ MR by head SHA + title when both providers are connected |
| Per-integration webhook secrets | SEC-19 | One secret per connection for GitLab / Jira / Linear (generated at connect, shown once) instead of one deployment-wide secret |
| Issue metrics in the impact score | P13 follow-up (D-029) | Decide whether and how `issues_completed` / issue cycle time enter `impact@2.1.0`; until then they stay informational |
| OAuth-App fallback for GitHub | ADR-0004 | Evaluate a classic OAuth App data source for organizations that block GitHub App installs |

## Metrics

| Item | Source | Scope |
| --- | --- | --- |
| Anchor recalibration `impact@2.1.0` | ADR-0008 | Recalibrate the reference anchors with anonymised production distributions after 3 months; new score version, old scores kept |

## Performance

| Item | Source | Scope |
| --- | --- | --- |
| Mobile Lighthouse | PERF-08 | Cut hydration cost and paint the LCP element before the token fetch (server-render the page header, preconnect to the API, fewer client modules) |
| Shared package as ESM everywhere | PERF-07 | Publish `@devimpact/shared` as ESM so Vitest and the API stop resolving the CJS `dist/` |
| Web DB pool on serverless | P15 (ADR-0015) | Size the `pg` pool per Vercel function (`max` 1–2) or put PgBouncer / Render connection pooling in front, so bursts stay under the `devimpact_web` limit of 40 |

## Platform and operations

| Item | Source | Scope |
| --- | --- | --- |
| Full-stack PR previews | P15 (ADR-0015) | Better Auth OAuth proxy plugin + a preview-origin pattern on the staging API's CORS list, so sign-in works on Vercel preview URLs |
| Render preview environments | P15 (ADR-0015) | Per-PR API + worker with a throwaway database, if the cost is acceptable |
| Bounce and complaint webhooks | GAP-21 (rest) | Receive provider events (Resend / SES), suppress the address and turn the digest off automatically; today an operator follows `docs/OPERATIONS.md` |
| Smaller API runtime image | P15 (SEC-14) | Run migrations from a separate migrate image so the runtime image drops the Prisma CLI (~400 MB of `node_modules`) |
| Image vulnerability scan | P15 | Trivy or Grype on release images, failing on fixable critical findings |
| Base-image digest updates | P15 (OPS-14) | Confirm Dependabot bumps the digest-pinned `ARG NODE_IMAGE` defaults; switch to Renovate if it does not |
| Static egress IPs for Vercel | P15 (ADR-0015) | Narrow the Render Postgres `ipAllowList` from `0.0.0.0/0` once Vercel static IPs (or a private link) are available |

## Dependencies and debt

| Item | Source | Scope |
| --- | --- | --- |
| Deferred majors | DEBT-10 | NestJS 12, TypeScript 7, ESLint 10, octokit 5 and newer SDK majors, each with its migration notes |
| Prisma hoisting workaround | DEBT-12 | Drop the root Prisma devDependency and move to the ESM `prisma-client` generator |
| shadcn CLI | DEBT-13 | Re-run the shadcn CLI against the registry and diff against the vendored components |
| Deprecated transitive packages | OPS-16 | Clear the remaining deprecation warnings as upstream tools update |

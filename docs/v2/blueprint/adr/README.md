# Architecture Decision Records — DevImpact AI v2

Format: context, decision, options considered, trade-offs, consequences, action items
(`engineering:architecture` template). Status values: **Accepted**, **Deferred**, **Superseded**.
Each ADR corresponds to a decision in [`../../DECISIONS.md`](../../DECISIONS.md).

| ADR | Title | Decision | Status | User decision |
|---|---|---|---|---|
| [ADR-0001](ADR-0001-monorepo-and-tooling.md) | Monorepo & tooling | D-001 | Accepted | — |
| [ADR-0002](ADR-0002-runtime-and-framework-versions.md) | Runtime & framework versions | D-002 | Accepted (amended) | — |
| [ADR-0003](ADR-0003-authentication.md) | Authentication: Better Auth in web, JWT to API | D-003 | Accepted | ✅ Better Auth |
| [ADR-0004](ADR-0004-github-data-source.md) | GitHub data source: GitHub App, separate from sign-in | D-004 | Accepted | ✅ GitHub App |
| [ADR-0005](ADR-0005-token-encryption.md) | Token encryption at rest | D-005 | Accepted (amended) | — |
| [ADR-0006](ADR-0006-api-conventions.md) | API conventions | D-006 | Accepted (amended) | — |
| [ADR-0007](ADR-0007-sync-strategy.md) | Sync strategy | D-008 | Accepted (amended) | — |
| [ADR-0008](ADR-0008-metrics-engine-and-impact-score.md) | Metrics engine & deterministic impact score | D-007 | Accepted | ✅ deterministic, overall + dimensions |
| [ADR-0009](ADR-0009-ai-generation.md) | AI generation | D-009 | Accepted (amended) | — |
| [ADR-0010](ADR-0010-frontend-data-layer.md) | Frontend data layer | D-010 | Accepted (amended) | — |
| [ADR-0011](ADR-0011-testing-strategy.md) | Testing strategy | D-011 | Accepted | — |
| [ADR-0012](ADR-0012-exports.md) | Document exports | D-012 | Accepted | — |
| [ADR-0013](ADR-0013-hosting.md) | Hosting target | D-013 | **Superseded by ADR-0015** (constraints still binding) | ✅ decide in P15 |
| [ADR-0014](ADR-0014-product-scope-v2.md) | Product scope for v2.0 | D-014, D-018 | Accepted | ✅ individual only; integrations out |
| [ADR-0015](ADR-0015-hosting-vercel-render.md) | Hosting: Vercel (web) + Render (API, worker, data); Compose self-host | D-013, D-032 | Accepted | ✅ Vercel web + Render API/worker (P15) |

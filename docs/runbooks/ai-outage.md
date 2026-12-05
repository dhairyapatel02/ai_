# Runbook: AI outage, rate limits and quota

Document generation (résumé, appraisal, promotion) and quick actions call the Claude API from the
worker's `ai` queue. Models are configured only through `ANTHROPIC_MODEL_DEFAULT` (default
`claude-opus-5-5`) and `ANTHROPIC_MODEL_FAST` (default `claude-haiku-5-5`).

## How the app behaves

- **Retries:** 429, 5xx, `overloaded_error` (529) and connection errors retry inside the AI client
  (`AI_MAX_RETRIES`, default 2; exponential backoff with full jitter from `AI_RETRY_BASE_MS`) —
  only **before** any output has streamed. A failure after streaming started fails the document.
- **Timeouts:** `AI_TIMEOUT_MS` (180 s) per document attempt, `AI_QUICK_TIMEOUT_MS` (20 s) for
  quick actions.
- **User-facing:** the document shows a failed state with **Try again**; the API returns
  `503 UPSTREAM_UNAVAILABLE` for quick actions. Everything else (dashboard, KPIs, existing
  documents, exports) keeps working: AI is never on the read path.
- **No key:** without `ANTHROPIC_API_KEY`, generation returns
  `503 UPSTREAM_UNAVAILABLE { reason: 'not_configured' }`; cached documents still load.
- **Quota:** a generation counts toward the monthly plan quota only when it **succeeds**. Failures,
  cancellations, cache hits and repair calls never count, so an outage does not burn quota. Quota
  checks are atomic per user (advisory lock), so parallel requests cannot overrun it.

## Detect

- Error tracking: spike of `AiError` with kind `overloaded`, `rate_limited` or `unavailable`.
- `devimpact_queue_jobs{queue="ai",state="failed"}` rising; `waiting` growing means the provider is
  slow rather than down.
- `ai_usage` rows with `status <> 'SUCCEEDED'` in the last hour:
  ```sql
  SELECT model, status, error_code, count(*) FROM ai_usage
  WHERE created_at > now() - interval '1 hour' GROUP BY 1, 2, 3;
  ```
- Anthropic status page.

## Act

| Situation | Action |
|---|---|
| Anthropic outage (5xx / overloaded) | Nothing to change: users retry when it recovers. Optionally post a banner via the status page. Do **not** raise `AI_MAX_RETRIES` during an outage: it multiplies load and wait time. |
| Our account rate-limited (429) | Lower `AI_WORKER_CONCURRENCY` (default 4 per worker) so fewer generations run at once, then ask for a higher rate limit tier. |
| One model degraded | Point `ANTHROPIC_MODEL_DEFAULT` at another current model and restart the API and worker. Prompts carry no model-specific parameters except effort (`AI_EFFORT_*`). Record the change in DECISIONS. |
| Refusals spike | `AI_FALLBACKS_ENABLED=true` (default) lets the API fall back server-side on refusals for the default tier. Check whether a prompt version changed recently. |
| Cost spike | `ai_usage` holds tokens and cost estimates per call; the cost table is `AI_PRICES_JSON`. Lower plan limits temporarily with `ENTITLEMENTS_JSON`. |
| A user hit their quota by mistake (bug) | Quota is derived from `ai_usage.counts_toward_quota`; correct the offending rows rather than raising the plan limit for everyone. |

## Verify

- New generations complete; the `ai` queue drains (`waiting` → 0).
- AI first section < 8 s p50 (PRD target): compare `ai_usage` latency for recent primary calls.
- Error tracking quiet for 15 minutes.

# Runbook: token revocation spike

When a provider rejects an integration's token (401 after one refresh attempt, or a failed refresh),
the sync marks the integration `NEEDS_REAUTH` (`statusReason` = `<PROVIDER>_TOKEN_REVOKED`,
`<PROVIDER>_REFRESH_FAILED` or `GITHUB_APP_AUTHORIZATION_REVOKED`), **drops the unusable tokens**,
keeps every activity row, pauses its schedule, and emails the user once ("Sync problems", if they
kept that preference on). The user fixes it with **Reconnect**. One user revoking access is normal;
many at once is an incident.

## Detect

- `devimpact_integrations{status="needs_reauth"}` rising faster than usual (alert: +20 within
  1 hour, or > 5 % of active integrations).
- Worker log `Integration needs reconnection` with `reason`, grouped by provider.
- Support tickets: "DevImpact asks me to reconnect".

```sql
SELECT provider, status_reason, count(*), min(updated_at), max(updated_at)
FROM integrations WHERE status = 'NEEDS_REAUTH' AND updated_at > now() - interval '6 hours'
GROUP BY 1, 2 ORDER BY 3 DESC;
```

## Diagnose

| Pattern | Likely cause | Check |
|---|---|---|
| One provider, `REFRESH_FAILED`, all users | Our OAuth client secret changed or the OAuth app was suspended at the provider | Provider developer console; compare `<PROVIDER>_CLIENT_ID/SECRET` in the deployed env with the app. |
| One provider, `TOKEN_REVOKED`, all users | Provider-side incident or a security event that invalidated tokens | Provider status page and security advisories. |
| GitHub, `GITHUB_APP_AUTHORIZATION_REVOKED` | Users revoked the GitHub App's user authorization (it does not uninstall the app) | Usually individual; many at once may follow a GitHub notice. |
| Syncs `FAILED` with `INTERNAL` and "Unknown key version" in the log | **Not** a revocation: `TOKEN_ENCRYPTION_KEYS` lost a key still in use | Fix the env (see [token-key-rotation.md](token-key-rotation.md)); integrations stay `ACTIVE`/`ERROR` and recover by themselves. |
| Self-hosted GitLab instance only | That instance rotated its OAuth application or certificates | `GITLAB_INSTANCES_JSON` entry for that URL. |

## Act

1. **Stop the bleeding when the cause is ours** (wrong client secret, suspended app): fix the
   configuration and redeploy. Integrations already marked `NEEDS_REAUTH` have had their tokens
   dropped on purpose, so users must reconnect; nothing can restore the old tokens.
2. **Tell users.** They already got one email each (on the transition only). For a large event,
   add an in-app banner or status-page note: "Reconnect <provider> in Settings → Integrations; your
   history is kept."
3. **Provider incident:** wait for the provider's all-clear before asking users to reconnect;
   reconnecting during the incident can fail again.
4. **Never** flip `status` back to `ACTIVE` by SQL: the tokens are gone, and the next sync would fail
   immediately.

## Verify

- `needs_reauth` count stops rising; reconnects show as `active` with a successful run.
- Reconnected integrations backfill only from their last successful cursor (history was kept).

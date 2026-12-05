# Runbook: token encryption key rotation

Integration access and refresh tokens are encrypted with AES-256-GCM (ADR-0005). Each ciphertext
names its key version (`v<version>:…`) and is bound to its integration id and column (AAD), so a
ciphertext cannot be moved to another row. `TOKEN_ENCRYPTION_KEYS` lists every key that may
decrypt (`"<version>:<base64 32-byte key>,…"`); `TOKEN_ENCRYPTION_ACTIVE_KEY` names the one that
encrypts. Production refuses the `.env.example` key at startup.

**Rotate** on a schedule (yearly), when someone with access to the key leaves, or at once after a
suspected leak.

## P14 drill (2026-12-04)

Dev database with 5 integrations and 10 stored tokens on key v1:
`TOKEN_ENCRYPTION_KEYS="1:<old>,9:<new>" TOKEN_ENCRYPTION_ACTIVE_KEY=9 npm run tokens:reencrypt --workspace=apps/api`
→ "Re-encrypted 10 token(s) with key v9; 0 changed concurrently; 0 failure(s); 0 remaining on older
keys." in 1.0 s; a second run re-encrypted 0 (idempotent). The integration test
`token-rotation.int-spec.ts` covers a refresh racing the script (compare-and-set per column) and a
missing key (reported, never crashes).

## Rotate

1. **Generate** a key: `openssl rand -base64 32`. Pick the next unused version number. Store it in
   the secret manager, never in the repository.
2. **Add, then activate:** set `TOKEN_ENCRYPTION_KEYS="<old>:<oldkey>,<new>:<newkey>"` and
   `TOKEN_ENCRYPTION_ACTIVE_KEY=<new>` on the API **and** the worker. Deploy both. New and refreshed
   tokens now use the new key; old ones still decrypt.
3. **Re-encrypt** everything still on older keys (safe while workers run):
   ```bash
   npm run tokens:reencrypt --workspace=apps/api
   ```
   In production, run the compiled copy inside the API image, which already has the new env:
   Render → `devimpact-worker` → Shell → `node dist/cli/reencrypt-tokens.js`; self-hosted →
   `docker compose -f docker-compose.prod.yml run --rm --no-deps worker node dist/cli/reencrypt-tokens.js`.
   It prints counts only (never token values). Re-run until it reports **0 remaining on older
   keys**. A non-zero "failure(s)" means a ciphertext names a version missing from the list: find
   it before going on.
4. **Remove the old key** from `TOKEN_ENCRYPTION_KEYS` and deploy again.
5. **Backups:** dumps taken before step 3 still need the old key. Keep it in the secret manager
   (not in the running env) until those backups expire (the backup window in `docs/PRIVACY.md`).

## After a suspected leak

Rotating the encryption key protects stored ciphertexts from a key that leaked. If the **database**
leaked too, assume the tokens are exposed and revoke them at the providers: for the GitHub App,
"Revoke all user tokens" in its settings and regenerate its private key; for GitLab, Jira and
Linear, rotate the OAuth client secret (a stolen refresh token is useless without it) and revoke
tokens where the provider allows it. Then follow
[token-revocation-spike.md](token-revocation-spike.md) for the reconnect wave.

## Verify

- `tokens:reencrypt` reports 0 remaining; the API and worker start with only the new key.
- Syncs succeed (no "Unknown key version" errors in the worker log).

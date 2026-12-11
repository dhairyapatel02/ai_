-- Least-privilege Postgres role for the web app (Better Auth) on the managed setup (ADR-0015).
--
-- On Vercel the web app reaches Render Postgres over the public internet (TLS). It only needs the
-- Better Auth tables plus one insert into user_settings (apps/web/src/lib/auth.ts), so it connects
-- as `devimpact_web` instead of the owner role: a leaked web DATABASE_URL cannot read activity,
-- documents or provider tokens.
--
-- Run once as the database owner after the first `migrate`, and again after a migration that adds
-- a table the web app uses (none in v2.0):
--   psql "$OWNER_DATABASE_URL" -v web_password="'<generated password>'" -f deploy/sql/web-role.sql
-- Generate the password with: openssl rand -hex 32
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'devimpact_web') THEN
    CREATE ROLE devimpact_web LOGIN;
  END IF;
END
$$;
ALTER ROLE devimpact_web WITH LOGIN PASSWORD :web_password CONNECTION LIMIT 40;

GRANT USAGE ON SCHEMA public TO devimpact_web;
GRANT SELECT, INSERT, UPDATE ON users TO devimpact_web;
GRANT SELECT, INSERT, UPDATE, DELETE ON sessions, accounts, verifications, jwks TO devimpact_web;
-- upsert (INSERT … ON CONFLICT DO UPDATE) needs UPDATE as well.
GRANT SELECT, INSERT, UPDATE ON user_settings TO devimpact_web;
-- Better Auth reads plan/onboarding fields through `users`; nothing else is granted.

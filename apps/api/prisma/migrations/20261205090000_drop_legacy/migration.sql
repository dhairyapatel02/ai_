-- P15-1 drop_legacy (DATA_MODEL_V2 §5).
-- v0.1 LLM-generated impact scores (AI-01) were renamed to impact_scores_legacy by P07-1 and never
-- shown. They are dropped here; they are not part of the v2 data export any more.
--
-- The IntegrationMechanism value OAUTH_APP is kept on purpose (D-032): an upgraded v0.1 install can
-- still hold OAUTH_APP integrations (NEEDS_REAUTH, no tokens) until their owner reconnects, which
-- upgrades the row in place to GITHUB_APP. Dropping the value would fail on those rows.
DROP TABLE IF EXISTS "impact_scores_legacy";

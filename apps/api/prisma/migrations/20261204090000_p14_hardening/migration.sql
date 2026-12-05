-- P14: index for the hourly digest fan-out (opted-in users whose digest day is today somewhere).
CREATE INDEX "user_settings_digest_enabled_digest_day_of_week_idx" ON "user_settings"("digest_enabled", "digest_day_of_week");

/** Housekeeping queue (ARCHITECTURE_V2 §2): retention (OPS-18). Concurrency 1. */
export const MAINTENANCE_QUEUE = 'maintenance';

export const MAINTENANCE_JOBS = {
  retention: 'maintenance.retention',
} as const;

/** Repeatable job id: daily at 03:17 UTC (off the hour, after the nightly metrics job). */
export const RETENTION_SCHEDULER_ID = 'maintenance-retention-daily';
export const RETENTION_CRON = '17 3 * * *';

import { SCORE_VERSION } from '@devimpact/shared';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { PrismaService } from '../prisma/prisma.service';

import type { Env } from '../config/env';

/** Rows removed per table by one retention run. */
export interface RetentionResult {
  syncRuns: number;
  webhookDeliveries: number;
  sessions: number;
  verifications: number;
  oldScores: number;
  documentVersions: number;
  aiUsage: number;
  digestDeliveries: number;
}

/** Most versions kept per document (DATA_MODEL_V2 §6). The current version is always kept. */
export const DOCUMENT_VERSIONS_KEPT = 50;
const DAY_MS = 86_400_000;

function monthsAgo(now: Date, months: number): Date {
  const d = new Date(now);
  d.setUTCMonth(d.getUTCMonth() - months);
  return d;
}

/**
 * Data retention (OPS-18, DATA_MODEL_V2 §6), run daily by the `maintenance` queue:
 *
 * | Data | Kept |
 * |---|---|
 * | SyncRun | 90 days and at most 200 per integration — never active runs, never the latest successful run |
 * | WebhookDelivery | 14 days |
 * | Session / Verification | until expiry + 7 days |
 * | ImpactScore of older score versions | 13 months |
 * | DocumentVersion | last 50 per document (+ the current one) |
 * | AiUsage | 13 months (quota counts only the current month) |
 * | DigestDelivery | 12 months |
 *
 * Every window is configurable (`RETENTION_*`). Deletes are set-based and idempotent; the job
 * logs counts only. Backups (7 daily + 4 weekly) are the hosting provider's job (runbook).
 */
@Injectable()
export class RetentionService {
  private readonly logger = new Logger(RetentionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async run(now = new Date()): Promise<RetentionResult> {
    const cfg = <K extends keyof Env>(key: K) => this.config.get(key, { infer: true });
    const days = (n: number) => new Date(now.getTime() - n * DAY_MS);

    // user-scope: maintenance job over all users, by design (every query below).
    const syncRunsByAge = await this.prisma.$executeRaw`
      DELETE FROM "sync_runs" r
      WHERE r.finished_at IS NOT NULL
        AND r.finished_at < ${days(cfg('RETENTION_SYNC_RUNS_DAYS'))}
        AND r.id NOT IN (
          SELECT DISTINCT ON (integration_id) id FROM "sync_runs"
          WHERE status = 'SUCCEEDED'
          ORDER BY integration_id, finished_at DESC
        )`;
    const syncRunsByCount = await this.prisma.$executeRaw`
      DELETE FROM "sync_runs" r
      USING (
        SELECT id, row_number() OVER (PARTITION BY integration_id ORDER BY queued_at DESC) AS n
        FROM "sync_runs"
      ) ranked
      WHERE r.id = ranked.id
        AND ranked.n > ${cfg('RETENTION_SYNC_RUNS_PER_INTEGRATION')}
        AND r.finished_at IS NOT NULL
        AND r.id NOT IN (
          SELECT DISTINCT ON (integration_id) id FROM "sync_runs"
          WHERE status = 'SUCCEEDED'
          ORDER BY integration_id, finished_at DESC
        )`;
    // user-scope: retention over all users, by design.
    const webhookDeliveries = await this.prisma.webhookDelivery.deleteMany({
      where: { receivedAt: { lt: days(cfg('RETENTION_WEBHOOK_DELIVERIES_DAYS')) } },
    });
    const grace = days(cfg('RETENTION_SESSIONS_GRACE_DAYS'));
    // user-scope: retention over all users, by design.
    const sessions = await this.prisma.session.deleteMany({ where: { expiresAt: { lt: grace } } });
    // user-scope: retention over all users, by design.
    const verifications = await this.prisma.verification.deleteMany({
      where: { expiresAt: { lt: grace } },
    });
    // user-scope: retention over all users, by design.
    const oldScores = await this.prisma.impactScore.deleteMany({
      where: {
        scoreVersion: { not: SCORE_VERSION },
        computedAt: { lt: monthsAgo(now, cfg('RETENTION_OLD_SCORES_MONTHS')) },
      },
    });
    const documentVersions = await this.prisma.$executeRaw`
      DELETE FROM "document_versions" v
      USING (
        SELECT dv.id, dv.version, d.current_version,
               row_number() OVER (PARTITION BY dv.document_id ORDER BY dv.version DESC) AS n
        FROM "document_versions" dv
        JOIN "generated_documents" d ON d.id = dv.document_id
      ) ranked
      WHERE v.id = ranked.id
        AND ranked.n > ${DOCUMENT_VERSIONS_KEPT}
        AND ranked.version <> ranked.current_version`;
    // user-scope: retention over all users, by design.
    const aiUsage = await this.prisma.aiUsage.deleteMany({
      where: { createdAt: { lt: monthsAgo(now, cfg('RETENTION_AI_USAGE_MONTHS')) } },
    });
    // user-scope: retention over all users, by design.
    const digestDeliveries = await this.prisma.digestDelivery.deleteMany({
      where: { sentAt: { lt: days(cfg('RETENTION_DIGEST_DELIVERIES_DAYS')) } },
    });

    const result: RetentionResult = {
      syncRuns: syncRunsByAge + syncRunsByCount,
      webhookDeliveries: webhookDeliveries.count,
      sessions: sessions.count,
      verifications: verifications.count,
      oldScores: oldScores.count,
      documentVersions,
      aiUsage: aiUsage.count,
      digestDeliveries: digestDeliveries.count,
    };
    this.logger.log({ removed: result }, 'Retention run finished');
    return result;
  }
}

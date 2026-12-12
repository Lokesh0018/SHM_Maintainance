import type { JobRunDto } from '@businessos/shared';
import type { Logger } from 'pino';
import type { Db } from '../../lib/db.js';
import { toAuditJson } from '../audit/audit.service.js';

/**
 * Runs a job and records it in background_job_runs (status, timing, summary or error).
 * Jobs must be idempotent: safe to rerun at any time.
 */
export async function runRecordedJob<T>(
  db: Db,
  logger: Logger,
  jobName: string,
  trigger: string,
  fn: () => Promise<T>,
): Promise<T> {
  const run = await db.backgroundJobRun.create({ data: { jobName, trigger } });
  try {
    const summary = await fn();
    await db.backgroundJobRun.update({
      where: { id: run.id },
      data: { status: 'SUCCEEDED', finishedAt: new Date(), summary: toAuditJson(summary) },
    });
    logger.info({ jobName, trigger, summary }, 'Job succeeded');
    return summary;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await db.backgroundJobRun.update({
      where: { id: run.id },
      data: { status: 'FAILED', finishedAt: new Date(), error: message.slice(0, 4000) },
    });
    logger.error({ err, jobName, trigger }, 'Job failed');
    throw err;
  }
}

export async function recentJobRuns(db: Db, limit = 50): Promise<JobRunDto[]> {
  const rows = await db.backgroundJobRun.findMany({ orderBy: { startedAt: 'desc' }, take: limit });
  return rows.map((r) => ({
    id: r.id,
    jobName: r.jobName,
    status: r.status,
    startedAt: r.startedAt.toISOString(),
    finishedAt: r.finishedAt?.toISOString() ?? null,
    summary: r.summary,
    error: r.error,
  }));
}

import type { Env } from './config/env.js';
import type { Db } from './lib/db.js';
import type { Logger } from 'pino';
import type { Mailer } from './modules/email/email.service.js';
import { runRecordedJob } from './modules/jobs/job-runs.js';
import { JOB_DEFS, type JobContext } from './modules/jobs/registry.js';
import { processDueEvents } from './modules/razorpay/events.service.js';
import type { RazorpayGateway } from './modules/razorpay/gateway.js';

export interface WorkerDeps {
  db: Db;
  logger: Logger;
  env: Env;
  razorpay: RazorpayGateway | null;
  mailer: Mailer | null;
}

/**
 * The background loops (ARCHITECTURE.md §4.7): scheduled jobs every WORKER_INTERVAL_MINUTES and the
 * Razorpay webhook queue every WEBHOOK_POLL_SECONDS. Run either by the separate worker process
 * (VPS) or inside the web process (RUN_WORKER_IN_PROCESS, shared hosting). Every job is idempotent
 * and claims its work with database locks, so overlapping runs or restarts are safe.
 */
export function startWorkerLoops(deps: WorkerDeps): { stop: () => Promise<void> } {
  const { db, logger, env } = deps;
  const ctx: JobContext = deps;
  const jobs = JOB_DEFS.filter((j) => j.scheduled);

  let running = false;
  let polling = false;
  let stopping = false;

  async function tick(): Promise<void> {
    if (running || stopping) return;
    running = true;
    try {
      for (const job of jobs) {
        try {
          await runRecordedJob(db, logger, job.name, 'SCHEDULE', () => job.run(ctx));
        } catch {
          // Already recorded and logged; the next tick retries.
        }
      }
    } finally {
      running = false;
    }
  }

  // Polled often so receipts appear within seconds of Razorpay's notification.
  async function pollEvents(): Promise<void> {
    if (polling || stopping) return;
    polling = true;
    try {
      const result = await processDueEvents(db, logger);
      if (result.processed + result.failed > 0) logger.info(result, 'Razorpay events processed');
    } catch (err) {
      logger.error({ err }, 'Razorpay event polling failed');
    } finally {
      polling = false;
    }
  }

  const interval = setInterval(() => void tick(), env.WORKER_INTERVAL_MINUTES * 60_000);
  const eventInterval = setInterval(() => void pollEvents(), env.WEBHOOK_POLL_SECONDS * 1000);
  logger.info(
    {
      intervalMinutes: env.WORKER_INTERVAL_MINUTES,
      webhookPollSeconds: env.WEBHOOK_POLL_SECONDS,
      razorpay: deps.razorpay ? deps.razorpay.mode : 'not configured',
      jobs: jobs.map((j) => j.name),
    },
    'Worker loops started',
  );
  void tick();

  return {
    async stop() {
      stopping = true;
      clearInterval(interval);
      clearInterval(eventInterval);
      for (let i = 0; i < 100 && (running || polling); i++)
        await new Promise((r) => setTimeout(r, 100));
    },
  };
}

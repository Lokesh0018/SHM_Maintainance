import { businessToday } from '@businessos/shared';
import { loadEnv } from './config/env.js';
import { createDb } from './lib/db.js';
import { createLogger } from './lib/logger.js';
import { runRecordedJob } from './modules/jobs/job-runs.js';
import { REMINDER_JOB, runExpiryReminders } from './modules/infrastructure/reminders.job.js';

/**
 * Background worker: a separate process from the HTTP API (ARCHITECTURE.md §4.7). Scheduled jobs are
 * idempotent, so running every interval (and again after a restart) is safe.
 */
const env = loadEnv();
const logger = createLogger(env).child({ process: 'worker' });
const db = createDb(env.DATABASE_URL, 2);

const JOBS: { name: string; run: () => Promise<unknown> }[] = [
  { name: REMINDER_JOB, run: () => runExpiryReminders(db, businessToday()) },
];

let running = false;
let stopping = false;

async function tick(): Promise<void> {
  if (running || stopping) return;
  running = true;
  try {
    for (const job of JOBS) {
      try {
        await runRecordedJob(db, logger, job.name, 'SCHEDULE', job.run);
      } catch {
        // Already recorded and logged; the next tick retries.
      }
    }
  } finally {
    running = false;
  }
}

const interval = setInterval(() => void tick(), env.WORKER_INTERVAL_MINUTES * 60_000);
logger.info(
  { intervalMinutes: env.WORKER_INTERVAL_MINUTES, jobs: JOBS.map((j) => j.name) },
  'Worker started',
);
void tick();

async function shutdown(signal: string): Promise<void> {
  stopping = true;
  clearInterval(interval);
  logger.info({ signal }, 'Worker stopping');
  for (let i = 0; i < 100 && running; i++) await new Promise((r) => setTimeout(r, 100));
  await db.$disconnect();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

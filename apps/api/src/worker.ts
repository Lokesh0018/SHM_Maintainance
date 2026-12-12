import { addDays, businessToday } from '@businessos/shared';
import { loadEnv } from './config/env.js';
import { createDb } from './lib/db.js';
import { createLogger } from './lib/logger.js';
import { runRecordedJob } from './modules/jobs/job-runs.js';
import { REMINDER_JOB, runExpiryReminders } from './modules/infrastructure/reminders.job.js';
import { AMC_DUE_JOB, runAmcDueJob } from './modules/amc/amc-due.job.js';
import { OPERATIONS_DUE_JOB, runOperationsDueJob } from './modules/operations-due.job.js';
import { processDueEvents } from './modules/razorpay/events.service.js';
import { createRazorpayGateway } from './modules/razorpay/gateway.js';
import { SETTLEMENT_JOB } from './modules/razorpay/razorpay.routes.js';
import { fetchSettlements } from './modules/razorpay/settlements.service.js';

/**
 * Background worker: a separate process from the HTTP API (ARCHITECTURE.md §4.7). Scheduled jobs are
 * idempotent, so running every interval (and again after a restart) is safe.
 */
const env = loadEnv();
const logger = createLogger(env).child({ process: 'worker' });
const db = createDb(env.DATABASE_URL, 2);

const razorpay = createRazorpayGateway(env);
const SYSTEM = { userId: null, meta: null };

const JOBS: { name: string; run: () => Promise<unknown> }[] = [
  { name: REMINDER_JOB, run: () => runExpiryReminders(db, businessToday()) },
  { name: AMC_DUE_JOB, run: () => runAmcDueJob(db) },
  { name: OPERATIONS_DUE_JOB, run: () => runOperationsDueJob(db) },
  ...(razorpay
    ? [
        {
          // Settlements usually arrive T+2; re-reading the last 4 days is idempotent.
          name: SETTLEMENT_JOB,
          run: async () => {
            const results = [];
            for (let back = 3; back >= 0; back--) {
              const day = addDays(businessToday(), -back);
              results.push({ day, ...(await fetchSettlements(db, razorpay, day, SYSTEM)) });
            }
            return results;
          },
        },
      ]
    : []),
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

// Webhook queue: polled often so receipts appear within seconds of Razorpay's notification.
let polling = false;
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
const eventInterval = setInterval(() => void pollEvents(), env.WEBHOOK_POLL_SECONDS * 1000);
logger.info(
  {
    intervalMinutes: env.WORKER_INTERVAL_MINUTES,
    webhookPollSeconds: env.WEBHOOK_POLL_SECONDS,
    razorpay: razorpay ? razorpay.mode : 'not configured',
    jobs: JOBS.map((j) => j.name),
  },
  'Worker started',
);
void tick();

async function shutdown(signal: string): Promise<void> {
  stopping = true;
  clearInterval(interval);
  clearInterval(eventInterval);
  logger.info({ signal }, 'Worker stopping');
  for (let i = 0; i < 100 && (running || polling); i++)
    await new Promise((r) => setTimeout(r, 100));
  await db.$disconnect();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

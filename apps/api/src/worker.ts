import { loadEnv } from './config/env.js';
import { createDb } from './lib/db.js';
import { createLogger } from './lib/logger.js';
import { createMailer } from './modules/email/email.service.js';
import { createRazorpayGateway } from './modules/razorpay/gateway.js';
import { startWorkerLoops } from './worker-loop.js';

/**
 * Standalone background worker: a separate process from the HTTP API on a VPS
 * (ARCHITECTURE.md §4.7). On shared hosting the same loops run inside the web process instead
 * (RUN_WORKER_IN_PROCESS).
 */
const env = loadEnv();
const logger = createLogger(env).child({ process: 'worker' });
const db = createDb(env.DATABASE_URL, 2);
const loops = startWorkerLoops({
  db,
  logger,
  env,
  razorpay: createRazorpayGateway(env),
  mailer: createMailer(env),
});

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, 'Worker stopping');
  await loops.stop();
  await db.$disconnect();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

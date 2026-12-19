import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { createDb } from './lib/db.js';
import { createLogger } from './lib/logger.js';
import { createMailer } from './modules/email/email.service.js';
import { createRazorpayGateway } from './modules/razorpay/gateway.js';
import { ensureVoucherTable } from './modules/vouchers/voucher-table.js';
import { startWorkerLoops } from './worker-loop.js';

const env = loadEnv();
const logger = createLogger(env);
const db = createDb(env.DATABASE_URL, env.DATABASE_POOL_SIZE);
const razorpay = createRazorpayGateway(env);
const mailer = createMailer(env);
// No top-level await in this file: Hostinger's lsnode loads it with require(), which cannot load an
// ES module graph that awaits at the top. The table check runs alongside start-up instead.
void ensureVoucherTable(db, logger);
const app = createApp({ db, env, logger, razorpay, mailer });
// Shared hosting runs one process per site: the background loops run here instead of worker.ts.
const loops = env.RUN_WORKER_IN_PROCESS
  ? startWorkerLoops({ db, env, razorpay, mailer, logger: logger.child({ process: 'worker' }) })
  : null;

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, 'BusinessOS API listening');
});

let shuttingDown = false;
function shutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'Shutting down');
  server.close(() => {
    (loops ? loops.stop() : Promise.resolve())
      .then(() => db.$disconnect())
      .catch((err: unknown) => logger.error({ err }, 'Error disconnecting database'))
      .finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

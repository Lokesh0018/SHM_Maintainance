import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { createDb } from './lib/db.js';
import { createLogger } from './lib/logger.js';

const env = loadEnv();
const logger = createLogger(env);
const db = createDb(env.DATABASE_URL, env.DATABASE_POOL_SIZE);
const app = createApp({ db, env, logger });

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, 'BusinessOS API listening');
});

let shuttingDown = false;
function shutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'Shutting down');
  server.close(() => {
    db.$disconnect()
      .catch((err: unknown) => logger.error({ err }, 'Error disconnecting database'))
      .finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

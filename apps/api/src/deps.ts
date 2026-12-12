import type { Logger } from 'pino';
import type { Env } from './config/env.js';
import type { Db } from './lib/db.js';

/** Dependencies passed explicitly to routes and services (no hidden singletons; easy to test). */
export interface AppDeps {
  db: Db;
  env: Env;
  logger: Logger;
}

import type { Logger } from 'pino';
import type { Env } from './config/env.js';
import type { Db } from './lib/db.js';
import type { FileStorage } from './lib/storage.js';
import type { Mailer } from './modules/email/email.service.js';
import type { RazorpayGateway } from './modules/razorpay/gateway.js';

/** Dependencies passed explicitly to routes and services (no hidden singletons; easy to test). */
export interface AppDeps {
  db: Db;
  env: Env;
  logger: Logger;
  /** Private attachment storage. */
  storage: FileStorage;
  /** Razorpay client; null when no keys are configured (gateway features report "not configured"). */
  razorpay: RazorpayGateway | null;
  /** Outgoing email; null when SMTP is not configured. */
  mailer: Mailer | null;
}

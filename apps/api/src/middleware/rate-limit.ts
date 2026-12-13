import { rateLimit } from 'express-rate-limit';
import type { RequestHandler } from 'express';
import { Errors } from '../lib/errors.js';

/**
 * In-memory stores are correct for the single API process deployed in production (ARCHITECTURE.md).
 * Account-level lockout is persisted separately in login_attempts.
 */
export function createRateLimiters(options: { disabled?: boolean } = {}): {
  api: RequestHandler;
  auth: RequestHandler;
  webhook: RequestHandler;
} {
  const skip = () => options.disabled === true;
  const handler: RequestHandler = () => {
    throw Errors.rateLimited();
  };
  return {
    // Per address: a busy single-page session refetching after changes can exceed 300/min.
    api: rateLimit({
      windowMs: 60_000,
      limit: 600,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      skip,
      handler,
    }),
    auth: rateLimit({
      windowMs: 15 * 60_000,
      limit: 20,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      skipSuccessfulRequests: true,
      skip,
      handler,
    }),
    /** Razorpay delivers bursts after outages; generous, but bounded. */
    webhook: rateLimit({
      windowMs: 60_000,
      limit: 600,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      skip,
      handler,
    }),
  };
}

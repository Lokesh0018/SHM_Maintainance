import express, { type RequestHandler, type Router } from 'express';
import type { AppDeps } from '../../deps.js';
import { AppError, Errors } from '../../lib/errors.js';
import { processDueEvents, storeWebhookEvent } from './events.service.js';
import { verifyWebhookSignature } from './gateway.js';

const EVENT_ID = /^[A-Za-z0-9_.:-]{1,64}$/;

/**
 * POST /api/v1/webhooks/razorpay (SECURITY.md §3.8). No cookies or sessions are read here: the
 * request is authenticated only by the HMAC signature over the exact raw body. It is mounted before
 * the JSON parser (raw body, 256 KB cap) and has its own rate limit. Verified events are stored and
 * acknowledged quickly (Razorpay times out after 5 s); processing happens from the queue.
 */
export function mountRazorpayWebhook(
  router: Router,
  deps: AppDeps,
  limiter: RequestHandler,
  options: { processInline: boolean },
): void {
  router.post(
    '/webhooks/razorpay',
    limiter,
    express.raw({ type: () => true, limit: '256kb' }),
    async (req, res) => {
      const secret = deps.env.RAZORPAY_WEBHOOK_SECRET;
      if (!secret)
        throw new AppError(503, 'SERVICE_UNAVAILABLE', 'Razorpay webhooks are not configured.');
      const raw: unknown = req.body;
      const signature = req.get('x-razorpay-signature');
      const eventId = req.get('x-razorpay-event-id');
      if (!Buffer.isBuffer(raw) || raw.length === 0 || !signature)
        throw Errors.validation([], 'Missing body or signature.');
      if (!verifyWebhookSignature(raw, signature, secret)) {
        req.log.warn({ eventId }, 'Razorpay webhook rejected: bad signature');
        throw Errors.validation([], 'Invalid signature.');
      }
      if (!eventId || !EVENT_ID.test(eventId))
        throw Errors.validation([], 'Missing or invalid x-razorpay-event-id header.');
      let stored: Awaited<ReturnType<typeof storeWebhookEvent>>;
      try {
        stored = await storeWebhookEvent(deps.db, {
          eventId,
          rawBody: raw,
          mode: deps.env.RAZORPAY_MODE,
        });
      } catch (err) {
        if (err instanceof SyntaxError) throw Errors.validation([], 'The body is not valid JSON.');
        throw err;
      }
      req.log.info(
        { eventId, event: stored.envelope.event, duplicate: stored.duplicate },
        'Razorpay webhook received',
      );
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ data: { received: true, duplicate: stored.duplicate } });
      if (options.processInline && !stored.duplicate)
        setImmediate(() => {
          processDueEvents(deps.db, deps.logger, 10).catch((err: unknown) => {
            deps.logger.error({ err }, 'Inline Razorpay event processing failed');
          });
        });
    },
  );
}

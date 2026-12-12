import { createHmac, timingSafeEqual } from 'node:crypto';
import Razorpay from 'razorpay';
import { z } from 'zod';
import type { Env } from '../../config/env.js';
import { AppError } from '../../lib/errors.js';

/**
 * The only module that talks to Razorpay (official SDK). Responses are validated before use, and
 * everything else in BusinessOS depends on the `RazorpayGateway` interface so tests can supply a
 * fake without network access. Field names follow https://razorpay.com/docs/api/payments/subscriptions/
 * (verified 2026-12-12; see docs/ACCOUNTING_RULES.md §4.5).
 */

const unix = z.number().int().nullable().optional();

/** Razorpay subscription entity (API responses and webhook `payload.subscription.entity`). */
export const subscriptionEntitySchema = z.looseObject({
  id: z.string().min(1).max(40),
  plan_id: z.string().max(40).nullable().optional(),
  customer_id: z.string().max(40).nullable().optional(),
  status: z.string().max(20),
  current_start: unix,
  current_end: unix,
  charge_at: unix,
  start_at: unix,
  end_at: unix,
  total_count: z.number().int().nullable().optional(),
  paid_count: z.number().int().nullable().optional(),
  remaining_count: z.union([z.number().int(), z.string()]).nullable().optional(),
  short_url: z.string().max(255).nullable().optional(),
  notes: z.unknown().optional(),
});
export type SubscriptionEntity = z.infer<typeof subscriptionEntitySchema>;

/** Razorpay payment entity (webhook `payload.payment.entity`). Amounts are in paise. */
export const paymentEntitySchema = z.looseObject({
  id: z.string().min(1).max(40),
  amount: z.number().int().nonnegative(),
  currency: z.string().length(3),
  status: z.string().max(20),
  captured: z.union([z.boolean(), z.string(), z.number()]).optional(),
  method: z.string().max(20).nullable().optional(),
  fee: z.number().int().nullable().optional(),
  tax: z.number().int().nullable().optional(),
  invoice_id: z.string().max(40).nullable().optional(),
  error_code: z.string().nullable().optional(),
  error_description: z.string().nullable().optional(),
  created_at: z.number().int(),
});
export type PaymentEntity = z.infer<typeof paymentEntitySchema>;

/** One row of the settlement recon report (GET /v1/settlements/recon/combined). Amounts in paise. */
export const reconItemSchema = z.looseObject({
  entity_id: z.string().min(1).max(40),
  type: z.string().max(20),
  amount: z.number().int(),
  fee: z.number().int().nullable().optional(),
  tax: z.number().int().nullable().optional(),
  debit: z.number().int().nullable().optional(),
  credit: z.number().int().nullable().optional(),
  currency: z.string().nullable().optional(),
  settled: z.union([z.boolean(), z.number()]).nullable().optional(),
  settled_at: z.number().int().nullable().optional(),
  settlement_id: z.string().max(40).nullable().optional(),
  settlement_utr: z.string().max(64).nullable().optional(),
});
export type ReconItem = z.infer<typeof reconItemSchema>;

const reconPageSchema = z.looseObject({ items: z.array(z.unknown()) });

export interface RazorpayGateway {
  readonly mode: 'test' | 'live';
  readonly keyId: string;
  createPlan(input: {
    period: 'monthly' | 'yearly';
    interval: number;
    name: string;
    amountPaise: number;
    notes: Record<string, string>;
  }): Promise<{ id: string }>;
  createSubscription(input: {
    planId: string;
    totalCount: number;
    startAt?: number;
    notes: Record<string, string>;
  }): Promise<SubscriptionEntity>;
  fetchSubscription(id: string): Promise<SubscriptionEntity>;
  cancelSubscription(id: string, atCycleEnd: boolean): Promise<SubscriptionEntity>;
  /** All recon rows settled on one day (paginated internally). */
  settlementRecon(day: { year: number; month: number; day: number }): Promise<ReconItem[]>;
}

/** Converts SDK errors (`{ statusCode, error: { description } }`) without leaking credentials. */
function gatewayError(err: unknown): AppError {
  const e = err as { statusCode?: number; error?: { description?: string; code?: string } };
  const description =
    e.error?.description ?? (err instanceof Error ? err.message : 'Unknown error');
  return new AppError(
    502,
    'GATEWAY_ERROR',
    `Razorpay rejected the request: ${description}`.slice(0, 300),
    { razorpayStatus: e.statusCode ?? null, razorpayCode: e.error?.code ?? null },
  );
}

async function call<T>(fn: () => Promise<unknown>, schema: z.ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await fn();
  } catch (err) {
    throw gatewayError(err);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success)
    throw new AppError(502, 'GATEWAY_ERROR', 'Razorpay returned an unexpected response.');
  return parsed.data;
}

export function createRazorpayGateway(env: Env): RazorpayGateway | null {
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) return null;
  const keyId = env.RAZORPAY_KEY_ID;
  const sdk = new Razorpay({ key_id: keyId, key_secret: env.RAZORPAY_KEY_SECRET });
  return {
    mode: env.RAZORPAY_MODE,
    keyId,
    createPlan: (input) =>
      call(
        () =>
          sdk.plans.create({
            period: input.period,
            interval: input.interval,
            item: { name: input.name, amount: input.amountPaise, currency: 'INR' },
            notes: input.notes,
          }),
        z.looseObject({ id: z.string().min(1).max(40) }),
      ),
    createSubscription: (input) =>
      call(
        () =>
          sdk.subscriptions.create({
            plan_id: input.planId,
            total_count: input.totalCount,
            customer_notify: 1,
            ...(input.startAt ? { start_at: input.startAt } : {}),
            notes: input.notes,
          }),
        subscriptionEntitySchema,
      ),
    fetchSubscription: (id) => call(() => sdk.subscriptions.fetch(id), subscriptionEntitySchema),
    cancelSubscription: (id, atCycleEnd) =>
      call(() => sdk.subscriptions.cancel(id, atCycleEnd), subscriptionEntitySchema),
    settlementRecon: async ({ year, month, day }) => {
      const items: ReconItem[] = [];
      const count = 1000;
      for (let skip = 0; ; skip += count) {
        const page = await call(
          () => sdk.settlements.reports({ year, month, day, count, skip }),
          reconPageSchema,
        );
        for (const raw of page.items) {
          const item = reconItemSchema.safeParse(raw);
          if (!item.success)
            throw new AppError(502, 'GATEWAY_ERROR', 'Razorpay returned an unexpected recon row.');
          items.push(item.data);
        }
        if (page.items.length < count) return items;
      }
    },
  };
}

/**
 * Webhook signature check: hex HMAC-SHA256 of the exact raw body with the webhook secret
 * (https://razorpay.com/docs/webhooks/validate-test/), compared in constant time.
 */
export function verifyWebhookSignature(
  rawBody: Buffer,
  signature: string,
  secret: string,
): boolean {
  if (!/^[0-9a-f]{64}$/i.test(signature)) return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  const given = Buffer.from(signature, 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

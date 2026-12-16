import {
  FINAL_SUBSCRIPTION_STATUSES,
  businessToday,
  cycleCount,
  cycleTotal,
  toPaise,
  type SubscriptionStatus,
} from '@businessos/shared';
import type { Subscription } from '../../generated/prisma/client.js';
import type { Db, Tx } from '../../lib/db.js';
import { isoFromDate } from '../../lib/dates.js';
import { AppError, Errors } from '../../lib/errors.js';
import { inTransaction } from '../../lib/transactions.js';
import { recordAudit } from '../audit/audit.service.js';
import { addContractEvent, lockContract } from '../amc/amc.service.js';
import { m } from '../documents/document-lines.js';
import type { PostingActor } from '../ledger/posting.service.js';
import type { RazorpayGateway, SubscriptionEntity } from './gateway.js';

const STATUS_MAP: Record<string, SubscriptionStatus> = {
  created: 'CREATED',
  authenticated: 'AUTHENTICATED',
  active: 'ACTIVE',
  pending: 'PENDING',
  halted: 'HALTED',
  paused: 'PAUSED',
  cancelled: 'CANCELLED',
  completed: 'COMPLETED',
  expired: 'EXPIRED',
};

/**
 * Razorpay timestamps have one-second precision, so states we observe ourselves are stamped at the
 * start of the current second: a webhook created in the same second is applied, not discarded.
 */
const observedNow = () => new Date(Math.floor(Date.now() / 1000) * 1000);

export const fromUnix = (seconds: number | null | undefined): Date | null =>
  typeof seconds === 'number' && seconds > 0 ? new Date(seconds * 1000) : null;

/** Midnight Asia/Kolkata of a business date, as Unix seconds (Razorpay `start_at`). */
const istMidnightUnix = (isoDate: string) =>
  Math.floor(Date.parse(`${isoDate}T00:00:00+05:30`) / 1000);

export function requireGateway(gateway: RazorpayGateway | null): RazorpayGateway {
  if (!gateway)
    throw new AppError(
      503,
      'SERVICE_UNAVAILABLE',
      'Razorpay is not configured. Add the test-mode keys to the API environment.',
    );
  return gateway;
}

/**
 * Applies a Razorpay subscription state observed at `observedAt` (event `created_at`, or "now" for
 * API responses). Out-of-order safe: anything older than the state already applied is ignored.
 */
export async function applySubscriptionState(
  tx: Tx,
  sub: Subscription,
  entity: SubscriptionEntity,
  observedAt: Date,
  source: 'RAZORPAY' | 'USER',
  actorUserId: string | null,
): Promise<{ applied: boolean; from: SubscriptionStatus; to: SubscriptionStatus }> {
  const from = sub.status;
  if (observedAt.getTime() < sub.statusAt.getTime()) {
    if (!sub.providerCustomerId && entity.customer_id)
      await tx.subscription.update({
        where: { id: sub.id },
        data: { providerCustomerId: entity.customer_id },
      });
    return { applied: false, from, to: from };
  }
  const to = STATUS_MAP[entity.status] ?? from;
  const remaining =
    entity.remaining_count === null || entity.remaining_count === undefined
      ? sub.remainingCount
      : Number(entity.remaining_count);
  await tx.subscription.update({
    where: { id: sub.id },
    data: {
      status: to,
      statusAt: observedAt,
      paidCount: entity.paid_count ?? sub.paidCount,
      remainingCount: Number.isInteger(remaining) ? remaining : sub.remainingCount,
      currentStart: fromUnix(entity.current_start) ?? sub.currentStart,
      currentEnd: fromUnix(entity.current_end) ?? sub.currentEnd,
      chargeAt: fromUnix(entity.charge_at),
      providerCustomerId: entity.customer_id ?? sub.providerCustomerId,
      authLink: entity.short_url ?? sub.authLink,
    },
  });
  if (to !== from)
    await addContractEvent(
      tx,
      sub.contractId,
      `SUBSCRIPTION_${to}`,
      `Razorpay subscription ${sub.providerSubscriptionId}: ${from} → ${to}.`,
      source,
      actorUserId,
    );
  return { applied: true, from, to };
}

/** Finds or creates the Razorpay plan for this period, amount and name (plans are reusable). */
async function planFor(
  tx: Tx,
  gateway: RazorpayGateway,
  input: { months: number; amountPaise: number; name: string },
): Promise<string> {
  const period = input.months === 12 ? 'yearly' : 'monthly';
  const periodInterval = input.months === 12 ? 1 : input.months;
  const key = {
    mode: gateway.mode,
    period,
    periodInterval,
    amountPaise: input.amountPaise,
    currency: 'INR',
    itemName: input.name,
  };
  const existing = await tx.razorpayPlan.findUnique({
    where: {
      mode_period_periodInterval_amountPaise_currency_itemName: key,
    },
  });
  if (existing) return existing.providerPlanId;
  const created = await gateway.createPlan({
    period,
    interval: periodInterval,
    name: input.name,
    amountPaise: input.amountPaise,
    notes: { source: 'BusinessOS' },
  });
  await tx.razorpayPlan.create({ data: { ...key, providerPlanId: created.id } });
  return created.id;
}

/**
 * Creates the Razorpay subscription for a contract and returns its authorisation link. The customer
 * authorises the mandate on Razorpay's hosted page; nothing here counts as payment.
 * Single attempt (no deadlock retry): a retry could create a second subscription at Razorpay.
 */
export async function createSubscription(
  db: Db,
  gatewayOrNull: RazorpayGateway | null,
  contractId: string,
  actor: PostingActor,
): Promise<string> {
  const gateway = requireGateway(gatewayOrNull);
  return inTransaction(
    db,
    async (tx) => {
      const c = await lockContract(tx, contractId);
      if (c.status !== 'ACTIVE') throw Errors.businessRule('Only active contracts can be set up.');
      if (c.billingMethod !== 'RAZORPAY')
        throw Errors.businessRule('Switch the contract to Razorpay billing first.');
      if (c.subscriptions.some((s) => !FINAL_SUBSCRIPTION_STATUSES.includes(s.status)))
        throw Errors.conflict('This contract already has a Razorpay subscription.');
      if (c.client.status !== 'ACTIVE') throw Errors.businessRule('The client is archived.');
      const today = businessToday();
      const endDate = c.endDate ? isoFromDate(c.endDate) : null;
      const next = c.nextBillingDate ? isoFromDate(c.nextBillingDate) : null;
      if (!next || (endDate && endDate < today))
        throw Errors.businessRule('This contract has no further cycles to bill.');
      const firstBilling = next > today ? next : today;
      const amount = cycleTotal(m(c.agreedPrice), c.taxType, c.taxRate.toString());
      const amountPaise = toPaise(amount);
      if (amountPaise < 100) throw Errors.businessRule('Razorpay needs at least ₹1.00 per cycle.');
      const plan = await tx.maintenancePlan.findUniqueOrThrow({ where: { id: c.planId } });
      const months = { MONTHLY: 1, QUARTERLY: 3, ANNUAL: 12 }[c.interval];
      const planId = await planFor(tx, gateway, { months, amountPaise, name: plan.name });
      // A future first cycle starts on its date; otherwise the first charge happens on authorisation.
      const startAt = firstBilling > today ? istMidnightUnix(firstBilling) : undefined;
      const totalCount = cycleCount(firstBilling, endDate, c.interval);
      const entity = await gateway.createSubscription({
        planId,
        totalCount,
        ...(startAt ? { startAt } : {}),
        notes: { contract_id: c.id, contract_number: c.contractNumber },
      });
      const sub = await tx.subscription.create({
        data: {
          contractId: c.id,
          mode: gateway.mode,
          providerSubscriptionId: entity.id,
          providerPlanId: planId,
          providerCustomerId: entity.customer_id ?? null,
          status: STATUS_MAP[entity.status] ?? 'CREATED',
          statusAt: observedNow(),
          cycleAmount: amount,
          totalCount: entity.total_count ?? totalCount,
          remainingCount: totalCount,
          authLink: entity.short_url ?? null,
          chargeAt: fromUnix(entity.charge_at),
          createdById: actor.userId,
        },
      });
      await addContractEvent(
        tx,
        c.id,
        'SUBSCRIPTION_CREATED',
        `Razorpay subscription ${entity.id} created (${gateway.mode} mode, ${String(totalCount)} cycles of ${amount}). Waiting for the customer to authorise it.`,
        'USER',
        actor.userId,
      );
      await recordAudit(
        tx,
        {
          actorUserId: actor.userId,
          action: 'razorpay.subscription_created',
          entityType: 'subscription',
          entityId: sub.id,
          metadata: {
            contractId: c.id,
            providerSubscriptionId: entity.id,
            providerPlanId: planId,
            amount,
            totalCount,
            mode: gateway.mode,
          },
        },
        actor.meta,
      );
      return sub.id;
    },
    1,
  );
}

async function lockSubscription(tx: Tx, id: string) {
  const sub = await tx.subscription.findUnique({ where: { id } });
  if (!sub) throw Errors.notFound('Subscription');
  await lockContract(tx, sub.contractId);
  return tx.subscription.findUniqueOrThrow({ where: { id } });
}

/** Refreshes the local state from Razorpay (recovers from missed webhooks). */
export async function syncSubscription(
  db: Db,
  gatewayOrNull: RazorpayGateway | null,
  id: string,
  actor: PostingActor,
): Promise<void> {
  const gateway = requireGateway(gatewayOrNull);
  await inTransaction(
    db,
    async (tx) => {
      const sub = await lockSubscription(tx, id);
      const entity = await gateway.fetchSubscription(sub.providerSubscriptionId);
      await applySubscriptionState(tx, sub, entity, observedNow(), 'USER', actor.userId);
    },
    1,
  );
}

export async function cancelSubscription(
  db: Db,
  gatewayOrNull: RazorpayGateway | null,
  id: string,
  input: { atCycleEnd: boolean; reason: string },
  actor: PostingActor,
): Promise<void> {
  const gateway = requireGateway(gatewayOrNull);
  await inTransaction(
    db,
    async (tx) => {
      const sub = await lockSubscription(tx, id);
      if (FINAL_SUBSCRIPTION_STATUSES.includes(sub.status))
        throw Errors.conflict('This subscription has already ended.');
      const entity = await gateway.cancelSubscription(sub.providerSubscriptionId, input.atCycleEnd);
      await applySubscriptionState(tx, sub, entity, observedNow(), 'USER', actor.userId);
      await addContractEvent(
        tx,
        sub.contractId,
        'SUBSCRIPTION_CANCEL_REQUESTED',
        `Cancellation requested${input.atCycleEnd ? ' at the end of the current cycle' : ''}: ${input.reason}`,
        'USER',
        actor.userId,
      );
      await recordAudit(
        tx,
        {
          actorUserId: actor.userId,
          action: 'razorpay.subscription_cancelled',
          entityType: 'subscription',
          entityId: sub.id,
          metadata: { atCycleEnd: input.atCycleEnd, reason: input.reason },
        },
        actor.meta,
      );
    },
    1,
  );
}

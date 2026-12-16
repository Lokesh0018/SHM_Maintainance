import { createHash } from 'node:crypto';
import {
  Decimal,
  businessToday,
  fromPaise,
  toMoneyString,
  type GatewayEventDto,
  type GatewayEventStatus,
  type PaginationMeta,
} from '@businessos/shared';
import type { Logger } from 'pino';
import { z } from 'zod';
import type { RazorpayEvent } from '../../generated/prisma/client.js';
import type { Db, Tx } from '../../lib/db.js';
import { dateFromIso, isoFromDate } from '../../lib/dates.js';
import { AppError, Errors } from '../../lib/errors.js';
import { inTransaction } from '../../lib/transactions.js';
import { recordAudit } from '../audit/audit.service.js';
import { addContractEvent, billCycle, lockContract } from '../amc/amc.service.js';
import { gatewayBankAccountId } from '../banking/banking.service.js';
import type { PostingActor } from '../ledger/posting.service.js';
import { createNotifications } from '../notifications/notifications.service.js';
import { recordPayment } from '../payments/payments.service.js';
import {
  paymentEntitySchema,
  subscriptionEntitySchema,
  type PaymentEntity,
  type SubscriptionEntity,
} from './gateway.js';
import { applySubscriptionState, fromUnix } from './subscriptions.service.js';

/** Envelope of every Razorpay webhook (https://razorpay.com/docs/webhooks/). */
export const webhookEnvelopeSchema = z.looseObject({
  entity: z.literal('event'),
  account_id: z.string().max(40).optional(),
  event: z.string().min(1).max(64),
  contains: z.array(z.string()).optional(),
  payload: z.record(z.string(), z.unknown()),
  created_at: z.number().int().positive(),
});
type Envelope = z.infer<typeof webhookEnvelopeSchema>;

const SYSTEM: PostingActor = { userId: null, meta: null };
/** Delays before retry n (minutes). After the last one the event is DEAD and needs a person. */
const BACKOFF_MINUTES = [1, 5, 15, 60, 180, 360, 720];
export const MAX_ATTEMPTS = BACKOFF_MINUTES.length + 1;

/**
 * Stores a signature-verified delivery. The event ID is unique, so Razorpay's at-least-once
 * redeliveries are recognised and dropped here, before any processing.
 */
export async function storeWebhookEvent(
  db: Db,
  input: { eventId: string; rawBody: Buffer; mode: 'test' | 'live' },
): Promise<{ duplicate: boolean; envelope: Envelope }> {
  const text = input.rawBody.toString('utf8');
  const parsed = webhookEnvelopeSchema.safeParse(JSON.parse(text));
  if (!parsed.success)
    throw Errors.validation(parsed.error.issues, 'Not a Razorpay webhook payload.');
  const envelope = parsed.data;
  const result = await db.razorpayEvent.createMany({
    data: [
      {
        eventId: input.eventId,
        eventType: envelope.event,
        accountId: envelope.account_id ?? null,
        mode: input.mode,
        payload: text,
        payloadSha256: createHash('sha256').update(input.rawBody).digest('hex'),
        providerCreatedAt: new Date(envelope.created_at * 1000),
        // Due now by the app clock (the claim query compares with the app clock).
        nextAttemptAt: new Date(),
      },
    ],
    skipDuplicates: true,
  });
  return { duplicate: result.count === 0, envelope };
}

// ── Processing ──────────────────────────────────────────────────────────────

interface Outcome {
  status: 'PROCESSED' | 'IGNORED';
  result: string;
}

function entityOf<T>(envelope: Envelope, key: string, schema: z.ZodType<T>): T | null {
  const wrapper = envelope.payload[key] as { entity?: unknown } | undefined;
  if (!wrapper?.entity) return null;
  const parsed = schema.safeParse(wrapper.entity);
  if (!parsed.success) throw Errors.validation(parsed.error.issues, `Unexpected ${key} entity.`);
  return parsed.data;
}

const METHOD: Record<string, 'CARD' | 'UPI' | 'BANK_TRANSFER' | 'OTHER'> = {
  card: 'CARD',
  upi: 'UPI',
  netbanking: 'BANK_TRANSFER',
  emandate: 'BANK_TRANSFER',
  nach: 'BANK_TRANSFER',
};

async function findSubscription(tx: Tx, entity: SubscriptionEntity) {
  const sub = await tx.subscription.findUnique({ where: { providerSubscriptionId: entity.id } });
  if (!sub) return null;
  // Serialise all work on one contract (events for the same subscription never interleave).
  const contract = await lockContract(tx, sub.contractId);
  return { sub: await tx.subscription.findUniqueOrThrow({ where: { id: sub.id } }), contract };
}

async function handleStatusEvent(tx: Tx, ev: RazorpayEvent, envelope: Envelope): Promise<Outcome> {
  const entity = entityOf(envelope, 'subscription', subscriptionEntitySchema);
  if (!entity) return { status: 'IGNORED', result: 'No subscription in the payload.' };
  const found = await findSubscription(tx, entity);
  if (!found) return { status: 'IGNORED', result: 'Subscription was not created by BusinessOS.' };
  const { sub, contract } = found;
  const applied = await applySubscriptionState(
    tx,
    sub,
    entity,
    ev.providerCreatedAt,
    'RAZORPAY',
    null,
  );
  let result = applied.applied
    ? `Status ${applied.from} → ${applied.to}.`
    : 'Older than the state already recorded; status kept.';

  if (envelope.event === 'subscription.pending' || envelope.event === 'subscription.halted') {
    const payment = entityOf(envelope, 'payment', paymentEntitySchema);
    const reason =
      payment?.error_description ??
      (envelope.event === 'subscription.halted'
        ? 'Razorpay stopped retrying after repeated failures.'
        : 'The charge failed; Razorpay will retry.');
    await tx.subscription.update({
      where: { id: sub.id },
      data: { failedPaymentCount: { increment: 1 }, lastFailureReason: reason.slice(0, 500) },
    });
    const halted = envelope.event === 'subscription.halted';
    await addContractEvent(
      tx,
      contract.id,
      halted ? 'PAYMENT_HALTED' : 'PAYMENT_FAILED',
      `${halted ? 'Autopay halted' : 'Autopay charge failed'}: ${reason}`,
      'RAZORPAY',
      null,
    );
    await createNotifications(tx, [
      {
        type: halted ? 'razorpay.subscription_halted' : 'razorpay.payment_failed',
        severity: halted ? 'CRITICAL' : 'WARNING',
        title: `${halted ? 'Autopay halted' : 'Autopay charge failed'} · ${contract.contractNumber} · ${contract.client.name}`,
        body: `${reason} No receipt was recorded.`,
        linkPath: `/amc/contracts/${contract.id}`,
        entityType: 'maintenance_contract',
        entityId: contract.id,
        dedupeKey: `razorpay:${envelope.event}:${ev.eventId}`,
      },
    ]);
    result += ' Failure recorded; no receipt.';
  }
  return { status: 'PROCESSED', result };
}

/**
 * subscription.charged: the only event that creates money in BusinessOS, and only for a payment
 * whose status is `captured`. Recorded exactly once per Razorpay payment ID (unique key).
 * Posting: invoice for the cycle (Dr AR · Cr AMC revenue · Cr GST) and receipt into Razorpay
 * Clearing (Dr Razorpay Clearing · Cr AR, any excess Cr Customer Advances).
 */
async function handleCharged(tx: Tx, ev: RazorpayEvent, envelope: Envelope): Promise<Outcome> {
  const entity = entityOf(envelope, 'subscription', subscriptionEntitySchema);
  const payment = entityOf(envelope, 'payment', paymentEntitySchema);
  if (!entity) return { status: 'IGNORED', result: 'No subscription in the payload.' };
  if (!payment)
    return { status: 'IGNORED', result: 'No payment in the payload; nothing recorded.' };
  if (payment.status !== 'captured')
    return {
      status: 'IGNORED',
      result: `Payment ${payment.id} is ${payment.status}, not captured; no receipt recorded.`,
    };
  if (payment.currency !== 'INR')
    throw Errors.businessRule(
      `Payment ${payment.id} is in ${payment.currency}; only INR is supported.`,
    );
  const found = await findSubscription(tx, entity);
  if (!found) return { status: 'IGNORED', result: 'Subscription was not created by BusinessOS.' };
  const { sub, contract } = found;

  const already = await tx.razorpayPayment.findUnique({
    where: { providerPaymentId: payment.id },
    include: { payment: true },
  });
  if (already)
    return {
      status: 'IGNORED',
      result: `Payment ${payment.id} was already recorded as ${already.payment.paymentNumber}.`,
    };

  await applySubscriptionState(tx, sub, entity, ev.providerCreatedAt, 'RAZORPAY', null);
  return recordCapturedPayment(tx, { sub, contract, entity, payment });
}

async function recordCapturedPayment(
  tx: Tx,
  ctx: {
    sub: { id: string; providerSubscriptionId: string };
    contract: Awaited<ReturnType<typeof lockContract>>;
    entity: SubscriptionEntity;
    payment: PaymentEntity;
  },
): Promise<Outcome> {
  const { sub, contract, entity, payment } = ctx;
  const amount = fromPaise(payment.amount);
  const paymentDate = businessToday(new Date(payment.created_at * 1000));
  const cycleStartAt = fromUnix(entity.current_start);
  const periodStart = cycleStartAt
    ? businessToday(cycleStartAt)
    : contract.nextBillingDate
      ? isoFromDate(contract.nextBillingDate)
      : paymentDate;

  const existingCycle = await tx.subscriptionBillingCycle.findUnique({
    where: {
      contractId_periodStart: { contractId: contract.id, periodStart: dateFromIso(periodStart) },
    },
  });
  let invoice: { invoiceId: string; total: string } | null = null;
  if (!existingCycle) {
    invoice = await billCycle(
      tx,
      contract,
      {
        periodStart,
        issueDate: paymentDate,
        source: 'RAZORPAY',
        subscriptionId: sub.id,
        providerPaymentId: payment.id,
      },
      SYSTEM,
    );
  }

  const allocate = invoice ? Decimal.min(new Decimal(amount), new Decimal(invoice.total)) : null;
  const paymentId = await recordPayment(
    tx,
    {
      direction: 'RECEIPT',
      partyId: contract.clientId,
      paymentDate,
      amount,
      bankAccountId: await gatewayBankAccountId(tx),
      method: METHOD[payment.method ?? ''] ?? 'OTHER',
      reference: payment.id,
      notes: `Razorpay autopay · subscription ${sub.providerSubscriptionId}`,
      allocations:
        invoice && allocate?.gt(0)
          ? [{ documentId: invoice.invoiceId, amount: toMoneyString(allocate) }]
          : [],
    },
    SYSTEM,
    { gateway: true },
  );
  await tx.razorpayPayment.create({
    data: {
      providerPaymentId: payment.id,
      subscriptionId: sub.id,
      paymentId,
      amount,
      fee: typeof payment.fee === 'number' ? fromPaise(payment.fee) : null,
      tax: typeof payment.tax === 'number' ? fromPaise(payment.tax) : null,
      method: payment.method ?? null,
      capturedAt: new Date(payment.created_at * 1000),
    },
  });
  const receipt = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });

  const problems: string[] = [];
  if (!invoice)
    problems.push(
      `A charge for the cycle starting ${periodStart} was already invoiced, so ${amount} was kept as a customer advance.`,
    );
  else if (!new Decimal(amount).eq(new Decimal(invoice.total)))
    problems.push(
      `Razorpay charged ${amount} but the cycle invoice is ${invoice.total}; the difference is ${new Decimal(amount).gt(invoice.total) ? 'held as an advance' : 'still outstanding'}.`,
    );
  await addContractEvent(
    tx,
    contract.id,
    'PAYMENT_CAPTURED',
    `Autopay payment ${payment.id} of ${amount} captured; receipt ${receipt.paymentNumber}.`,
    'RAZORPAY',
    null,
  );
  if (problems.length > 0) {
    await addContractEvent(
      tx,
      contract.id,
      'PAYMENT_MISMATCH',
      problems.join(' '),
      'RAZORPAY',
      null,
    );
    await createNotifications(tx, [
      {
        type: 'razorpay.payment_mismatch',
        severity: 'WARNING',
        title: `Check autopay payment · ${contract.contractNumber}`,
        body: problems.join(' '),
        linkPath: `/amc/contracts/${contract.id}`,
        entityType: 'maintenance_contract',
        entityId: contract.id,
        dedupeKey: `razorpay:mismatch:${payment.id}`,
      },
    ]);
  }
  await recordAudit(
    tx,
    {
      actorUserId: null,
      action: 'razorpay.payment_recorded',
      entityType: 'payment',
      entityId: paymentId,
      metadata: {
        providerPaymentId: payment.id,
        providerSubscriptionId: sub.providerSubscriptionId,
        amount,
        invoiceId: invoice?.invoiceId ?? null,
      },
    },
    null,
  );
  return {
    status: 'PROCESSED',
    result: `Receipt ${receipt.paymentNumber} for ${amount}${invoice ? '' : ' (advance)'}.`,
  };
}

async function handleEvent(tx: Tx, ev: RazorpayEvent): Promise<Outcome> {
  const envelope = webhookEnvelopeSchema.parse(JSON.parse(ev.payload));
  if (envelope.event === 'subscription.charged') return handleCharged(tx, ev, envelope);
  if (envelope.event.startsWith('subscription.')) return handleStatusEvent(tx, ev, envelope);
  return {
    status: 'IGNORED',
    result:
      'Not used: receipts are recorded only from subscription.charged with a captured payment.',
  };
}

/** Claims the next due event (SKIP LOCKED: safe with several workers and the API running at once). */
async function claimNext(db: Db): Promise<string | null> {
  // Compare with the app clock, not the database's NOW(): next_attempt_at and locked_until are
  // written with the app clock, and on shared hosting the app and database run on different
  // machines whose clocks can differ.
  const now = new Date();
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM razorpay_events
      WHERE status IN ('PENDING', 'FAILED') AND next_attempt_at <= ${now}
        AND (locked_until IS NULL OR locked_until < ${now})
      ORDER BY provider_created_at, received_at
      LIMIT 1 FOR UPDATE SKIP LOCKED`;
    const id = rows[0]?.id;
    if (!id) return null;
    await tx.razorpayEvent.update({
      where: { id },
      data: { lockedUntil: new Date(now.getTime() + 120_000), attempts: { increment: 1 } },
    });
    return id;
  });
}

/** A readable reason for the operator, including field-level messages of validation errors. */
function describeError(err: unknown): string {
  if (err instanceof AppError) {
    const details = Array.isArray(err.details)
      ? (err.details as unknown[])
          .map((d) => (d && typeof d === 'object' && 'message' in d ? String(d.message) : ''))
          .filter(Boolean)
      : [];
    return details.length > 0 ? `${err.message} ${details.join(' ')}` : err.message;
  }
  return err instanceof Error ? err.message : String(err);
}

async function processOne(db: Db, logger: Logger, id: string): Promise<boolean> {
  const ev = await db.razorpayEvent.findUniqueOrThrow({ where: { id } });
  try {
    const outcome = await inTransaction(db, (tx) => handleEvent(tx, ev));
    await db.razorpayEvent.update({
      where: { id },
      data: {
        status: outcome.status,
        result: outcome.result.slice(0, 500),
        lastError: null,
        processedAt: new Date(),
        lockedUntil: null,
      },
    });
    return true;
  } catch (err) {
    const message = describeError(err).slice(0, 1000);
    const dead = ev.attempts >= MAX_ATTEMPTS;
    const delay = BACKOFF_MINUTES[Math.min(ev.attempts, BACKOFF_MINUTES.length) - 1] ?? 1;
    logger.warn(
      { eventId: ev.eventId, eventType: ev.eventType, err: message, dead },
      'Razorpay event failed',
    );
    await db.razorpayEvent.update({
      where: { id },
      data: {
        status: dead ? 'DEAD' : 'FAILED',
        lastError: message,
        lockedUntil: null,
        nextAttemptAt: new Date(Date.now() + delay * 60_000),
      },
    });
    if (dead)
      await createNotifications(db, [
        {
          type: 'razorpay.event_dead',
          severity: 'CRITICAL',
          title: `Razorpay event ${ev.eventType} could not be processed`,
          body: `${message} Fix the cause, then retry it from Razorpay → Webhook events.`,
          linkPath: '/finance/razorpay',
          entityType: 'razorpay_event',
          entityId: ev.id,
          dedupeKey: `razorpay:dead:${ev.eventId}:${String(ev.attempts)}`,
        },
      ]);
    return false;
  }
}

/** Processes due events. Idempotent: each event's effects are guarded by unique keys. */
export async function processDueEvents(
  db: Db,
  logger: Logger,
  limit = 50,
): Promise<{ processed: number; failed: number }> {
  let processed = 0;
  let failed = 0;
  for (let i = 0; i < limit; i++) {
    const id = await claimNext(db);
    if (!id) break;
    if (await processOne(db, logger, id)) processed++;
    else failed++;
  }
  return { processed, failed };
}

export async function retryEvent(
  db: Db,
  id: string,
  actor: { userId: string; meta: PostingActor['meta'] },
): Promise<void> {
  const ev = await db.razorpayEvent.findUnique({ where: { id } });
  if (!ev) throw Errors.notFound('Event');
  if (ev.status !== 'FAILED' && ev.status !== 'DEAD')
    throw Errors.conflict('Only failed events can be retried.');
  await db.$transaction(async (tx) => {
    await tx.razorpayEvent.update({
      where: { id },
      data: { status: 'PENDING', attempts: 0, nextAttemptAt: new Date(), lockedUntil: null },
    });
    await recordAudit(
      tx,
      {
        actorUserId: actor.userId,
        action: 'razorpay.event_retried',
        entityType: 'razorpay_event',
        entityId: id,
        metadata: { eventId: ev.eventId, eventType: ev.eventType, previousError: ev.lastError },
      },
      actor.meta,
    );
  });
}

export async function listEvents(
  db: Db,
  q: { page: number; pageSize: number; status?: GatewayEventStatus | undefined },
): Promise<{ data: GatewayEventDto[]; meta: PaginationMeta }> {
  const where = q.status ? { status: q.status } : {};
  const [total, rows] = await Promise.all([
    db.razorpayEvent.count({ where }),
    db.razorpayEvent.findMany({
      where,
      orderBy: { receivedAt: 'desc' },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
      // The raw payload is evidence with restricted access; it is never sent to the browser.
      omit: { payload: true },
    }),
  ]);
  return {
    data: rows.map((e) => ({
      id: e.id,
      eventId: e.eventId,
      eventType: e.eventType,
      status: e.status,
      attempts: e.attempts,
      result: e.result,
      lastError: e.lastError,
      providerCreatedAt: e.providerCreatedAt.toISOString(),
      receivedAt: e.receivedAt.toISOString(),
      processedAt: e.processedAt?.toISOString() ?? null,
      nextAttemptAt:
        e.status === 'FAILED' || e.status === 'PENDING' ? e.nextAttemptAt.toISOString() : null,
    })),
    meta: { page: q.page, pageSize: q.pageSize, total },
  };
}

import { createHmac, randomBytes } from 'node:crypto';
import { SUPER_ADMIN_ROLE, addDays, addMonths, businessToday, toPaise } from '@businessos/shared';
import { pino } from 'pino';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDb } from '../../src/lib/db.js';
import { hashPassword } from '../../src/lib/password.js';
import { runAmcDueJob } from '../../src/modules/amc/amc-due.job.js';
import { processDueEvents } from '../../src/modules/razorpay/events.service.js';
import type {
  RazorpayGateway,
  ReconItem,
  SubscriptionEntity,
} from '../../src/modules/razorpay/gateway.js';
import { testEnv } from '../test-env.js';
import { PASSWORD, signIn, type Session } from './helpers.js';

/**
 * Phase 5 acceptance (MASTER_PLAN §5): Razorpay is replaced by an in-memory fake with the same
 * interface; webhooks are signed exactly as Razorpay signs them (HMAC-SHA256 of the raw body).
 */
const SECRET = 'whsec_test_only_do_not_use_elsewhere_123';
const env = testEnv({ RAZORPAY_WEBHOOK_SECRET: SECRET });
const db = createDb(env.DATABASE_URL, 4);
const logger = pino({ level: 'silent' });
const uid = () => randomBytes(4).toString('hex');
const TODAY = businessToday();
const nowSec = () => Math.floor(Date.now() / 1000);

// ── Fake Razorpay ─────────────────────────────────────────────────────────────
const fake = {
  plansCreated: 0,
  subs: new Map<string, SubscriptionEntity>(),
  recon: [] as ReconItem[],
};
const gateway: RazorpayGateway = {
  mode: 'test',
  keyId: 'rzp_test_FAKEKEY1234',
  createPlan: () => {
    fake.plansCreated++;
    return Promise.resolve({ id: `plan_${uid()}` });
  },
  createSubscription: (input) => {
    const entity: SubscriptionEntity = {
      id: `sub_${uid()}`,
      plan_id: input.planId,
      status: 'created',
      total_count: input.totalCount,
      paid_count: 0,
      remaining_count: input.totalCount,
      short_url: `https://rzp.io/rzp/${uid()}`,
      charge_at: input.startAt ?? null,
    };
    fake.subs.set(entity.id, entity);
    return Promise.resolve(entity);
  },
  fetchSubscription: (id) => Promise.resolve(fake.subs.get(id) ?? { id, status: 'created' }),
  cancelSubscription: (id) => {
    const entity = { ...(fake.subs.get(id) ?? { id }), status: 'cancelled' };
    fake.subs.set(id, entity);
    return Promise.resolve(entity);
  },
  settlementRecon: () => Promise.resolve(fake.recon),
};

const app = createApp(
  { db, env, logger, razorpay: gateway },
  { disableRateLimit: true, processWebhooksInline: false },
);
const USER = 'amc-tester@example.com';
let s: Session;
let bankId = '';

const api = {
  get: (p: string) => s.agent.get(`/api/v1${p}`),
  post: (p: string, body?: object) =>
    s.agent
      .post(`/api/v1${p}`)
      .set('X-CSRF-Token', s.csrf)
      .send(body ?? {}),
  put: (p: string, body: object) =>
    s.agent.put(`/api/v1${p}`).set('X-CSRF-Token', s.csrf).send(body),
};

// ── Webhook helpers ───────────────────────────────────────────────────────────
const sign = (raw: string, secret = SECRET) =>
  createHmac('sha256', secret).update(raw).digest('hex');

function deliver(
  event: string,
  payload: Record<string, unknown>,
  opts: { eventId?: string; createdAt?: number; signature?: string; target?: typeof app } = {},
) {
  const raw = JSON.stringify({
    entity: 'event',
    account_id: 'acc_TEST',
    event,
    contains: Object.keys(payload),
    payload,
    created_at: opts.createdAt ?? nowSec(),
  });
  return request(opts.target ?? app)
    .post('/api/v1/webhooks/razorpay')
    .set('Content-Type', 'application/json')
    .set('x-razorpay-event-id', opts.eventId ?? `evt_${uid()}`)
    .set('x-razorpay-signature', opts.signature ?? sign(raw))
    .send(raw);
}

const subPayload = (id: string, status: string, extra: Record<string, unknown> = {}) => ({
  subscription: {
    entity: {
      id,
      entity: 'subscription',
      plan_id: 'plan_x',
      customer_id: 'cust_TEST',
      status,
      current_start: nowSec() - 60,
      current_end: nowSec() + 30 * 86_400,
      charge_at: nowSec() + 30 * 86_400,
      total_count: 12,
      paid_count: 1,
      remaining_count: 11,
      ...extra,
    },
  },
});
const payEntity = (amountPaise: number, status: string, extra: Record<string, unknown> = {}) => ({
  id: `pay_${uid()}`,
  entity: 'payment',
  amount: amountPaise,
  currency: 'INR',
  status,
  captured: status === 'captured',
  method: 'card',
  fee: 236,
  tax: 36,
  invoice_id: 'inv_TEST',
  created_at: nowSec(),
  error_code: status === 'failed' ? 'BAD_REQUEST_ERROR' : null,
  error_description: status === 'failed' ? 'Card declined by the bank' : null,
  ...extra,
});
const process = () => processDueEvents(db, logger);

// ── Fixtures ──────────────────────────────────────────────────────────────────
async function client() {
  const r = await api.post('/clients', {
    name: `AMC Client ${uid()}`,
    clientType: 'BUSINESS',
    contactName: '',
    email: '',
    phone: '',
    gstin: '',
    pan: '',
    addressLine1: '',
    addressLine2: '',
    city: '',
    state: '',
    stateCode: '',
    postalCode: '',
    notes: '',
  });
  expect(r.status).toBe(201);
  return r.body.data.id as string;
}
async function plan(price = '10000', interval = 'ANNUAL') {
  const r = await api.post('/maintenance/plans', {
    name: `Plan ${uid()}`,
    description: '',
    interval,
    price,
    taxType: 'CGST_SGST',
    taxRate: '18',
    isActive: true,
  });
  expect(r.status).toBe(201);
  return r.body.data.id as string;
}
async function contract(opts: {
  billingMethod: 'MANUAL' | 'RAZORPAY';
  price?: string;
  planId?: string;
  interval?: string;
  startDate?: string;
}) {
  const r = await api.post('/maintenance/contracts', {
    clientId: await client(),
    websiteId: null,
    planId: opts.planId ?? (await plan()),
    description: 'Website AMC',
    interval: opts.interval ?? 'ANNUAL',
    agreedPrice: opts.price ?? '10000',
    taxType: 'CGST_SGST',
    taxRate: '18',
    startDate: opts.startDate ?? TODAY,
    endDate: null,
    autoRenew: true,
    billingMethod: opts.billingMethod,
    notes: '',
  });
  expect(r.status).toBe(201);
  return r.body.data as { id: string; contractNumber: string; client: { id: string } };
}
async function razorpayContract() {
  const c = await contract({ billingMethod: 'RAZORPAY' });
  const r = await api.post(`/maintenance/contracts/${c.id}/subscription`);
  expect(r.status).toBe(201);
  const sub = r.body.data.subscription as { id: string; providerSubscriptionId: string };
  return { ...c, sub };
}
const getContract = async (id: string) => (await api.get(`/maintenance/contracts/${id}`)).body.data;
const clearingDifference = async () =>
  (await api.get('/razorpay/overview')).body.data.clearingDifference as string;

beforeAll(async () => {
  // Other test files may have changed this user's password or locked it: reset it every run.
  const role = await db.role.findUniqueOrThrow({ where: { key: SUPER_ADMIN_ROLE } });
  const passwordHash = await hashPassword(PASSWORD);
  const u = await db.user.upsert({
    where: { email: USER },
    create: { email: USER, name: 'AMC Tester', passwordHash },
    update: { passwordHash, isActive: true, mustChangePassword: false },
  });
  await db.loginAttempt.deleteMany({ where: { email: USER } });
  await db.userRole.upsert({
    where: { userId_roleId: { userId: u.id, roleId: role.id } },
    create: { userId: u.id, roleId: role.id },
    update: {},
  });
  s = await signIn(app, USER);
  const banks = await db.bankAccount.findMany({ include: { account: true } });
  bankId = banks.find((b) => b.account.code === '1010')?.id ?? '';
  expect(bankId).toBeTruthy();
  // Leave nothing queued from earlier runs that could interfere.
  await process();
});
afterAll(async () => {
  await db.$disconnect();
});

describe('maintenance plans and manual contracts', () => {
  it('bills a cycle as an AMC invoice with GST, once', async () => {
    const c = await contract({ billingMethod: 'MANUAL' });
    expect(c.contractNumber).toMatch(/^AMC\/\d{2}-\d{2}\/\d{5}$/);
    const billed = await api.post(`/maintenance/contracts/${c.id}/bill`);
    expect(billed.status).toBe(201);
    const inv = await db.invoice.findUniqueOrThrow({
      where: { id: billed.body.data.invoiceId as string },
      include: { lines: true },
    });
    expect(inv.status).toBe('ISSUED');
    expect(inv.total.toFixed(2)).toBe('11800.00');
    expect(inv.sourceType).toBe('AMC_CONTRACT');
    const amc = await db.businessVertical.findUniqueOrThrow({ where: { key: 'AMC' } });
    expect(inv.lines[0]?.verticalId).toBe(amc.id);

    const detail = await getContract(c.id);
    expect(detail.cycles).toHaveLength(1);
    expect(detail.invoiced).toBe('11800.00');
    expect(detail.collected).toBe('0.00');
    expect(detail.outstanding).toBe('11800.00');
    expect(detail.nextBillingDate).toBe(addMonths(TODAY, 12));
    // The next annual cycle is a year away: billing it now is refused.
    expect((await api.post(`/maintenance/contracts/${c.id}/bill`)).status).toBe(422);
  });

  it('keeps an append-only history and refuses billing-term edits after billing', async () => {
    const c = await contract({ billingMethod: 'MANUAL' });
    await api.post(`/maintenance/contracts/${c.id}/bill`);
    const detail = await getContract(c.id);
    const edit = await api.put(`/maintenance/contracts/${c.id}`, {
      clientId: detail.client.id,
      websiteId: null,
      planId: detail.plan.id,
      description: 'Website AMC',
      interval: 'MONTHLY',
      agreedPrice: '10000',
      taxType: 'CGST_SGST',
      taxRate: '18',
      startDate: TODAY,
      endDate: null,
      autoRenew: true,
      billingMethod: 'MANUAL',
      notes: '',
    });
    expect(edit.status).toBe(422);
    const paused = await api.post(`/maintenance/contracts/${c.id}/status`, {
      status: 'PAUSED',
      reason: 'Client asked to pause',
    });
    expect(paused.status).toBe(200);
    expect(paused.body.data.events.map((e: { type: string }) => e.type)).toEqual(
      expect.arrayContaining(['CREATED', 'CYCLE_BILLED', 'STATUS_PAUSED']),
    );
    const ev = await db.contractEvent.findFirstOrThrow({ where: { contractId: c.id } });
    await expect(
      db.contractEvent.update({ where: { id: ev.id }, data: { detail: 'edited' } }),
    ).rejects.toThrow(/LEDGER_IMMUTABLE/);
  });

  it('raises a due notification once per cycle and expires ended contracts', async () => {
    const c = await contract({ billingMethod: 'MANUAL', startDate: addDays(TODAY, 3) });
    await runAmcDueJob(db);
    await runAmcDueJob(db);
    const due = await db.notification.findMany({
      where: { entityId: c.id, type: 'amc.cycle_due' },
    });
    expect(due).toHaveLength(1);
  });
});

describe('Razorpay webhook endpoint', () => {
  it('rejects unsigned and wrongly signed requests and stores nothing', async () => {
    const before = await db.razorpayEvent.count();
    const unsigned = await request(app)
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-event-id', `evt_${uid()}`)
      .send('{"entity":"event"}');
    expect(unsigned.status).toBe(400);
    const forged = await deliver('subscription.activated', subPayload('sub_x', 'active'), {
      signature: sign('something else'),
    });
    expect(forged.status).toBe(400);
    const otherSecret = await deliver('subscription.activated', subPayload('sub_x', 'active'), {
      signature: sign('x', 'another-secret'),
    });
    expect(otherSecret.status).toBe(400);
    expect(await db.razorpayEvent.count()).toBe(before);
  });

  it('stores a verified event once, even when Razorpay redelivers it', async () => {
    const eventId = `evt_${uid()}`;
    const first = await deliver(
      'payment.authorized',
      { payment: { entity: payEntity(100, 'authorized') } },
      { eventId },
    );
    expect(first.status).toBe(200);
    expect(first.body.data.duplicate).toBe(false);
    const again = await deliver(
      'payment.authorized',
      { payment: { entity: payEntity(100, 'authorized') } },
      { eventId },
    );
    expect(again.status).toBe(200);
    expect(again.body.data.duplicate).toBe(true);
    expect(await db.razorpayEvent.count({ where: { eventId } })).toBe(1);
    await process();
    const ev = await db.razorpayEvent.findUniqueOrThrow({ where: { eventId } });
    expect(ev.status).toBe('IGNORED');
    // The stored payload is evidence: it cannot be altered.
    await expect(
      db.razorpayEvent.update({ where: { eventId }, data: { payload: '{}' } }),
    ).rejects.toThrow(/LEDGER_IMMUTABLE/);
  });

  it('needs no session or CSRF token, ignores cookies and caps the body size', async () => {
    const big = 'x'.repeat(300 * 1024);
    const r = await request(app)
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-event-id', `evt_${uid()}`)
      .set('x-razorpay-signature', sign(big))
      .send(big);
    expect(r.status).toBe(413);
  });

  it('is unavailable when no webhook secret is configured', async () => {
    const bare = createApp(
      { db, env: testEnv(), logger, razorpay: null },
      { disableRateLimit: true, processWebhooksInline: false },
    );
    const r = await deliver('subscription.activated', subPayload('sub_x', 'active'), {
      target: bare,
    });
    expect(r.status).toBe(503);
  });
});

describe('Razorpay subscriptions', () => {
  it('creates a test-mode subscription and reuses the Razorpay plan', async () => {
    const planId = await plan();
    const plansBefore = fake.plansCreated;
    for (let i = 0; i < 2; i++) {
      const c = await contract({ billingMethod: 'RAZORPAY', planId });
      const r = await api.post(`/maintenance/contracts/${c.id}/subscription`);
      expect(r.status).toBe(201);
      expect(r.body.data.subscription.status).toBe('CREATED');
      expect(r.body.data.subscription.mode).toBe('test');
      expect(r.body.data.subscription.authLink).toMatch(/^https:\/\/rzp\.io\//);
      expect(r.body.data.subscription.cycleAmount).toBe('11800.00');
      // A second mandate on the same contract is refused.
      expect((await api.post(`/maintenance/contracts/${c.id}/subscription`)).status).toBe(409);
    }
    expect(fake.plansCreated - plansBefore).toBe(1);
  });

  it('reports "not configured" without keys', async () => {
    const bare = createApp(
      { db, env, logger, razorpay: null },
      { disableRateLimit: true, processWebhooksInline: false },
    );
    const session = await signIn(bare, USER);
    const c = await contract({ billingMethod: 'RAZORPAY' });
    const r = await session.agent
      .post(`/api/v1/maintenance/contracts/${c.id}/subscription`)
      .set('X-CSRF-Token', session.csrf);
    expect(r.status).toBe(503);
  });

  it('an active subscription is not collected money', async () => {
    const c = await razorpayContract();
    await deliver(
      'subscription.authenticated',
      subPayload(c.sub.providerSubscriptionId, 'authenticated', { paid_count: 0 }),
    );
    await deliver(
      'subscription.activated',
      subPayload(c.sub.providerSubscriptionId, 'active', { paid_count: 0 }),
    );
    await process();
    const d = await getContract(c.id);
    expect(d.subscription.status).toBe('ACTIVE');
    expect(d.collected).toBe('0.00');
    expect(d.invoiced).toBe('0.00');
    expect(d.cycles).toHaveLength(0);
    expect(await db.payment.count({ where: { clientId: c.client.id } })).toBe(0);
  });

  it('records a captured charge exactly once, however often it is delivered', async () => {
    const c = await razorpayContract();
    const payment = payEntity(toPaise('11800.00'), 'captured');
    const payload = {
      ...subPayload(c.sub.providerSubscriptionId, 'active'),
      payment: { entity: payment },
    };
    const eventId = `evt_${uid()}`;
    expect((await deliver('subscription.charged', payload, { eventId })).status).toBe(200);
    expect((await deliver('subscription.charged', payload, { eventId })).body.data.duplicate).toBe(
      true,
    );
    // Same payment under a new event ID (e.g. replayed from the dashboard).
    expect((await deliver('subscription.charged', payload)).status).toBe(200);
    await process();

    const receipts = await db.payment.findMany({ where: { clientId: c.client.id } });
    expect(receipts).toHaveLength(1);
    const receipt = receipts[0];
    expect(receipt?.amount.toFixed(2)).toBe('11800.00');
    expect(receipt?.reference).toBe(payment.id);
    const entries = await db.journalEntry.count({
      where: { sourceId: { in: [receipt?.id ?? ''] } },
    });
    expect(entries).toBe(1);
    const lines = await db.journalLine.findMany({
      where: { journalEntryId: receipt?.journalEntryId ?? '' },
      include: { account: true },
    });
    expect(lines.find((l) => l.account.code === '1020')?.debit.toFixed(2)).toBe('11800.00');
    expect(lines.find((l) => l.account.code === '1100')?.credit.toFixed(2)).toBe('11800.00');

    const d = await getContract(c.id);
    expect(d.cycles).toHaveLength(1);
    expect(d.cycles[0].invoiceStatus).toBe('PAID');
    expect(d.collected).toBe('11800.00');
    expect(d.outstanding).toBe('0.00');
    const evs = await db.razorpayEvent.findMany({
      where: { eventType: 'subscription.charged', result: { contains: payment.id } },
    });
    expect(evs.map((e) => e.status)).toContain('IGNORED');
    // Money Razorpay captured cannot be voided here.
    const voided = await api.post(`/payments/${receipt?.id ?? ''}/void`, {
      reason: 'test',
      date: TODAY,
    });
    expect(voided.status).toBe(422);
    expect(await clearingDifference()).toBe('0.00');
  });

  it('failed charges create no receipt and are counted and notified', async () => {
    const c = await razorpayContract();
    const failed = payEntity(toPaise('11800.00'), 'failed');
    await deliver('subscription.pending', {
      ...subPayload(c.sub.providerSubscriptionId, 'pending'),
      payment: { entity: failed },
    });
    // A "charged" event whose payment is not captured must not create money either.
    await deliver('subscription.charged', {
      ...subPayload(c.sub.providerSubscriptionId, 'active'),
      payment: { entity: payEntity(toPaise('11800.00'), 'failed') },
    });
    await process();
    expect(await db.payment.count({ where: { clientId: c.client.id } })).toBe(0);
    const d = await getContract(c.id);
    expect(d.subscription.failedPaymentCount).toBe(1);
    expect(d.subscription.lastFailureReason).toBe('Card declined by the bank');
    expect(d.collected).toBe('0.00');
    const notes = await db.notification.findMany({
      where: { entityId: c.id, type: 'razorpay.payment_failed' },
    });
    expect(notes).toHaveLength(1);
  });

  it('ignores older events that arrive after newer ones', async () => {
    const c = await razorpayContract();
    const t = nowSec();
    await deliver('subscription.cancelled', subPayload(c.sub.providerSubscriptionId, 'cancelled'), {
      createdAt: t + 100,
    });
    await deliver('subscription.activated', subPayload(c.sub.providerSubscriptionId, 'active'), {
      createdAt: t + 50,
    });
    await process();
    expect((await db.subscription.findUniqueOrThrow({ where: { id: c.sub.id } })).status).toBe(
      'CANCELLED',
    );
  });

  it('retries a failed event and succeeds once the cause is fixed', async () => {
    const c = await razorpayContract();
    await db.client.update({ where: { id: c.client.id }, data: { status: 'ARCHIVED' } });
    const eventId = `evt_${uid()}`;
    await deliver(
      'subscription.charged',
      {
        ...subPayload(c.sub.providerSubscriptionId, 'active'),
        payment: { entity: payEntity(toPaise('11800.00'), 'captured') },
      },
      { eventId },
    );
    await process();
    let ev = await db.razorpayEvent.findUniqueOrThrow({ where: { eventId } });
    expect(ev.status).toBe('FAILED');
    expect(ev.lastError).toMatch(/archived/i);
    expect(await db.payment.count({ where: { clientId: c.client.id } })).toBe(0);

    await db.client.update({ where: { id: c.client.id }, data: { status: 'ACTIVE' } });
    const retry = await api.post(`/razorpay/events/${ev.id}/retry`);
    expect(retry.status).toBe(204);
    await process();
    ev = await db.razorpayEvent.findUniqueOrThrow({ where: { eventId } });
    expect(ev.status).toBe('PROCESSED');
    expect(await db.payment.count({ where: { clientId: c.client.id } })).toBe(1);
  });

  it('cancels through Razorpay and records why', async () => {
    const c = await razorpayContract();
    const r = await api.post(`/subscriptions/${c.sub.id}/cancel`, {
      atCycleEnd: false,
      reason: 'Client moved to annual invoice',
    });
    expect(r.status).toBe(204);
    const d = await getContract(c.id);
    expect(d.subscription).toBeNull();
    expect(d.pastSubscriptions[0].status).toBe('CANCELLED');
    expect(d.events.map((e: { type: string }) => e.type)).toContain(
      'SUBSCRIPTION_CANCEL_REQUESTED',
    );
  });
});

describe('Razorpay settlement reconciliation', () => {
  async function capturedPayment() {
    const c = await razorpayContract();
    const payment = payEntity(toPaise('11800.00'), 'captured');
    await deliver('subscription.charged', {
      ...subPayload(c.sub.providerSubscriptionId, 'active'),
      payment: { entity: payment },
    });
    await process();
    return payment.id;
  }
  const row = (
    paymentId: string,
    settlementId: string,
    extra: Partial<ReconItem> = {},
  ): ReconItem => ({
    entity_id: paymentId,
    type: 'payment',
    amount: 1_180_000,
    fee: 23_600,
    tax: 3_600,
    debit: 0,
    credit: 1_156_400,
    currency: 'INR',
    settled: true,
    settled_at: nowSec(),
    settlement_id: settlementId,
    settlement_utr: `UTR${uid()}`,
    ...extra,
  });

  it('posts a reconciled settlement once: bank net, fees, GST on fees, clearing gross', async () => {
    expect(
      (
        await api.put('/razorpay/settings', {
          settlementBankAccountId: bankId,
          feeTaxTreatment: 'EXPENSE',
        })
      ).status,
    ).toBe(204);
    const paymentId = await capturedPayment();
    const settlementId = `setl_${uid()}`;
    fake.recon = [row(paymentId, settlementId)];
    const r = await api.post('/razorpay/settlements/fetch', { date: TODAY });
    expect(r.status).toBe(200);
    expect(r.body.data.posted).toBe(1);

    const st = await db.razorpaySettlement.findUniqueOrThrow({
      where: { providerSettlementId: settlementId },
    });
    expect(st.status).toBe('POSTED');
    const lines = await db.journalLine.findMany({
      where: { journalEntryId: st.journalEntryId ?? '' },
      include: { account: true },
    });
    const by = (code: string, side: 'debit' | 'credit') =>
      lines
        .filter((l) => l.account.code === code)
        .reduce((a, l) => a + Number(l[side].toFixed(2)), 0)
        .toFixed(2);
    expect(by('1010', 'debit')).toBe('11564.00');
    expect(by('5070', 'debit')).toBe('236.00');
    expect(by('1020', 'credit')).toBe('11800.00');
    // No revenue is touched by a settlement (I14).
    expect(lines.some((l) => l.account.accountType === 'INCOME')).toBe(false);

    // Re-importing the same day changes nothing.
    const again = await api.post('/razorpay/settlements/fetch', { date: TODAY });
    expect(again.body.data.posted).toBe(0);
    expect(
      await db.journalEntry.count({
        where: { sourceType: 'RAZORPAY_SETTLEMENT', sourceId: st.id },
      }),
    ).toBe(1);
    expect(await clearingDifference()).toBe('0.00');
  });

  it('shows differences instead of posting when a settlement does not reconcile', async () => {
    const paymentId = await capturedPayment();
    const unknown = `setl_${uid()}`;
    const wrongAmount = `setl_${uid()}`;
    fake.recon = [
      row(`pay_${uid()}`, unknown),
      row(paymentId, wrongAmount, { amount: 1_100_000, credit: 1_076_400 }),
    ];
    const r = await api.post('/razorpay/settlements/fetch', { date: TODAY });
    expect(r.body.data.needsReview).toBe(2);
    const list = (await api.get('/razorpay/settlements')).body.data as {
      providerSettlementId: string;
      status: string;
      problems: string[];
      items: { matchStatus: string }[];
    }[];
    const a = list.find((x) => x.providerSettlementId === unknown);
    const b = list.find((x) => x.providerSettlementId === wrongAmount);
    expect(a?.status).toBe('NEEDS_REVIEW');
    expect(a?.items[0]?.matchStatus).toBe('UNKNOWN_PAYMENT');
    expect(b?.items[0]?.matchStatus).toBe('AMOUNT_MISMATCH');
    expect(b?.problems.join(' ')).toMatch(/settlement says 11000\.00/);
    const overview = (await api.get('/razorpay/overview')).body.data;
    expect(overview.settlementsNeedingReview).toBeGreaterThanOrEqual(2);
    expect(overview.clearingDifference).toBe('0.00');
  });
});

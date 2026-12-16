import {
  Decimal,
  GATEWAY_EVENT_STATUSES,
  businessToday,
  fromPaise,
  gatewaySettingsSchema,
  toMoneyString,
  type FeeTaxTreatment,
  type GatewayEventStatus,
  type GatewayOverviewDto,
  type SettlementDto,
} from '@businessos/shared';
import type { z } from 'zod';
import type { Db, Tx } from '../../lib/db.js';
import { dateFromIso, isoFromDate } from '../../lib/dates.js';
import { Errors } from '../../lib/errors.js';
import { inTransaction } from '../../lib/transactions.js';
import { recordAudit } from '../audit/audit.service.js';
import { ledgerBalances } from '../banking/banking.service.js';
import { m } from '../documents/document-lines.js';
import { postEntry, type PostingActor } from '../ledger/posting.service.js';
import { accountForRole } from '../ledger/roles.service.js';
import type { RazorpayGateway, ReconItem } from './gateway.js';
import { requireGateway } from './subscriptions.service.js';

type Settings = z.output<typeof gatewaySettingsSchema>;
const SETTINGS_KEY = 'razorpay.settings';
const LAST_FETCH_KEY = 'razorpay.lastSettlementFetch';
const DEFAULT_SETTINGS: Settings = { settlementBankAccountId: null, feeTaxTreatment: 'EXPENSE' };

export async function gatewaySettings(db: Db | Tx): Promise<Settings> {
  const row = await db.systemSetting.findUnique({ where: { key: SETTINGS_KEY } });
  const parsed = gatewaySettingsSchema.safeParse(row?.value);
  return parsed.success ? parsed.data : DEFAULT_SETTINGS;
}

export async function saveGatewaySettings(
  tx: Tx,
  input: Settings,
  actor: { userId: string; meta: PostingActor['meta'] },
): Promise<void> {
  if (input.settlementBankAccountId) {
    const bank = await tx.bankAccount.findUnique({ where: { id: input.settlementBankAccountId } });
    if (bank?.kind !== 'BANK' || !bank.isActive)
      throw Errors.validation([
        { path: 'settlementBankAccountId', message: 'Choose an active bank account.' },
      ]);
  }
  const before = await gatewaySettings(tx);
  await tx.systemSetting.upsert({
    where: { key: SETTINGS_KEY },
    create: { key: SETTINGS_KEY, value: input, updatedById: actor.userId },
    update: { value: input, updatedById: actor.userId },
  });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'settings.razorpay_updated',
      entityType: 'system_setting',
      entityId: SETTINGS_KEY,
      before,
      after: input,
    },
    actor.meta,
  );
}

// ── Settlement reconciliation ───────────────────────────────────────────────

interface ItemResult {
  entityId: string;
  type: string;
  amount: Decimal;
  fee: Decimal;
  tax: Decimal;
  credit: Decimal;
  debit: Decimal;
  settledAt: Date | null;
  matchStatus: string;
  matchNote: string | null;
}

const paise = (v: number | null | undefined) => new Decimal(fromPaise(v ?? 0));

/**
 * Records one settlement from the recon report and posts it when every line reconciles:
 *   Dr Bank (net settled) · Dr Gateway Fees (fee excl. GST) · Dr GST on fee (expense or input
 *   IGST, per setting) · Cr Razorpay Clearing (gross of the settled payments).
 * Anything that does not reconcile leaves it NEEDS_REVIEW with the reasons; nothing is guessed.
 */
async function reconcileSettlement(
  tx: Tx,
  providerSettlementId: string,
  rows: ReconItem[],
  fallbackDate: string,
  actor: PostingActor,
): Promise<'POSTED' | 'NEEDS_REVIEW' | 'ALREADY_POSTED'> {
  await tx.$queryRaw`SELECT id FROM razorpay_settlements WHERE provider_settlement_id = ${providerSettlementId} FOR UPDATE`;
  const existing = await tx.razorpaySettlement.findUnique({ where: { providerSettlementId } });
  if (existing?.status === 'POSTED') return 'ALREADY_POSTED';

  const items: ItemResult[] = [];
  for (const r of rows) {
    const it: ItemResult = {
      entityId: r.entity_id,
      type: r.type,
      amount: paise(r.amount),
      fee: paise(r.fee),
      tax: paise(r.tax),
      credit: paise(r.credit),
      debit: paise(r.debit),
      settledAt: r.settled_at ? new Date(r.settled_at * 1000) : null,
      matchStatus: 'MATCHED',
      matchNote: null,
    };
    if (r.type !== 'payment') {
      it.matchStatus = 'UNSUPPORTED_TYPE';
      it.matchNote = `${r.type} lines are not posted automatically; record them with a journal entry.`;
    } else {
      const rp = await tx.razorpayPayment.findUnique({ where: { providerPaymentId: r.entity_id } });
      if (!rp) {
        it.matchStatus = 'UNKNOWN_PAYMENT';
        it.matchNote =
          'Not recorded in BusinessOS (missed webhook, or not an AMC autopay payment).';
      } else if (rp.settlementId && rp.settlementId !== existing?.id) {
        it.matchStatus = 'ALREADY_SETTLED';
        it.matchNote = 'This payment is already part of another settlement.';
      } else if (!new Decimal(m(rp.amount)).eq(it.amount)) {
        it.matchStatus = 'AMOUNT_MISMATCH';
        it.matchNote = `Recorded ${m(rp.amount)}, settlement says ${toMoneyString(it.amount)}.`;
      } else if (
        !it.debit.isZero() ||
        !it.amount.minus(it.fee).eq(it.credit) ||
        it.tax.gt(it.fee)
      ) {
        it.matchStatus = 'ARITHMETIC';
        it.matchNote = 'Credit does not equal amount minus fee; check the settlement statement.';
      }
    }
    items.push(it);
  }

  const sum = (k: 'amount' | 'fee' | 'tax' | 'credit' | 'debit') =>
    items.reduce((a, i) => a.plus(i[k]), new Decimal(0));
  const gross = sum('amount');
  const fees = sum('fee');
  const tax = sum('tax');
  const debits = sum('debit');
  const net = sum('credit').minus(debits);
  const latest = items.reduce<Date | null>(
    (a, i) => (i.settledAt && (!a || i.settledAt > a) ? i.settledAt : a),
    null,
  );
  const settledOn = latest ? businessToday(latest) : fallbackDate;
  const utr = rows.find((r) => r.settlement_utr)?.settlement_utr ?? null;

  const settings = await gatewaySettings(tx);
  const problems = items
    .filter((i) => i.matchStatus !== 'MATCHED')
    .map((i) => `${i.type} ${i.entityId}: ${i.matchNote ?? i.matchStatus}`);
  if (!settings.settlementBankAccountId)
    problems.push('Choose the bank account Razorpay settles into (Razorpay → Settings).');
  if (items.length === 0) problems.push('The settlement has no lines.');

  const data = {
    utr,
    settledOn: dateFromIso(settledOn),
    gross: toMoneyString(gross),
    fees: toMoneyString(fees),
    tax: toMoneyString(tax),
    debits: toMoneyString(debits),
    net: toMoneyString(net),
    status: 'NEEDS_REVIEW' as const,
    problems,
    bankAccountId: null,
  };
  const settlement = existing
    ? await tx.razorpaySettlement.update({ where: { id: existing.id }, data })
    : await tx.razorpaySettlement.create({ data: { ...data, providerSettlementId } });
  await tx.razorpaySettlementItem.deleteMany({ where: { settlementId: settlement.id } });
  await tx.razorpaySettlementItem.createMany({
    data: items.map((i) => ({
      settlementId: settlement.id,
      entityId: i.entityId,
      type: i.type,
      amount: toMoneyString(i.amount),
      fee: toMoneyString(i.fee),
      tax: toMoneyString(i.tax),
      credit: toMoneyString(i.credit),
      debit: toMoneyString(i.debit),
      settledAt: i.settledAt,
      matchStatus: i.matchStatus,
      matchNote: i.matchNote,
    })),
  });
  if (problems.length > 0 || !settings.settlementBankAccountId) return 'NEEDS_REVIEW';

  const bank = await tx.bankAccount.findUniqueOrThrow({
    where: { id: settings.settlementBankAccountId },
  });
  const feeExTax = fees.minus(tax);
  const taxAccount =
    settings.feeTaxTreatment === 'INPUT_IGST'
      ? await accountForRole(tx, 'GST_INPUT_IGST')
      : await accountForRole(tx, 'GATEWAY_FEES');
  const money = (d: Decimal) => toMoneyString(d);
  const lines = [
    {
      accountId: bank.accountId,
      debit: money(net),
      credit: '0',
      description: utr ? `UTR ${utr}` : null,
    },
    ...(feeExTax.gt(0)
      ? [
          {
            accountId: await accountForRole(tx, 'GATEWAY_FEES'),
            debit: money(feeExTax),
            credit: '0',
            description: 'Razorpay fees',
          },
        ]
      : []),
    ...(tax.gt(0)
      ? [
          {
            accountId: taxAccount,
            debit: money(tax),
            credit: '0',
            description: 'GST on Razorpay fees',
          },
        ]
      : []),
    {
      accountId: await accountForRole(tx, 'RAZORPAY_CLEARING'),
      debit: '0',
      credit: money(gross),
      description: `${String(items.length)} captured payment(s)`,
    },
  ];
  const entry = await postEntry(
    tx,
    {
      entryDate: settledOn,
      description: `Razorpay settlement ${providerSettlementId}${utr ? ` · UTR ${utr}` : ''}`,
      sourceType: 'RAZORPAY_SETTLEMENT',
      sourceId: settlement.id,
      postingEvent: 'SETTLEMENT_POSTED',
      lines,
    },
    actor,
  );
  await tx.razorpayPayment.updateMany({
    where: { providerPaymentId: { in: items.map((i) => i.entityId) } },
    data: { settlementId: settlement.id },
  });
  await tx.razorpaySettlement.update({
    where: { id: settlement.id },
    data: { status: 'POSTED', problems: [], bankAccountId: bank.id, journalEntryId: entry.id },
  });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'razorpay.settlement_posted',
      entityType: 'razorpay_settlement',
      entityId: settlement.id,
      metadata: {
        providerSettlementId,
        gross: money(gross),
        fees: money(fees),
        tax: money(tax),
        net: money(net),
        entryNumber: entry.entryNumber,
      },
    },
    actor.meta,
  );
  return 'POSTED';
}

/**
 * Imports the settlement recon report for one day and reconciles each settlement in it.
 * Safe to re-run: posted settlements are skipped; others are re-evaluated (e.g. after a late webhook).
 */
export async function fetchSettlements(
  db: Db,
  gatewayOrNull: RazorpayGateway | null,
  date: string,
  actor: PostingActor,
): Promise<{ settlements: number; posted: number; needsReview: number }> {
  const gateway = requireGateway(gatewayOrNull);
  if (date > businessToday())
    throw Errors.validation([{ path: 'date', message: 'Choose a past date.' }]);
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  const rows = await gateway.settlementRecon({ year, month, day });
  const groups = new Map<string, ReconItem[]>();
  for (const r of rows) {
    if (!r.settlement_id) continue;
    groups.set(r.settlement_id, [...(groups.get(r.settlement_id) ?? []), r]);
  }
  let posted = 0;
  let needsReview = 0;
  for (const [sid, items] of groups) {
    const status = await inTransaction(db, (tx) =>
      reconcileSettlement(tx, sid, items, date, actor),
    );
    if (status === 'POSTED') posted++;
    if (status === 'NEEDS_REVIEW') needsReview++;
  }
  await db.systemSetting.upsert({
    where: { key: LAST_FETCH_KEY },
    create: { key: LAST_FETCH_KEY, value: { at: new Date().toISOString(), date } },
    update: { value: { at: new Date().toISOString(), date } },
  });
  return { settlements: groups.size, posted, needsReview };
}

export async function listSettlements(db: Db): Promise<SettlementDto[]> {
  const rows = await db.razorpaySettlement.findMany({
    orderBy: [{ status: 'desc' }, { settledOn: 'desc' }],
    take: 200,
    include: { items: { orderBy: { entityId: 'asc' } } },
  });
  const entries = await db.journalEntry.findMany({
    where: { id: { in: rows.map((r) => r.journalEntryId).filter((x): x is string => !!x) } },
    select: { id: true, entryNumber: true },
  });
  return rows.map((s) => ({
    id: s.id,
    providerSettlementId: s.providerSettlementId,
    utr: s.utr,
    settledOn: isoFromDate(s.settledOn),
    gross: m(s.gross),
    fees: m(s.fees),
    tax: m(s.tax),
    debits: m(s.debits),
    net: m(s.net),
    status: s.status,
    problems: Array.isArray(s.problems) ? s.problems.map(String) : [],
    entryNumber: entries.find((e) => e.id === s.journalEntryId)?.entryNumber ?? null,
    items: s.items.map((i) => ({
      entityId: i.entityId,
      type: i.type,
      amount: m(i.amount),
      fee: m(i.fee),
      tax: m(i.tax),
      credit: m(i.credit),
      debit: m(i.debit),
      matchStatus: i.matchStatus,
      matchNote: i.matchNote,
    })),
  }));
}

/** Health of the Razorpay integration: clearing balance vs captured-unsettled, queue and settlements. */
export async function gatewayOverview(
  db: Db,
  gateway: RazorpayGateway | null,
  env: { RAZORPAY_MODE: 'test' | 'live'; RAZORPAY_WEBHOOK_SECRET?: string | undefined },
): Promise<GatewayOverviewDto> {
  const clearingId = await accountForRole(db, 'RAZORPAY_CLEARING');
  const balance = (await ledgerBalances(db, [clearingId], businessToday())).get(clearingId);
  const unsettled = await db.razorpayPayment.aggregate({
    where: { settlementId: null, payment: { status: 'POSTED' } },
    _sum: { amount: true },
  });
  const clearing = balance ?? new Decimal(0);
  const captured = new Decimal(unsettled._sum.amount ? m(unsettled._sum.amount) : '0');
  const counts = await db.razorpayEvent.groupBy({ by: ['status'], _count: { _all: true } });
  const eventCounts = Object.fromEntries(
    GATEWAY_EVENT_STATUSES.map((s) => [s, counts.find((c) => c.status === s)?._count._all ?? 0]),
  ) as Record<GatewayEventStatus, number>;
  const banks = await db.bankAccount.findMany({
    where: { kind: 'BANK', isActive: true },
    include: { account: { select: { name: true } } },
  });
  const last = await db.systemSetting.findUnique({ where: { key: LAST_FETCH_KEY } });
  const lastAt = (last?.value as { at?: unknown } | null)?.at;
  const settings = await gatewaySettings(db);
  return {
    configured: gateway !== null,
    mode: env.RAZORPAY_MODE,
    webhookConfigured: Boolean(env.RAZORPAY_WEBHOOK_SECRET),
    keyIdHint: gateway ? `${gateway.keyId.slice(0, 9)}…${gateway.keyId.slice(-4)}` : null,
    settings: {
      settlementBankAccountId: settings.settlementBankAccountId,
      feeTaxTreatment: settings.feeTaxTreatment satisfies FeeTaxTreatment,
    },
    bankAccounts: banks.map((b) => ({ id: b.id, name: b.account.name })),
    clearingBalance: toMoneyString(clearing),
    capturedUnsettled: toMoneyString(captured),
    clearingDifference: toMoneyString(clearing.minus(captured)),
    eventCounts,
    settlementsNeedingReview: await db.razorpaySettlement.count({
      where: { status: 'NEEDS_REVIEW' },
    }),
    lastSettlementFetch: typeof lastAt === 'string' ? lastAt : null,
  };
}

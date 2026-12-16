import {
  Decimal,
  INTERVAL_MONTHS,
  financialYearOf,
  toMoneyString,
  type BalanceSheetDto,
  type RecurringRevenueDto,
  type StatementLine,
} from '@businessos/shared';
import type { Db } from '../../lib/db.js';
import { dateFromIso } from '../../lib/dates.js';

type Num = { toString(): string } | null;
const dec = (v: Num | undefined) => new Decimal(v ? v.toString() : '0');
const money = (d: Decimal) => toMoneyString(d);

/**
 * Balance sheet as of a date (ACCOUNTING_RULES.md §8): cumulative ASSET, LIABILITY and EQUITY
 * balances, plus earnings not yet closed (this financial year, and earlier years). Because every
 * posted entry balances, assets always equal liabilities + equity; `balanced` proves it.
 */
export async function balanceSheet(db: Db, asOf: string): Promise<BalanceSheetDto> {
  const fy = financialYearOf(asOf);
  const rows = await db.$queryRaw<
    { id: string; code: string; name: string; account_type: string; bal: Num }[]
  >`
    SELECT a.id, a.code, a.name, a.account_type, SUM(l.debit - l.credit) AS bal
    FROM journal_lines l
    JOIN journal_entries e ON e.id = l.journal_entry_id
    JOIN accounts a ON a.id = l.account_id
    WHERE e.status IN ('POSTED', 'REVERSED') AND e.entry_date <= ${asOf}
    GROUP BY a.id, a.code, a.name, a.account_type
    ORDER BY a.code`;
  const earnings = await db.$queryRaw<{ current_year: Num; prior: Num }[]>`
    SELECT
      SUM(CASE WHEN e.entry_date >= ${fy.startDate} THEN l.credit - l.debit ELSE 0 END) AS current_year,
      SUM(CASE WHEN e.entry_date < ${fy.startDate} THEN l.credit - l.debit ELSE 0 END) AS prior
    FROM journal_lines l
    JOIN journal_entries e ON e.id = l.journal_entry_id
    JOIN accounts a ON a.id = l.account_id
    WHERE e.status IN ('POSTED', 'REVERSED') AND e.entry_date <= ${asOf}
      AND a.account_type IN ('INCOME', 'EXPENSE')`;
  const pick = (type: string, sign: 1 | -1): StatementLine[] =>
    rows
      .filter((r) => r.account_type === type)
      .map((r) => ({
        accountId: r.id,
        code: r.code,
        name: r.name,
        amount: money(dec(r.bal).times(sign)),
      }))
      .filter((l) => l.amount !== '0.00');
  const assets = pick('ASSET', 1);
  const liabilities = pick('LIABILITY', -1);
  const equity = pick('EQUITY', -1);
  const sum = (xs: StatementLine[]) => xs.reduce((a, x) => a.plus(x.amount), new Decimal(0));
  const currentYear = dec(earnings[0]?.current_year);
  const prior = dec(earnings[0]?.prior);
  const totalAssets = sum(assets);
  const totalLiabilities = sum(liabilities);
  const totalEquity = sum(equity).plus(currentYear).plus(prior);
  return {
    asOf,
    financialYear: fy.label,
    assets,
    liabilities,
    equity,
    totalAssets: money(totalAssets),
    totalLiabilities: money(totalLiabilities),
    totalEquityAccounts: money(sum(equity)),
    currentYearEarnings: money(currentYear),
    priorYearsUnclosed: money(prior),
    totalEquity: money(totalEquity),
    totalLiabilitiesAndEquity: money(totalLiabilities.plus(totalEquity)),
    balanced: totalAssets.equals(totalLiabilities.plus(totalEquity)),
  };
}

/** Contracted recurring value (a commitment) alongside what was invoiced and actually collected. */
export async function recurringRevenue(
  db: Db,
  from: string,
  to: string,
): Promise<RecurringRevenueDto> {
  const contracts = await db.maintenanceContract.findMany({ where: { status: 'ACTIVE' } });
  const monthly = (price: Num, interval: keyof typeof INTERVAL_MONTHS) =>
    dec(price).dividedBy(INTERVAL_MONTHS[interval]);
  const amcMrr = contracts.reduce(
    (a, c) => a.plus(monthly(c.agreedPrice, c.interval)),
    new Decimal(0),
  );
  const byMethod = (['MANUAL', 'RAZORPAY'] as const).map((method) => {
    const list = contracts.filter((c) => c.billingMethod === method);
    return {
      method,
      contracts: list.length,
      mrr: money(
        list
          .reduce((a, c) => a.plus(monthly(c.agreedPrice, c.interval)), new Decimal(0))
          .toDecimalPlaces(2),
      ),
    };
  });
  const inRange = { gte: dateFromIso(from), lte: dateFromIso(to) };
  const issued = {
    in: ['ISSUED', 'PARTIALLY_PAID', 'PAID'] as ('ISSUED' | 'PARTIALLY_PAID' | 'PAID')[],
  };
  const amcInvoices = await db.invoice.aggregate({
    where: { sourceType: 'AMC_CONTRACT', status: issued, issueDate: inRange },
    _sum: { taxableTotal: true, total: true },
  });
  const collectedFor = async (sourceType: string) => {
    const r = await db.paymentAllocation.aggregate({
      where: {
        voidedAt: null,
        allocationDate: inRange,
        invoice: { sourceType },
        payment: { status: 'POSTED' },
      },
      _sum: { amount: true },
    });
    return money(dec(r._sum.amount));
  };
  const mkt = await db.marketingContract.findMany({
    where: { status: 'ACTIVE', feeInterval: { not: 'ONE_TIME' } },
  });
  const mktMrr = mkt.reduce(
    (a, c) => a.plus(monthly(c.serviceFee, c.feeInterval as keyof typeof INTERVAL_MONTHS)),
    new Decimal(0),
  );
  const mktInvoices = await db.invoice.aggregate({
    where: { sourceType: 'MARKETING_CONTRACT', status: issued, issueDate: inRange },
    _sum: { taxableTotal: true },
  });
  const captured = await db.razorpayPayment.aggregate({
    where: {
      capturedAt: {
        gte: new Date(`${from}T00:00:00+05:30`),
        lte: new Date(`${to}T23:59:59.999+05:30`),
      },
    },
    _count: { _all: true },
    _sum: { amount: true },
  });
  const failedEvents = await db.contractEvent.groupBy({
    by: ['type'],
    where: {
      type: { in: ['PAYMENT_FAILED', 'PAYMENT_HALTED'] },
      createdAt: {
        gte: new Date(`${from}T00:00:00+05:30`),
        lte: new Date(`${to}T23:59:59.999+05:30`),
      },
    },
    _count: { _all: true },
  });
  const subs = await db.subscription.groupBy({ by: ['status'], _count: { _all: true } });
  return {
    from,
    to,
    amc: {
      activeContracts: contracts.length,
      mrr: money(amcMrr.toDecimalPlaces(2)),
      arr: money(amcMrr.times(12).toDecimalPlaces(2)),
      byMethod,
      invoicedTaxable: money(dec(amcInvoices._sum.taxableTotal)),
      invoiced: money(dec(amcInvoices._sum.total)),
      collected: await collectedFor('AMC_CONTRACT'),
    },
    marketing: {
      activeContracts: mkt.length,
      mrr: money(mktMrr.toDecimalPlaces(2)),
      invoicedTaxable: money(dec(mktInvoices._sum.taxableTotal)),
      collected: await collectedFor('MARKETING_CONTRACT'),
    },
    razorpay: {
      capturedCount: captured._count._all,
      capturedAmount: money(dec(captured._sum.amount)),
      failedCharges: failedEvents.find((f) => f.type === 'PAYMENT_FAILED')?._count._all ?? 0,
      haltedSubscriptions: failedEvents.find((f) => f.type === 'PAYMENT_HALTED')?._count._all ?? 0,
      subscriptionsByStatus: subs.map((x) => ({ status: x.status, count: x._count._all })),
    },
  };
}

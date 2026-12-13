import {
  CASH_FLOW_SECTIONS,
  Decimal,
  INTERVAL_MONTHS,
  addDays,
  addMonths,
  businessToday,
  financialYearOf,
  intervalMonths,
  toMoneyString,
  type BalanceSheetDto,
  type CashFlowDto,
  type CashFlowSection,
  type RecurringRevenueDto,
  type RenewalForecastDto,
  type SalarySummaryDto,
  type StatementLine,
} from '@businessos/shared';
import type { Db } from '../../lib/db.js';
import { dateFromIso, isoFromDate } from '../../lib/dates.js';
import { ledgerBalances } from '../banking/banking.service.js';
import { m } from '../documents/document-lines.js';
import { accountForRole } from '../ledger/roles.service.js';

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

/**
 * Cash-flow statement, direct method: for every posted entry that moves a cash account, its
 * non-cash lines are classified by the counter-account's cash-flow category. Transfers between
 * cash accounts have no non-cash lines and drop out. Σ sections = change in cash, exactly.
 */
export async function cashFlow(db: Db, from: string, to: string): Promise<CashFlowDto> {
  const rows = await db.$queryRaw<
    { id: string; code: string; name: string; category: string; net: Num }[]
  >`
    SELECT a.id, a.code, a.name, a.cash_flow_category AS category, SUM(l.credit - l.debit) AS net
    FROM journal_lines l
    JOIN journal_entries e ON e.id = l.journal_entry_id
    JOIN accounts a ON a.id = l.account_id
    WHERE e.status IN ('POSTED', 'REVERSED') AND e.entry_date BETWEEN ${from} AND ${to}
      AND a.is_cash_account = FALSE
      AND EXISTS (
        SELECT 1 FROM journal_lines cl JOIN accounts ca ON ca.id = cl.account_id
        WHERE cl.journal_entry_id = e.id AND ca.is_cash_account = TRUE)
    GROUP BY a.id, a.code, a.name, a.cash_flow_category
    ORDER BY a.code`;
  const cash = await db.account.findMany({ where: { isCashAccount: true }, select: { id: true } });
  const ids = cash.map((c) => c.id);
  const opening = [...(await ledgerBalances(db, ids, addDays(from, -1))).values()].reduce(
    (a, b) => a.plus(b),
    new Decimal(0),
  );
  const closing = [...(await ledgerBalances(db, ids, to)).values()].reduce(
    (a, b) => a.plus(b),
    new Decimal(0),
  );
  const section = (cat: string): CashFlowSection =>
    (CASH_FLOW_SECTIONS as readonly string[]).includes(cat)
      ? (cat as CashFlowSection)
      : 'OPERATING';
  const sections = CASH_FLOW_SECTIONS.map((s) => {
    const lines = rows
      .filter((r) => section(r.category) === s)
      .map((r) => ({ accountId: r.id, code: r.code, name: r.name, amount: money(dec(r.net)) }))
      .filter((l) => l.amount !== '0.00');
    return {
      section: s,
      lines,
      net: money(lines.reduce((a, l) => a.plus(l.amount), new Decimal(0))),
    };
  });
  const netChange = sections.reduce((a, s) => a.plus(s.net), new Decimal(0));
  return {
    from,
    to,
    sections,
    openingCash: money(opening),
    netChange: money(netChange),
    closingCash: money(closing),
    reconciled: opening.plus(netChange).equals(closing),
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

/** Everything that renews or ends in the next N months, with reference costs, by month. */
export async function renewalForecast(db: Db, months: number): Promise<RenewalForecastDto> {
  const today = businessToday();
  const until = addMonths(today, months);
  const range = { gte: dateFromIso(today), lte: dateFromIso(until) };
  const items: RenewalForecastDto['items'] = [];
  const push = (
    date: Date,
    kind: RenewalForecastDto['items'][number]['kind'],
    name: string,
    context: string | null,
    cost: { toFixed(dp: number): string } | null,
    link: string,
  ) => {
    const iso = isoFromDate(date);
    items.push({
      month: iso.slice(0, 7),
      date: iso,
      kind,
      name,
      context,
      estimatedCost: cost ? m(cost) : null,
      link,
    });
  };
  const site = { select: { id: true, name: true } } as const;
  for (const d of await db.domain.findMany({
    where: { status: 'ACTIVE', expiresOn: range },
    include: { website: site },
  }))
    push(
      d.expiresOn,
      'DOMAIN',
      d.name,
      d.website.name,
      d.renewalCost,
      `/infrastructure/websites/${d.website.id}`,
    );
  for (const h of await db.hostingService.findMany({
    where: { status: 'ACTIVE', expiresOn: range },
    include: { website: site },
  }))
    push(
      h.expiresOn,
      'HOSTING',
      `${h.provider}${h.plan ? ` · ${h.plan}` : ''}`,
      h.website.name,
      h.cost,
      `/infrastructure/websites/${h.website.id}`,
    );
  for (const s of await db.sslCertificate.findMany({
    where: { status: 'ACTIVE', expiresOn: range },
    include: { website: site },
  }))
    push(
      s.expiresOn,
      'SSL',
      s.commonName,
      s.website.name,
      null,
      `/infrastructure/websites/${s.website.id}`,
    );
  for (const sv of await db.server.findMany({
    where: { status: 'ACTIVE', expiresOn: range },
    include: { website: site },
  }))
    if (sv.expiresOn)
      push(
        sv.expiresOn,
        'SERVER',
        sv.name,
        sv.website.name,
        sv.cost,
        `/infrastructure/websites/${sv.website.id}`,
      );
  // Software renews every interval: project each occurrence inside the horizon.
  for (const sw of await db.softwareSubscription.findMany({
    where: { status: 'ACTIVE', renewalDate: { lte: dateFromIso(until) } },
  })) {
    const step = intervalMonths(sw.billingInterval as 'MONTHLY' | 'QUARTERLY' | 'ANNUAL');
    for (
      let date = isoFromDate(sw.renewalDate), i = 0;
      date <= until && i < 60;
      i++, date = addMonths(isoFromDate(sw.renewalDate), step * i)
    ) {
      if (date >= today)
        push(
          dateFromIso(date),
          'SOFTWARE',
          `${sw.provider} ${sw.product}`,
          sw.plan,
          sw.amountInr,
          '/software',
        );
    }
  }
  for (const c of await db.maintenanceContract.findMany({
    where: { status: 'ACTIVE', endDate: range },
    include: { client: { select: { name: true } } },
  }))
    if (c.endDate)
      push(
        c.endDate,
        'AMC_CONTRACT_END',
        `${c.contractNumber} ends`,
        c.client.name,
        null,
        `/amc/contracts/${c.id}`,
      );
  items.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  const buckets = Array.from({ length: months + 1 }, (_, i) =>
    addMonths(`${today.slice(0, 7)}-01`, i).slice(0, 7),
  ).map((month) => {
    const list = items.filter((x) => x.month === month);
    return {
      month,
      count: list.length,
      estimatedCost: money(list.reduce((a, x) => a.plus(x.estimatedCost ?? '0'), new Decimal(0))),
    };
  });
  return {
    months,
    buckets,
    items,
    totalEstimatedCost: money(
      items.reduce((a, x) => a.plus(x.estimatedCost ?? '0'), new Decimal(0)),
    ),
  };
}

/** Monthly salary totals from accrued salary records, tied back to the salary-accrual postings. */
export async function salarySummary(db: Db, from: string, to: string): Promise<SalarySummaryDto> {
  const records = await db.salaryRecord.findMany({
    where: { status: 'ACCRUED', month: { gte: from, lte: to } },
  });
  const monthsList: string[] = [];
  for (
    let mth = from;
    mth <= to && monthsList.length < 60;
    mth = addMonths(`${mth}-01`, 1).slice(0, 7)
  )
    monthsList.push(mth);
  const rows = monthsList.map((month) => {
    const list = records.filter((r) => r.month === month);
    const s = (k: 'expense' | 'tds' | 'advanceRecovery' | 'net' | 'paid') =>
      list.reduce((a, r) => a.plus(m(r[k])), new Decimal(0));
    return {
      month,
      employees: list.length,
      expense: money(s('expense')),
      tds: money(s('tds')),
      advanceRecovered: money(s('advanceRecovery')),
      net: money(s('net')),
      paid: money(s('paid')),
      outstanding: money(s('net').minus(s('paid'))),
    };
  });
  const total = (k: 'expense' | 'net' | 'paid' | 'outstanding') =>
    money(rows.reduce((a, r) => a.plus(r[k]), new Decimal(0)));
  const expenseAccount = await accountForRole(db, 'SALARY_EXPENSE');
  const ids = records.map((r) => r.id);
  const lines =
    ids.length === 0
      ? null
      : await db.journalLine.aggregate({
          where: {
            accountId: expenseAccount,
            entry: {
              sourceType: 'SALARY_RECORD',
              postingEvent: 'SALARY_ACCRUED',
              sourceId: { in: ids },
            },
          },
          _sum: { debit: true, credit: true },
        });
  const exact = lines ? dec(lines._sum.debit).minus(dec(lines._sum.credit)) : new Decimal(0);
  const expense = total('expense');
  return {
    from,
    to,
    months: rows,
    totals: { expense, net: total('net'), paid: total('paid'), outstanding: total('outstanding') },
    ledgerExpense: money(exact),
    reconciled: exact.equals(expense),
  };
}

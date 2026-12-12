import {
  AGEING_BUCKETS,
  Decimal,
  toMoneyString,
  type AgeingBucket,
  type AgeingParty,
  type AgeingReportDto,
  type BucketAmounts,
  type CashCategory,
  type CashReportDto,
  type DashboardDto,
  type MonthlyPoint,
  type ProfitLossDto,
} from '@businessos/shared';
import type { Db } from '../../lib/db.js';
import { isoFromDate } from '../../lib/dates.js';
import { ledgerBalances } from '../banking/banking.service.js';
import { accountForRole } from '../ledger/roles.service.js';

type Num = { toString(): string } | null;
const dec = (v: Num | undefined) => new Decimal(v ? v.toString() : '0');
const money = (d: Decimal) => toMoneyString(d);

function daysBetween(fromIso: string, toIso: string): number {
  return Math.round(
    (Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000,
  );
}

function bucketFor(daysOverdue: number): AgeingBucket {
  if (daysOverdue <= 0) return 'current';
  if (daysOverdue <= 30) return 'd1_30';
  if (daysOverdue <= 60) return 'd31_60';
  if (daysOverdue <= 90) return 'd61_90';
  return 'd90_plus';
}

function emptyBuckets(): Record<AgeingBucket | 'total', Decimal> {
  return {
    current: new Decimal(0),
    d1_30: new Decimal(0),
    d31_60: new Decimal(0),
    d61_90: new Decimal(0),
    d90_plus: new Decimal(0),
    total: new Decimal(0),
  };
}
function bucketsToDto(b: Record<AgeingBucket | 'total', Decimal>): BucketAmounts {
  return {
    current: money(b.current),
    d1_30: money(b.d1_30),
    d31_60: money(b.d31_60),
    d61_90: money(b.d61_90),
    d90_plus: money(b.d90_plus),
    total: money(b.total),
  };
}

/**
 * Receivables or payables ageing as of a date, from the sub-ledger, with a check that it reconciles
 * to the ledger control accounts (I11/I12). Voided documents and payments are excluded.
 */
export async function ageing(
  db: Db,
  kind: 'RECEIVABLES' | 'PAYABLES',
  asOf: string,
): Promise<AgeingReportDto> {
  const isAr = kind === 'RECEIVABLES';
  const docs = isAr
    ? await db.$queryRaw<
        {
          id: string;
          number: string;
          party_id: string;
          party_name: string;
          doc_date: Date;
          due_date: Date;
          total: Num;
          paid: Num;
        }[]
      >`
        SELECT i.id, i.invoice_number AS number, c.id AS party_id, c.name AS party_name, i.issue_date AS doc_date, i.due_date, i.total,
          COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.invoice_id = i.id AND a.voided_at IS NULL AND a.allocation_date <= ${asOf}), 0) AS paid
        FROM invoices i JOIN clients c ON c.id = i.client_id
        WHERE i.status IN ('ISSUED', 'PARTIALLY_PAID', 'PAID') AND i.issue_date <= ${asOf}`
    : await db.$queryRaw<
        {
          id: string;
          number: string;
          party_id: string;
          party_name: string;
          doc_date: Date;
          due_date: Date;
          total: Num;
          paid: Num;
        }[]
      >`
        SELECT b.id, b.bill_number AS number, v.id AS party_id, v.name AS party_name, b.bill_date AS doc_date, b.due_date, b.total,
          COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.vendor_bill_id = b.id AND a.voided_at IS NULL AND a.allocation_date <= ${asOf}), 0) AS paid
        FROM vendor_bills b JOIN vendors v ON v.id = b.vendor_id
        WHERE b.status IN ('OPEN', 'PARTIALLY_PAID', 'PAID') AND b.bill_date <= ${asOf}`;

  const advances = await db.$queryRaw<{ party_id: string; party_name: string; advance: Num }[]>`
    SELECT COALESCE(p.client_id, p.vendor_id) AS party_id, COALESCE(c.name, v.name) AS party_name,
      SUM(p.amount - COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.payment_id = p.id AND a.voided_at IS NULL AND a.allocation_date <= ${asOf}), 0)) AS advance
    FROM payments p LEFT JOIN clients c ON c.id = p.client_id LEFT JOIN vendors v ON v.id = p.vendor_id
    WHERE p.status = 'POSTED' AND p.direction = ${isAr ? 'RECEIPT' : 'DISBURSEMENT'} AND p.payment_date <= ${asOf}
    GROUP BY COALESCE(p.client_id, p.vendor_id), COALESCE(c.name, v.name)`;

  const parties = new Map<
    string,
    {
      name: string;
      buckets: ReturnType<typeof emptyBuckets>;
      advance: Decimal;
      documents: AgeingParty['documents'];
    }
  >();
  const party = (id: string, name: string) => {
    let p = parties.get(id);
    if (!p) {
      p = { name, buckets: emptyBuckets(), advance: new Decimal(0), documents: [] };
      parties.set(id, p);
    }
    return p;
  };
  const totals = emptyBuckets();
  for (const d of docs) {
    const outstanding = dec(d.total).minus(dec(d.paid));
    if (outstanding.lte(0)) continue;
    const dueDate = isoFromDate(d.due_date);
    const daysOverdue = Math.max(0, daysBetween(dueDate, asOf));
    const bucket = bucketFor(daysBetween(dueDate, asOf));
    const p = party(d.party_id, d.party_name);
    p.buckets[bucket] = p.buckets[bucket].plus(outstanding);
    p.buckets.total = p.buckets.total.plus(outstanding);
    totals[bucket] = totals[bucket].plus(outstanding);
    totals.total = totals.total.plus(outstanding);
    p.documents.push({
      id: d.id,
      number: d.number,
      date: isoFromDate(d.doc_date),
      dueDate,
      daysOverdue,
      total: money(dec(d.total)),
      outstanding: money(outstanding),
      bucket,
    });
  }
  let totalAdvance = new Decimal(0);
  for (const a of advances) {
    const adv = dec(a.advance);
    if (adv.isZero()) continue;
    party(a.party_id, a.party_name).advance = adv;
    totalAdvance = totalAdvance.plus(adv);
  }

  // Ledger control balances in their normal direction.
  const controlId = await accountForRole(db, isAr ? 'ACCOUNTS_RECEIVABLE' : 'ACCOUNTS_PAYABLE');
  const advanceId = await accountForRole(db, isAr ? 'CUSTOMER_ADVANCES' : 'VENDOR_ADVANCES');
  const bal = await ledgerBalances(db, [controlId, advanceId], asOf);
  const control = (bal.get(controlId) ?? new Decimal(0)).times(isAr ? 1 : -1);
  const advanceLedger = (bal.get(advanceId) ?? new Decimal(0)).times(isAr ? -1 : 1);

  return {
    kind,
    asOf,
    totals: bucketsToDto(totals),
    totalAdvance: money(totalAdvance),
    parties: [...parties.entries()]
      .map(([id, p]) => ({
        partyId: id,
        partyName: p.name,
        buckets: bucketsToDto(p.buckets),
        advance: money(p.advance),
        documents: p.documents.sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
      }))
      .filter((p) => p.documents.length > 0 || p.advance !== '0.00')
      .sort(
        (a, b) =>
          new Decimal(b.buckets.total).comparedTo(a.buckets.total) ||
          a.partyName.localeCompare(b.partyName),
      ),
    ledgerControlBalance: money(control.minus(advanceLedger)),
    reconciled: control.equals(totals.total) && advanceLedger.equals(totalAdvance),
  };
}

/** Accrual profit and loss from posted income and expense lines. */
export async function profitAndLoss(db: Db, from: string, to: string): Promise<ProfitLossDto> {
  const rows = await db.$queryRaw<
    { id: string; code: string; name: string; account_type: 'INCOME' | 'EXPENSE'; net: Num }[]
  >`
    SELECT a.id, a.code, a.name, a.account_type, SUM(l.debit - l.credit) AS net
    FROM journal_lines l
    JOIN journal_entries e ON e.id = l.journal_entry_id
    JOIN accounts a ON a.id = l.account_id
    WHERE e.status IN ('POSTED', 'REVERSED') AND e.entry_date BETWEEN ${from} AND ${to} AND a.account_type IN ('INCOME', 'EXPENSE')
    GROUP BY a.id, a.code, a.name, a.account_type
    ORDER BY a.code`;
  const verticals = await db.$queryRaw<
    { vertical_id: string | null; name: string | null; net: Num }[]
  >`
    SELECT l.vertical_id, v.name, SUM(l.credit - l.debit) AS net
    FROM journal_lines l
    JOIN journal_entries e ON e.id = l.journal_entry_id
    JOIN accounts a ON a.id = l.account_id
    LEFT JOIN business_verticals v ON v.id = l.vertical_id
    WHERE e.status IN ('POSTED', 'REVERSED') AND e.entry_date BETWEEN ${from} AND ${to} AND a.account_type = 'INCOME'
    GROUP BY l.vertical_id, v.name`;

  const income = rows
    .filter((r) => r.account_type === 'INCOME')
    .map((r) => ({
      accountId: r.id,
      code: r.code,
      name: r.name,
      amount: money(dec(r.net).negated()),
    }));
  const expenses = rows
    .filter((r) => r.account_type === 'EXPENSE')
    .map((r) => ({ accountId: r.id, code: r.code, name: r.name, amount: money(dec(r.net)) }));
  const sum = (xs: { amount: string }[]) =>
    xs.reduce((acc, x) => acc.plus(x.amount), new Decimal(0));
  const totalIncome = sum(income);
  const totalExpenses = sum(expenses);
  return {
    from,
    to,
    income: income.filter((x) => x.amount !== '0.00'),
    expenses: expenses.filter((x) => x.amount !== '0.00'),
    totalIncome: money(totalIncome),
    totalExpenses: money(totalExpenses),
    netProfit: money(totalIncome.minus(totalExpenses)),
    revenueByVertical: verticals
      .map((v) => ({
        verticalId: v.vertical_id,
        name: v.name ?? 'Unassigned (manual journals)',
        amount: money(dec(v.net)),
      }))
      .filter((v) => v.amount !== '0.00')
      .sort((a, b) => new Decimal(b.amount).comparedTo(a.amount)),
  };
}

/** Cash receipts and payments over cash/bank accounts (actual money movement, not accrual). */
export async function cashReport(db: Db, from: string, to: string): Promise<CashReportDto> {
  const accounts = await db.account.findMany({
    where: { isCashAccount: true },
    orderBy: { code: 'asc' },
  });
  const ids = accounts.map((a) => a.id);
  const dayBefore = new Date(Date.parse(`${from}T00:00:00Z`) - 86_400_000)
    .toISOString()
    .slice(0, 10);
  const openingBal = await ledgerBalances(db, ids, dayBefore);
  const closingBal = await ledgerBalances(db, ids, to);

  const rows =
    ids.length === 0
      ? []
      : await db.$queryRaw<
          { account_id: string; category: CashCategory; inflow: Num; outflow: Num }[]
        >`
          SELECT l.account_id,
            CASE
              WHEN COALESCE(o.source_type, e.source_type) = 'PAYMENT' AND COALESCE(o.posting_event, e.posting_event) = 'RECEIPT_RECORDED' THEN 'CUSTOMER_RECEIPTS'
              WHEN COALESCE(o.source_type, e.source_type) = 'PAYMENT' AND COALESCE(o.posting_event, e.posting_event) = 'PAYMENT_RECORDED' THEN 'VENDOR_PAYMENTS'
              WHEN COALESCE(o.source_type, e.source_type) = 'FUND_TRANSFER' THEN 'TRANSFERS'
              WHEN COALESCE(o.source_type, e.source_type) = 'BANK_ACCOUNT' THEN 'OPENING_BALANCES'
              ELSE 'MANUAL_AND_OTHER'
            END AS category,
            SUM(l.debit) AS inflow, SUM(l.credit) AS outflow
          FROM journal_lines l
          JOIN journal_entries e ON e.id = l.journal_entry_id
          LEFT JOIN journal_entries o ON o.id = e.reversal_of_id
          JOIN accounts a ON a.id = l.account_id
          WHERE a.is_cash_account = TRUE AND e.status IN ('POSTED', 'REVERSED') AND e.entry_date BETWEEN ${from} AND ${to}
          GROUP BY l.account_id, category`;

  const byCategory = new Map<CashCategory, { inflow: Decimal; outflow: Decimal }>();
  const byAccount = new Map<string, { inflow: Decimal; outflow: Decimal }>();
  for (const r of rows) {
    const c = byCategory.get(r.category) ?? { inflow: new Decimal(0), outflow: new Decimal(0) };
    c.inflow = c.inflow.plus(dec(r.inflow));
    c.outflow = c.outflow.plus(dec(r.outflow));
    byCategory.set(r.category, c);
    const a = byAccount.get(r.account_id) ?? { inflow: new Decimal(0), outflow: new Decimal(0) };
    a.inflow = a.inflow.plus(dec(r.inflow));
    a.outflow = a.outflow.plus(dec(r.outflow));
    byAccount.set(r.account_id, a);
  }
  const opening = ids.reduce((acc, id) => acc.plus(openingBal.get(id) ?? 0), new Decimal(0));
  const closing = ids.reduce((acc, id) => acc.plus(closingBal.get(id) ?? 0), new Decimal(0));
  let received = new Decimal(0);
  let paid = new Decimal(0);
  let movement = new Decimal(0);
  for (const [cat, v] of byCategory) {
    movement = movement.plus(v.inflow).minus(v.outflow);
    if (cat === 'TRANSFERS' || cat === 'OPENING_BALANCES') continue;
    received = received.plus(v.inflow);
    paid = paid.plus(v.outflow);
  }
  return {
    from,
    to,
    openingBalance: money(opening),
    closingBalance: money(closing),
    totalReceived: money(received),
    totalPaid: money(paid),
    netMovement: money(closing.minus(opening)),
    categories: [...byCategory.entries()].map(([category, v]) => ({
      category,
      inflow: money(v.inflow),
      outflow: money(v.outflow),
    })),
    accounts: accounts.map((a) => {
      const flows = byAccount.get(a.id) ?? { inflow: new Decimal(0), outflow: new Decimal(0) };
      return {
        accountId: a.id,
        code: a.code,
        name: a.name,
        opening: money(openingBal.get(a.id) ?? new Decimal(0)),
        inflow: money(flows.inflow),
        outflow: money(flows.outflow),
        closing: money(closingBal.get(a.id) ?? new Decimal(0)),
      };
    }),
    // Opening + Σ movements must equal the closing ledger balance of the cash accounts.
    reconciled: opening.plus(movement).equals(closing),
  };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export async function dashboard(
  db: Db,
  from: string,
  to: string,
  today: string,
): Promise<DashboardDto> {
  const asOf = to < today ? to : today;
  const [pl, cash, ar, ap] = await Promise.all([
    profitAndLoss(db, from, to),
    cashReport(db, from, to),
    ageing(db, 'RECEIVABLES', asOf),
    ageing(db, 'PAYABLES', asOf),
  ]);

  const monthlyRows = await db.$queryRaw<
    { ym: string; revenue: Num; expenses: Num; cash_in: Num; cash_out: Num }[]
  >`
    SELECT DATE_FORMAT(e.entry_date, '%Y-%m') AS ym,
      SUM(CASE WHEN a.account_type = 'INCOME' THEN l.credit - l.debit ELSE 0 END) AS revenue,
      SUM(CASE WHEN a.account_type = 'EXPENSE' THEN l.debit - l.credit ELSE 0 END) AS expenses,
      SUM(CASE WHEN a.is_cash_account AND COALESCE(o.source_type, e.source_type) NOT IN ('FUND_TRANSFER', 'BANK_ACCOUNT') THEN l.debit ELSE 0 END) AS cash_in,
      SUM(CASE WHEN a.is_cash_account AND COALESCE(o.source_type, e.source_type) NOT IN ('FUND_TRANSFER', 'BANK_ACCOUNT') THEN l.credit ELSE 0 END) AS cash_out
    FROM journal_lines l
    JOIN journal_entries e ON e.id = l.journal_entry_id
    LEFT JOIN journal_entries o ON o.id = e.reversal_of_id
    JOIN accounts a ON a.id = l.account_id
    WHERE e.status IN ('POSTED', 'REVERSED') AND e.entry_date BETWEEN ${from} AND ${to}
    GROUP BY ym`;

  // Every month in the range appears (zero-filled), capped at 24.
  const monthly: MonthlyPoint[] = [];
  let y = Number(from.slice(0, 4));
  let mo = Number(from.slice(5, 7));
  const endKey = to.slice(0, 7);
  while (monthly.length < 24) {
    const key = `${y}-${String(mo).padStart(2, '0')}`;
    const r = monthlyRows.find((x) => x.ym === key);
    monthly.push({
      month: key,
      label: `${MONTHS[mo - 1] ?? ''} ${String(y).slice(2)}`,
      revenue: money(dec(r?.revenue)),
      expenses: money(dec(r?.expenses)),
      cashIn: money(dec(r?.cash_in)),
      cashOut: money(dec(r?.cash_out)),
    });
    if (key >= endKey) break;
    mo += 1;
    if (mo > 12) {
      mo = 1;
      y += 1;
    }
  }

  const recent = await db.journalEntry.findMany({
    where: { status: { in: ['POSTED', 'REVERSED'] } },
    orderBy: [{ postedAt: 'desc' }],
    take: 8,
  });

  return {
    from,
    to,
    kpis: {
      cashReceived: cash.totalReceived,
      cashPaid: cash.totalPaid,
      netCashMovement: money(new Decimal(cash.totalReceived).minus(cash.totalPaid)),
      cashBalance: cash.closingBalance,
      revenue: pl.totalIncome,
      expenses: pl.totalExpenses,
      netProfit: pl.netProfit,
      receivables: ar.totals.total,
      payables: ap.totals.total,
      overdueReceivables: money(new Decimal(ar.totals.total).minus(ar.totals.current)),
    },
    monthly,
    revenueByVertical: pl.revenueByVertical.map((v) => ({ name: v.name, amount: v.amount })),
    expensesByAccount: pl.expenses
      .slice()
      .sort((a, b) => new Decimal(b.amount).comparedTo(a.amount))
      .slice(0, 8)
      .map((e) => ({ name: e.name, amount: e.amount })),
    receivablesAgeing: ar.totals,
    payablesAgeing: ap.totals,
    recent: recent.map((e) => ({
      entryId: e.id,
      entryNumber: e.entryNumber ?? '',
      entryDate: isoFromDate(e.entryDate),
      description: e.description,
      amount: e.totalDebit.toFixed(2),
      sourceType: e.sourceType,
    })),
  };
}

export { AGEING_BUCKETS };

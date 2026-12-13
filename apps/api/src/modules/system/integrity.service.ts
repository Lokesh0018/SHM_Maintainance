import { businessToday, type IntegrityCheckDto } from '@businessos/shared';
import type { Db } from '../../lib/db.js';
import { payrollReconciliation } from '../hr/hr.service.js';
import { clientFundsReconciliation } from '../marketing/marketing.service.js';
import { createNotifications } from '../notifications/notifications.service.js';
import { gatewayOverview } from '../razorpay/settlements.service.js';
import { ageing } from '../reports/reports.service.js';
import { balanceSheet } from '../reports/statements.service.js';

export type IntegrityCheck = IntegrityCheckDto;

type Num = { toString(): string } | null;
const n = (v: Num | undefined) => (v ? v.toString() : '0');

/**
 * Financial invariants over the whole database (ACCOUNTING_RULES.md §5). Read-only. Run daily by
 * the worker and on demand; any failure raises one critical notification per check per day.
 */
export async function integrityChecks(db: Db): Promise<IntegrityCheck[]> {
  const today = businessToday();
  const checks: IntegrityCheck[] = [];
  const add = (key: string, label: string, ok: boolean, detail: string) =>
    checks.push({ key, label, ok, detail });

  const unbalanced = await db.$queryRaw<{ id: string }[]>`
    SELECT e.id FROM journal_entries e JOIN journal_lines l ON l.journal_entry_id = e.id
    WHERE e.status IN ('POSTED', 'REVERSED')
    GROUP BY e.id HAVING SUM(l.debit) <> SUM(l.credit) OR COUNT(*) < 2 LIMIT 5`;
  add(
    'entries_balanced',
    'Every posted entry balances',
    unbalanced.length === 0,
    unbalanced.length
      ? `Unbalanced: ${unbalanced.map((r) => r.id).join(', ')}`
      : 'All posted entries balance.',
  );

  const tb = await db.$queryRaw<{ d: Num; c: Num }[]>`
    SELECT SUM(l.debit) AS d, SUM(l.credit) AS c FROM journal_lines l
    JOIN journal_entries e ON e.id = l.journal_entry_id WHERE e.status IN ('POSTED', 'REVERSED')`;
  add(
    'trial_balance',
    'Trial balance debits = credits',
    n(tb[0]?.d) === n(tb[0]?.c),
    `Debits ${n(tb[0]?.d)} · credits ${n(tb[0]?.c)}`,
  );

  const bs = await balanceSheet(db, today);
  add(
    'balance_sheet',
    'Assets = liabilities + equity',
    bs.balanced,
    `Assets ${bs.totalAssets} · liabilities + equity ${bs.totalLiabilitiesAndEquity}`,
  );

  const badInvoices = await db.$queryRaw<{ id: string }[]>`
    SELECT i.id FROM invoices i
    LEFT JOIN (
      SELECT a.invoice_id, SUM(a.amount) AS paid FROM payment_allocations a
      JOIN payments p ON p.id = a.payment_id
      WHERE a.voided_at IS NULL AND p.status = 'POSTED' AND a.invoice_id IS NOT NULL GROUP BY a.invoice_id
    ) x ON x.invoice_id = i.id
    WHERE COALESCE(x.paid, 0) <> i.amount_paid OR i.amount_paid > i.total LIMIT 5`;
  add(
    'invoice_paid',
    'Invoice paid amounts equal their allocations',
    badInvoices.length === 0,
    badInvoices.length
      ? `Mismatch: ${badInvoices.map((r) => r.id).join(', ')}`
      : 'All invoices agree.',
  );

  const badBills = await db.$queryRaw<{ id: string }[]>`
    SELECT b.id FROM vendor_bills b
    LEFT JOIN (
      SELECT a.vendor_bill_id, SUM(a.amount) AS paid FROM payment_allocations a
      JOIN payments p ON p.id = a.payment_id
      WHERE a.voided_at IS NULL AND p.status = 'POSTED' AND a.vendor_bill_id IS NOT NULL GROUP BY a.vendor_bill_id
    ) x ON x.vendor_bill_id = b.id
    WHERE COALESCE(x.paid, 0) <> b.amount_paid OR b.amount_paid > b.total LIMIT 5`;
  add(
    'bill_paid',
    'Bill paid amounts equal their allocations',
    badBills.length === 0,
    badBills.length ? `Mismatch: ${badBills.map((r) => r.id).join(', ')}` : 'All bills agree.',
  );

  const overAllocated = await db.$queryRaw<{ id: string }[]>`
    SELECT p.id FROM payments p JOIN payment_allocations a ON a.payment_id = p.id AND a.voided_at IS NULL
    WHERE p.status = 'POSTED' GROUP BY p.id, p.amount HAVING SUM(a.amount) > p.amount LIMIT 5`;
  add(
    'payment_allocations',
    'No payment is allocated beyond its amount',
    overAllocated.length === 0,
    overAllocated.length
      ? `Over-allocated: ${overAllocated.map((r) => r.id).join(', ')}`
      : 'All payments within their amount.',
  );

  const ar = await ageing(db, 'RECEIVABLES', today);
  add(
    'receivables',
    'Receivables sub-ledger = AR control account',
    ar.reconciled,
    'Ageing reconciles to the ledger.',
  );
  const ap = await ageing(db, 'PAYABLES', today);
  add(
    'payables',
    'Payables sub-ledger = AP control account',
    ap.reconciled,
    'Ageing reconciles to the ledger.',
  );

  const gw = await gatewayOverview(db, null, { RAZORPAY_MODE: 'test' });
  add(
    'razorpay_clearing',
    'Razorpay Clearing = captured, unsettled payments',
    gw.clearingDifference === '0.00',
    `Difference ${gw.clearingDifference}`,
  );

  const cf = await clientFundsReconciliation(db);
  add(
    'client_funds',
    'Client Funds Held = sum of contract balances',
    cf.difference === '0.00',
    `Difference ${cf.difference}`,
  );

  const pr = await payrollReconciliation(db);
  add(
    'salary_payable',
    'Salary Payable = unpaid accrued salaries',
    pr.salaryPayable.difference === '0.00',
    `Difference ${pr.salaryPayable.difference}`,
  );
  add(
    'employee_advances',
    'Employee Advances = outstanding advances',
    pr.advances.difference === '0.00',
    `Difference ${pr.advances.difference}`,
  );

  const gaps = await db.$queryRaw<
    { fy: string; cnt: bigint | number; mx: bigint | number | null }[]
  >`
    SELECT SUBSTRING(entry_number, 4, 5) AS fy, COUNT(*) AS cnt, MAX(CAST(SUBSTRING(entry_number, 10) AS UNSIGNED)) AS mx
    FROM journal_entries WHERE entry_number IS NOT NULL GROUP BY fy`;
  const gapFys = gaps.filter((g) => Number(g.cnt) !== Number(g.mx ?? 0));
  add(
    'entry_numbers',
    'Journal numbers are gap-free per financial year',
    gapFys.length === 0,
    gapFys.length
      ? `Gaps in ${gapFys.map((g) => g.fy).join(', ')}`
      : `${String(gaps.length)} financial year(s) checked.`,
  );

  return checks;
}

/** Worker job: raise one critical alert per failing check per day (deduplicated). */
export async function runIntegrityJob(db: Db) {
  const checks = await integrityChecks(db);
  const failed = checks.filter((c) => !c.ok);
  const today = businessToday();
  await createNotifications(
    db,
    failed.map((c) => ({
      type: 'system.integrity',
      severity: 'CRITICAL' as const,
      title: `Integrity check failed: ${c.label}`,
      body: c.detail,
      linkPath: '/system/jobs',
      entityType: 'integrity',
      entityId: c.key,
      dedupeKey: `integrity:${c.key}:${today}`,
    })),
  );
  return { checks: checks.length, failed: failed.map((c) => c.key) };
}

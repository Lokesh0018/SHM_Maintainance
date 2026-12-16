import type { AccountRole } from '@businessos/shared';
import type { Db, Tx } from '../../lib/db.js';
import { Errors } from '../../lib/errors.js';

/** Resolves a posting role to its configured account id (ACCOUNTING_RULES.md §1.6). */
export async function accountForRole(tx: Db | Tx, role: AccountRole): Promise<string> {
  const link = await tx.accountRoleLink.findUnique({
    where: { role },
    select: { accountId: true },
  });
  if (!link)
    throw Errors.businessRule(
      `No account is mapped to the ${role} role. Map it in the chart of accounts.`,
    );
  return link.accountId;
}

/**
 * Control accounts are sub-ledger totals (receivables, payables, advances). They move only through
 * documents (invoices, bills, payments) so the sub-ledger always reconciles to the ledger.
 */
export const CONTROL_ROLES: readonly AccountRole[] = [
  'ACCOUNTS_RECEIVABLE',
  'ACCOUNTS_PAYABLE',
  'CUSTOMER_ADVANCES',
  'VENDOR_ADVANCES',
  // Client advertising money is tracked per contract by the marketing module (Phase 6).
  'CLIENT_FUNDS_HELD',
  // Salary payable and employee advances: kept as control accounts (payroll was removed 2026-12-16).
  'SALARY_PAYABLE',
  'EMPLOYEE_ADVANCES',
];

export async function controlAccountIds(tx: Db | Tx): Promise<Set<string>> {
  const links = await tx.accountRoleLink.findMany({
    where: { role: { in: [...CONTROL_ROLES] } },
    select: { accountId: true },
  });
  return new Set(links.map((l) => l.accountId));
}

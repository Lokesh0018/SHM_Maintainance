import type {
  BankAccountDto,
  bankAccountInputSchema,
  bankAccountUpdateSchema,
} from '@businessos/shared';
import { Decimal, businessToday, toMoneyString } from '@businessos/shared';
import type { z } from 'zod';
import { Prisma } from '../../generated/prisma/client.js';
import type { Db, Tx } from '../../lib/db.js';
import { Errors } from '../../lib/errors.js';
import { recordAudit, toAuditJson } from '../audit/audit.service.js';
import { postEntry, type PostingActor } from '../ledger/posting.service.js';
import { accountForRole } from '../ledger/roles.service.js';

type Num = { toString(): string } | null;
const dec = (v: Num | undefined) => new Decimal(v ? v.toString() : '0');

/** Ledger balance (debit − credit, posted entries) of each account up to `asOf`. */
export async function ledgerBalances(
  db: Db | Tx,
  accountIds: string[],
  asOf: string,
): Promise<Map<string, Decimal>> {
  const out = new Map<string, Decimal>(accountIds.map((id) => [id, new Decimal(0)]));
  if (accountIds.length === 0) return out;
  const rows = await db.$queryRaw<{ account_id: string; balance: Num }[]>`
    SELECT l.account_id, SUM(l.debit - l.credit) AS balance
    FROM journal_lines l JOIN journal_entries e ON e.id = l.journal_entry_id
    WHERE e.status IN ('POSTED', 'REVERSED') AND e.entry_date <= ${asOf} AND l.account_id IN (${Prisma.join(accountIds)})
    GROUP BY l.account_id`;
  for (const r of rows) out.set(r.account_id, dec(r.balance));
  return out;
}

// ── Bank and cash accounts ───────────────────────────────────────────────

/**
 * The banking record for Razorpay Clearing (kind GATEWAY), created on first use. Gateway receipts
 * are recorded against it; it is never offered for manual receipts.
 */
export async function gatewayBankAccountId(tx: Tx): Promise<string> {
  const accountId = await accountForRole(tx, 'RAZORPAY_CLEARING');
  const bank = await tx.bankAccount.upsert({
    where: { accountId },
    create: { accountId, kind: 'GATEWAY' },
    update: {},
  });
  if (bank.kind !== 'GATEWAY')
    throw Errors.businessRule(
      'The Razorpay Clearing ledger account is registered as a bank or cash account. Map the RAZORPAY_CLEARING role to a separate account.',
    );
  return bank.id;
}

export async function listBankAccounts(db: Db): Promise<BankAccountDto[]> {
  const rows = await db.bankAccount.findMany({
    where: { kind: { in: ['BANK', 'CASH'] } },
    include: { account: true },
    orderBy: { account: { code: 'asc' } },
  });
  const balances = await ledgerBalances(
    db,
    rows.map((r) => r.accountId),
    businessToday(),
  );
  return rows.map((r) => ({
    id: r.id,
    accountId: r.accountId,
    code: r.account.code,
    name: r.account.name,
    kind: r.kind === 'CASH' ? 'CASH' : 'BANK',
    bankName: r.bankName,
    accountNumberLast4: r.accountNumberLast4,
    ifsc: r.ifsc,
    isActive: r.isActive && r.account.isActive,
    balance: toMoneyString(balances.get(r.accountId) ?? new Decimal(0)),
  }));
}

/**
 * Creates a bank/cash account: a postable cash-type ledger account under Assets plus its banking
 * details. A non-zero opening balance posts Dr bank · Cr Opening Balance Equity.
 */
export async function createBankAccount(
  tx: Tx,
  input: z.output<typeof bankAccountInputSchema>,
  actor: PostingActor,
): Promise<string> {
  const assets = await tx.account.findFirst({
    where: { code: '1', isGroup: true, accountType: 'ASSET' },
  });
  const account = await tx.account.create({
    data: {
      code: input.code,
      name: input.name,
      accountType: 'ASSET',
      parentId: assets?.id ?? null,
      isCashAccount: true,
      cashFlowCategory: 'CASH',
      description: input.kind === 'BANK' ? 'Bank account' : 'Cash account',
    },
  });
  const bank = await tx.bankAccount.create({
    data: {
      accountId: account.id,
      kind: input.kind,
      bankName: input.bankName,
      accountNumberLast4: input.accountNumberLast4,
      ifsc: input.ifsc,
    },
  });
  const opening = new Decimal(input.openingBalance);
  if (!opening.isZero()) {
    await postEntry(
      tx,
      {
        entryDate: input.openingDate,
        description: `Opening balance · ${input.name}`,
        sourceType: 'BANK_ACCOUNT',
        sourceId: bank.id,
        postingEvent: 'OPENING_BALANCE',
        lines: [
          { accountId: account.id, debit: toMoneyString(opening), credit: '0' },
          {
            accountId: await accountForRole(tx, 'OPENING_BALANCE_EQUITY'),
            debit: '0',
            credit: toMoneyString(opening),
          },
        ],
      },
      actor,
    );
  }
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'banking.account_created',
      entityType: 'bank_account',
      entityId: bank.id,
      after: toAuditJson(input),
    },
    actor.meta,
  );
  return bank.id;
}

export async function updateBankAccount(
  tx: Tx,
  id: string,
  input: z.output<typeof bankAccountUpdateSchema>,
  actor: PostingActor,
): Promise<void> {
  const bank = await tx.bankAccount.findUnique({ where: { id }, include: { account: true } });
  if (!bank || bank.kind === 'GATEWAY') throw Errors.notFound('Bank account');
  await tx.account.update({
    where: { id: bank.accountId },
    data: { name: input.name, isActive: input.isActive },
  });
  await tx.bankAccount.update({
    where: { id },
    data: {
      bankName: input.bankName,
      accountNumberLast4: input.accountNumberLast4,
      ifsc: input.ifsc,
      isActive: input.isActive,
    },
  });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'banking.account_updated',
      entityType: 'bank_account',
      entityId: id,
      before: toAuditJson(bank),
      after: toAuditJson(input),
    },
    actor.meta,
  );
}

import type {
  BankAccountDto,
  LedgerCashLineDto,
  ReconciliationDto,
  StatementLineDto,
  TransferDto,
  bankAccountInputSchema,
  bankAccountUpdateSchema,
  statementLineInputSchema,
  transferInputSchema,
} from '@businessos/shared';
import { Decimal, businessToday, toMoneyString } from '@businessos/shared';
import { v7 as uuidv7 } from 'uuid';
import type { z } from 'zod';
import { Prisma } from '../../generated/prisma/client.js';
import type { Db, Tx } from '../../lib/db.js';
import { dateFromIso, isoFromDate } from '../../lib/dates.js';
import { AppError, Errors } from '../../lib/errors.js';
import { recordAudit, toAuditJson } from '../audit/audit.service.js';
import { m } from '../documents/document-lines.js';
import { postEntry, reverseEntry, type PostingActor } from '../ledger/posting.service.js';
import { accountForRole } from '../ledger/roles.service.js';
import { nextFormattedNumber } from '../ledger/sequence.service.js';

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
 * are recorded against it; it is never offered for manual receipts, transfers or statements.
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
  const unmatched = await db.bankStatementLine.groupBy({
    by: ['bankAccountId'],
    where: { matchedLineId: null },
    _count: { _all: true },
  });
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
    unreconciledCount: unmatched.find((u) => u.bankAccountId === r.id)?._count._all ?? 0,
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

async function activeBank(tx: Tx, id: string, path: string) {
  const bank = await tx.bankAccount.findUnique({ where: { id }, include: { account: true } });
  if (!bank?.isActive || !bank.account.isActive || bank.kind === 'GATEWAY')
    throw Errors.validation([{ path, message: 'Choose an active bank or cash account.' }]);
  return bank;
}

// ── Transfers ────────────────────────────────────────────────────────────

/** Internal transfer: Dr destination · Cr source. Never touches income or expense (I13). */
export async function createTransfer(
  tx: Tx,
  input: z.output<typeof transferInputSchema>,
  actor: PostingActor,
): Promise<string> {
  const from = await activeBank(tx, input.fromBankAccountId, 'fromBankAccountId');
  const to = await activeBank(tx, input.toBankAccountId, 'toBankAccountId');
  const id = uuidv7();
  const transferNumber = await nextFormattedNumber(tx, 'TRANSFER', 'TRF', input.transferDate);
  const entry = await postEntry(
    tx,
    {
      entryDate: input.transferDate,
      description: `Transfer ${transferNumber} · ${from.account.name} → ${to.account.name}`,
      sourceType: 'FUND_TRANSFER',
      sourceId: id,
      postingEvent: 'TRANSFER_POSTED',
      lines: [
        { accountId: to.accountId, debit: input.amount, credit: '0' },
        { accountId: from.accountId, debit: '0', credit: input.amount },
      ],
    },
    actor,
  );
  await tx.fundTransfer.create({
    data: {
      id,
      transferNumber,
      transferDate: dateFromIso(input.transferDate),
      fromBankAccountId: from.id,
      toBankAccountId: to.id,
      amount: input.amount,
      reference: input.reference,
      notes: input.notes,
      journalEntryId: entry.id,
      createdById: actor.userId,
    },
  });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'banking.transfer_posted',
      entityType: 'fund_transfer',
      entityId: id,
      after: toAuditJson({ ...input, transferNumber }),
    },
    actor.meta,
  );
  return id;
}

export async function voidTransfer(
  tx: Tx,
  id: string,
  input: { date: string; reason: string },
  actor: PostingActor,
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM fund_transfers WHERE id = ${id} FOR UPDATE`;
  const t = await tx.fundTransfer.findUnique({ where: { id } });
  if (!t) throw Errors.notFound('Transfer');
  if (t.status === 'VOID') throw new AppError(409, 'CONFLICT', 'This transfer is already void.');
  await reverseEntry(
    tx,
    t.journalEntryId,
    { reversalDate: input.date, reason: `${t.transferNumber} voided: ${input.reason}` },
    actor,
  );
  await tx.fundTransfer.update({ where: { id }, data: { status: 'VOID' } });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'banking.transfer_voided',
      entityType: 'fund_transfer',
      entityId: id,
      metadata: { reason: input.reason },
    },
    actor.meta,
  );
}

const transferInclude = {
  from: { include: { account: { select: { name: true } } } },
  to: { include: { account: { select: { name: true } } } },
} as const;
function transferDto(
  t: Prisma.FundTransferGetPayload<{ include: typeof transferInclude }>,
): TransferDto {
  return {
    id: t.id,
    transferNumber: t.transferNumber,
    transferDate: isoFromDate(t.transferDate),
    from: { id: t.fromBankAccountId, name: t.from.account.name },
    to: { id: t.toBankAccountId, name: t.to.account.name },
    amount: m(t.amount),
    reference: t.reference,
    notes: t.notes,
    status: t.status,
    journalEntryId: t.journalEntryId,
    createdAt: t.createdAt.toISOString(),
  };
}

export async function listTransfers(db: Db, page: number, pageSize: number) {
  const [total, rows] = await Promise.all([
    db.fundTransfer.count(),
    db.fundTransfer.findMany({
      include: transferInclude,
      orderBy: [{ transferDate: 'desc' }, { createdAt: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  return { data: rows.map(transferDto), meta: { page, pageSize, total } };
}

// ── Statement lines and reconciliation ───────────────────────────────────

const statementInclude = {
  matchedLine: { include: { entry: { select: { id: true, entryNumber: true, entryDate: true } } } },
} as const;
function statementDto(
  s: Prisma.BankStatementLineGetPayload<{ include: typeof statementInclude }>,
): StatementLineDto {
  return {
    id: s.id,
    txnDate: isoFromDate(s.txnDate),
    description: s.description,
    amount: m(s.amount),
    reference: s.reference,
    matched: s.matchedLine
      ? {
          journalLineId: s.matchedLine.id,
          entryId: s.matchedLine.entry.id,
          entryNumber: s.matchedLine.entry.entryNumber ?? '',
          entryDate: isoFromDate(s.matchedLine.entry.entryDate),
        }
      : null,
    createdAt: s.createdAt.toISOString(),
  };
}

export async function addStatementLine(
  tx: Tx,
  bankAccountId: string,
  input: z.output<typeof statementLineInputSchema>,
  actor: PostingActor,
): Promise<string> {
  const bank = await tx.bankAccount.findUnique({ where: { id: bankAccountId } });
  if (!bank || bank.kind === 'GATEWAY') throw Errors.notFound('Bank account');
  const line = await tx.bankStatementLine.create({
    data: {
      bankAccountId,
      txnDate: dateFromIso(input.txnDate),
      description: input.description,
      amount: input.amount,
      reference: input.reference,
    },
  });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'banking.statement_line_added',
      entityType: 'bank_statement_line',
      entityId: line.id,
      after: toAuditJson(input),
    },
    actor.meta,
  );
  return line.id;
}

export async function deleteStatementLine(tx: Tx, id: string, actor: PostingActor): Promise<void> {
  const line = await tx.bankStatementLine.findUnique({ where: { id } });
  if (!line) throw Errors.notFound('Statement line');
  if (line.matchedLineId) throw Errors.businessRule('Unmatch the line before deleting it.');
  await tx.bankStatementLine.delete({ where: { id } });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'banking.statement_line_deleted',
      entityType: 'bank_statement_line',
      entityId: id,
      before: toAuditJson(line),
    },
    actor.meta,
  );
}

/** Matches a statement line to a posted ledger line on the same bank account with the same signed amount. */
export async function matchStatementLine(
  tx: Tx,
  id: string,
  journalLineId: string,
  actor: PostingActor,
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM bank_statement_lines WHERE id = ${id} FOR UPDATE`;
  const s = await tx.bankStatementLine.findUnique({
    where: { id },
    include: { bankAccount: true },
  });
  if (!s) throw Errors.notFound('Statement line');
  if (s.matchedLineId)
    throw new AppError(409, 'CONFLICT', 'This statement line is already matched.');
  const jl = await tx.journalLine.findUnique({
    where: { id: journalLineId },
    include: { entry: true, statementMatch: true },
  });
  if (jl?.accountId !== s.bankAccount.accountId)
    throw Errors.validation([
      { path: 'journalLineId', message: 'Choose a ledger line on this bank account.' },
    ]);
  if (jl.entry.status === 'DRAFT')
    throw Errors.validation([
      { path: 'journalLineId', message: 'Only posted ledger lines can be matched.' },
    ]);
  if (jl.statementMatch)
    throw new AppError(409, 'CONFLICT', 'That ledger line is already matched.');
  const signed = new Decimal(m(jl.debit)).minus(m(jl.credit));
  if (!signed.equals(new Decimal(m(s.amount)))) {
    throw Errors.validation([
      {
        path: 'journalLineId',
        message: `Amounts differ: statement ${m(s.amount)}, ledger ${toMoneyString(signed)}.`,
      },
    ]);
  }
  await tx.bankStatementLine.update({
    where: { id },
    data: { matchedLineId: journalLineId, matchedAt: new Date() },
  });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'banking.statement_matched',
      entityType: 'bank_statement_line',
      entityId: id,
      metadata: { journalLineId },
    },
    actor.meta,
  );
}

export async function unmatchStatementLine(tx: Tx, id: string, actor: PostingActor): Promise<void> {
  const s = await tx.bankStatementLine.findUnique({ where: { id } });
  if (!s) throw Errors.notFound('Statement line');
  if (!s.matchedLineId) throw Errors.businessRule('This statement line is not matched.');
  await tx.bankStatementLine.update({
    where: { id },
    data: { matchedLineId: null, matchedAt: null },
  });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'banking.statement_unmatched',
      entityType: 'bank_statement_line',
      entityId: id,
    },
    actor.meta,
  );
}

export async function reconciliation(
  db: Db,
  bankAccountId: string,
  asOf: string,
): Promise<ReconciliationDto> {
  const bank = await db.bankAccount.findUnique({
    where: { id: bankAccountId },
    include: { account: true },
  });
  if (!bank) throw Errors.notFound('Bank account');
  const balance =
    (await ledgerBalances(db, [bank.accountId], asOf)).get(bank.accountId) ?? new Decimal(0);

  const ledgerLines = await db.journalLine.findMany({
    where: {
      accountId: bank.accountId,
      statementMatch: null,
      entry: { status: { in: ['POSTED', 'REVERSED'] }, entryDate: { lte: dateFromIso(asOf) } },
    },
    include: { entry: true },
    orderBy: [{ entry: { entryDate: 'asc' } }, { lineNo: 'asc' }],
    take: 500,
  });
  const statement = await db.bankStatementLine.findMany({
    where: { bankAccountId, txnDate: { lte: dateFromIso(asOf) } },
    include: statementInclude,
    orderBy: [{ txnDate: 'asc' }, { createdAt: 'asc' }],
  });
  const statementTotal = statement.reduce((acc, s) => acc.plus(m(s.amount)), new Decimal(0));
  const unmatchedLedger: LedgerCashLineDto[] = ledgerLines.map((l) => ({
    journalLineId: l.id,
    entryId: l.journalEntryId,
    entryNumber: l.entry.entryNumber ?? '',
    entryDate: isoFromDate(l.entry.entryDate),
    description: l.entry.description,
    amount: toMoneyString(new Decimal(m(l.debit)).minus(m(l.credit))),
    matchedStatementLineId: null,
  }));
  return {
    bankAccount: { id: bank.id, name: bank.account.name },
    asOf,
    ledgerBalance: toMoneyString(balance),
    statementTotal: toMoneyString(statementTotal),
    unmatchedLedger,
    unmatchedStatement: statement.filter((s) => !s.matchedLineId).map(statementDto),
    matchedCount: statement.filter((s) => s.matchedLineId).length,
  };
}

export async function listStatementLines(
  db: Db,
  bankAccountId: string,
  unmatchedOnly: boolean,
): Promise<StatementLineDto[]> {
  const rows = await db.bankStatementLine.findMany({
    where: { bankAccountId, ...(unmatchedOnly ? { matchedLineId: null } : {}) },
    include: statementInclude,
    orderBy: [{ txnDate: 'desc' }, { createdAt: 'desc' }],
    take: 500,
  });
  return rows.map(statementDto);
}

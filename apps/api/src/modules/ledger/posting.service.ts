import { isValidIsoDate } from '@businessos/shared';
import { v7 as uuidv7 } from 'uuid';
import type { Tx } from '../../lib/db.js';
import { dateFromIso, isoFromDate } from '../../lib/dates.js';
import { AppError, Errors } from '../../lib/errors.js';
import type { RequestMeta } from '../../http/route.js';
import { recordAudit, toAuditJson } from '../audit/audit.service.js';
import { lockOpenPeriodFor } from './periods.service.js';
import { controlAccountIds } from './roles.service.js';
import {
  reversalLines,
  validatePostingLines,
  type NormalizedLine,
  type PostingLine,
} from './posting-rules.js';
import { formatJournalNumber, nextDocumentNumber } from './sequence.service.js';

/**
 * The ledger's single write path (ACCOUNTING_RULES.md §1.4). Every function takes the caller's
 * transaction so that a business document, its journal entry and the audit record commit together.
 */

export interface PostingRequest {
  entryDate: string;
  description: string;
  /** Origin, e.g. INVOICE. (sourceType, sourceId, postingEvent) may be posted only once (I7). */
  sourceType: string;
  sourceId: string;
  postingEvent: string;
  lines: PostingLine[];
  /** Set only for reversal entries: the entry being reversed (written while still a draft). */
  reversalOfId?: string;
}

export interface PostingActor {
  userId: string | null;
  meta: RequestMeta | null;
}

export interface PostedEntry {
  id: string;
  entryNumber: string;
}

function assertDate(isoDate: string): void {
  if (!isValidIsoDate(isoDate))
    throw Errors.validation([{ path: 'entryDate', message: 'Invalid date' }]);
}

/** I8: every account must exist, be active and be a postable (non-group) account. */
async function assertPostableAccounts(tx: Tx, lines: readonly NormalizedLine[]): Promise<void> {
  const ids = [...new Set(lines.map((l) => l.accountId))];
  const accounts = await tx.account.findMany({
    where: { id: { in: ids } },
    select: { id: true, code: true, name: true, isActive: true, isGroup: true },
  });
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const problems: { path: string; message: string }[] = [];
  lines.forEach((l, i) => {
    const a = byId.get(l.accountId);
    if (!a) problems.push({ path: `lines.${i}.accountId`, message: 'Account not found.' });
    else if (!a.isActive)
      problems.push({ path: `lines.${i}.accountId`, message: `${a.code} ${a.name} is inactive.` });
    else if (a.isGroup)
      problems.push({
        path: `lines.${i}.accountId`,
        message: `${a.code} ${a.name} is a group account and cannot be posted to.`,
      });
  });
  const verticalIds = [
    ...new Set(lines.map((l) => l.verticalId).filter((v): v is string => v !== null)),
  ];
  if (verticalIds.length > 0) {
    const found = await tx.businessVertical.count({ where: { id: { in: verticalIds } } });
    if (found !== verticalIds.length)
      problems.push({ path: 'lines', message: 'Unknown business vertical.' });
  }
  if (problems.length > 0)
    throw new AppError(
      422,
      'BUSINESS_RULE',
      'Some lines use accounts that cannot be posted to.',
      problems,
    );
}

/** Manual journals may not touch control accounts (receivables, payables, advances). */
async function assertNoControlAccounts(tx: Tx, lines: readonly NormalizedLine[]): Promise<void> {
  const controls = await controlAccountIds(tx);
  const problems = lines
    .map((l, i) =>
      controls.has(l.accountId)
        ? {
            path: `lines.${i}.accountId`,
            message: 'Control account: use invoices, bills or payments instead.',
          }
        : null,
    )
    .filter((p): p is { path: string; message: string } => p !== null);
  if (problems.length > 0) {
    throw new AppError(
      422,
      'BUSINESS_RULE',
      'Receivable, payable and advance accounts change only through invoices, bills and payments.',
      problems,
    );
  }
}

async function insertDraft(
  tx: Tx,
  id: string,
  req: PostingRequest,
  lines: readonly NormalizedLine[],
  totalDebit: string,
  createdById: string | null,
): Promise<void> {
  const existing = await tx.journalEntry.findUnique({
    where: {
      sourceType_sourceId_postingEvent: {
        sourceType: req.sourceType,
        sourceId: req.sourceId,
        postingEvent: req.postingEvent,
      },
    },
    select: { id: true, entryNumber: true },
  });
  if (existing) {
    throw new AppError(
      409,
      'DUPLICATE_POSTING',
      'This transaction has already been posted to the ledger.',
      {
        entryId: existing.id,
        entryNumber: existing.entryNumber,
      },
    );
  }
  await tx.journalEntry.create({
    data: {
      id,
      entryDate: dateFromIso(req.entryDate),
      description: req.description,
      sourceType: req.sourceType,
      sourceId: req.sourceId,
      postingEvent: req.postingEvent,
      status: 'DRAFT',
      totalDebit,
      createdById,
      reversalOfId: req.reversalOfId ?? null,
      lines: {
        create: lines.map((l, i) => ({
          lineNo: i + 1,
          accountId: l.accountId,
          debit: l.debit,
          credit: l.credit,
          description: l.description,
          verticalId: l.verticalId,
        })),
      },
    },
  });
}

/**
 * DRAFT → POSTED: re-validates the stored lines, checks accounts and the period, assigns the
 * gap-free entry number and flips the status (the DB trigger re-checks the balance).
 */
async function finalize(tx: Tx, entryId: string, actor: PostingActor): Promise<PostedEntry> {
  const entry = await tx.journalEntry.findUnique({
    where: { id: entryId },
    include: { lines: { orderBy: { lineNo: 'asc' } } },
  });
  if (!entry) throw Errors.notFound('Journal entry');
  if (entry.status !== 'DRAFT')
    throw new AppError(409, 'LEDGER_IMMUTABLE', 'Only draft entries can be posted.');

  const entryDate = isoFromDate(entry.entryDate);
  const { lines, totalDebit } = validatePostingLines(
    entry.lines.map((l) => ({
      accountId: l.accountId,
      debit: l.debit.toFixed(2),
      credit: l.credit.toFixed(2),
      description: l.description,
      verticalId: l.verticalId,
    })),
  );
  await assertPostableAccounts(tx, lines);
  if (entry.sourceType === 'MANUAL_JOURNAL') await assertNoControlAccounts(tx, lines);
  const periodId = await lockOpenPeriodFor(tx, entryDate);
  const { value, fyShort } = await nextDocumentNumber(tx, 'JOURNAL', entryDate);
  const entryNumber = formatJournalNumber(value, fyShort);

  await tx.journalEntry.update({
    where: { id: entry.id },
    data: {
      status: 'POSTED',
      entryNumber,
      periodId,
      totalDebit,
      postedAt: new Date(),
      postedById: actor.userId,
    },
  });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'ledger.journal_posted',
      entityType: 'journal_entry',
      entityId: entry.id,
      after: {
        entryNumber,
        entryDate,
        sourceType: entry.sourceType,
        sourceId: entry.sourceId,
        postingEvent: entry.postingEvent,
        totalDebit,
        lines: lines.map((l) => ({ accountId: l.accountId, debit: l.debit, credit: l.credit })),
      },
    },
    actor.meta,
  );
  return { id: entry.id, entryNumber };
}

/** Posts a system-generated entry in one step (used by invoices, payments, etc.). */
export async function postEntry(
  tx: Tx,
  req: PostingRequest,
  actor: PostingActor,
): Promise<PostedEntry> {
  assertDate(req.entryDate);
  const { lines, totalDebit } = validatePostingLines(req.lines);
  await assertPostableAccounts(tx, lines);
  // Fail fast on a closed period before writing anything.
  await lockOpenPeriodFor(tx, req.entryDate);
  const id = uuidv7();
  await insertDraft(tx, id, req, lines, totalDebit, actor.userId);
  return finalize(tx, id, actor);
}

/** Posts an existing manual draft. */
export async function postDraft(
  tx: Tx,
  entryId: string,
  actor: PostingActor,
): Promise<PostedEntry> {
  // Lock the draft row so two concurrent "post" clicks cannot both proceed.
  await tx.$queryRaw`SELECT id FROM journal_entries WHERE id = ${entryId} FOR UPDATE`;
  return finalize(tx, entryId, actor);
}

/** Creates a manual draft (validated for balance, not yet posted). */
export async function createManualDraft(
  tx: Tx,
  input: { entryDate: string; description: string; lines: PostingLine[] },
  actor: PostingActor,
): Promise<string> {
  assertDate(input.entryDate);
  const { lines, totalDebit } = validatePostingLines(input.lines);
  await assertPostableAccounts(tx, lines);
  await assertNoControlAccounts(tx, lines);
  const id = uuidv7();
  await insertDraft(
    tx,
    id,
    { ...input, sourceType: 'MANUAL_JOURNAL', sourceId: id, postingEvent: 'MANUAL' },
    lines,
    totalDebit,
    actor.userId,
  );
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'ledger.journal_draft_created',
      entityType: 'journal_entry',
      entityId: id,
      after: toAuditJson(input),
    },
    actor.meta,
  );
  return id;
}

export async function updateManualDraft(
  tx: Tx,
  entryId: string,
  input: { entryDate: string; description: string; lines: PostingLine[] },
  actor: PostingActor,
): Promise<void> {
  assertDate(input.entryDate);
  await tx.$queryRaw`SELECT id FROM journal_entries WHERE id = ${entryId} FOR UPDATE`;
  const entry = await tx.journalEntry.findUnique({
    where: { id: entryId },
    include: { lines: true },
  });
  if (!entry) throw Errors.notFound('Journal entry');
  if (entry.status !== 'DRAFT')
    throw new AppError(
      409,
      'LEDGER_IMMUTABLE',
      'Posted entries cannot be edited. Reverse the entry instead.',
    );
  if (entry.sourceType !== 'MANUAL_JOURNAL')
    throw Errors.businessRule('Only manual journal drafts can be edited.');

  const { lines, totalDebit } = validatePostingLines(input.lines);
  await assertPostableAccounts(tx, lines);
  await assertNoControlAccounts(tx, lines);
  await tx.journalLine.deleteMany({ where: { journalEntryId: entryId } });
  await tx.journalEntry.update({
    where: { id: entryId },
    data: {
      entryDate: dateFromIso(input.entryDate),
      description: input.description,
      totalDebit,
      lines: {
        create: lines.map((l, i) => ({
          lineNo: i + 1,
          accountId: l.accountId,
          debit: l.debit,
          credit: l.credit,
          description: l.description,
          verticalId: l.verticalId,
        })),
      },
    },
  });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'ledger.journal_draft_updated',
      entityType: 'journal_entry',
      entityId: entryId,
      before: {
        entryDate: isoFromDate(entry.entryDate),
        description: entry.description,
        lines: entry.lines.map((l) => ({
          accountId: l.accountId,
          debit: l.debit.toFixed(2),
          credit: l.credit.toFixed(2),
        })),
      },
      after: toAuditJson(input),
    },
    actor.meta,
  );
}

export async function deleteManualDraft(
  tx: Tx,
  entryId: string,
  actor: PostingActor,
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM journal_entries WHERE id = ${entryId} FOR UPDATE`;
  const entry = await tx.journalEntry.findUnique({ where: { id: entryId } });
  if (!entry) throw Errors.notFound('Journal entry');
  if (entry.status !== 'DRAFT')
    throw new AppError(
      409,
      'LEDGER_IMMUTABLE',
      'Posted entries cannot be deleted. Reverse the entry instead.',
    );
  if (entry.sourceType !== 'MANUAL_JOURNAL')
    throw Errors.businessRule('Only manual journal drafts can be deleted.');
  await tx.journalLine.deleteMany({ where: { journalEntryId: entryId } });
  await tx.journalEntry.delete({ where: { id: entryId } });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'ledger.journal_draft_deleted',
      entityType: 'journal_entry',
      entityId: entryId,
      before: { description: entry.description },
    },
    actor.meta,
  );
}

/**
 * I5: reverses a posted entry with an exact mirror entry dated `reversalDate` (which must be in an
 * open period and not before the original). The original keeps its lines and becomes REVERSED.
 */
export async function reverseEntry(
  tx: Tx,
  entryId: string,
  input: { reversalDate: string; reason: string },
  actor: PostingActor,
): Promise<PostedEntry> {
  assertDate(input.reversalDate);
  await tx.$queryRaw`SELECT id FROM journal_entries WHERE id = ${entryId} FOR UPDATE`;
  const original = await tx.journalEntry.findUnique({
    where: { id: entryId },
    include: { lines: { orderBy: { lineNo: 'asc' } } },
  });
  if (!original) throw Errors.notFound('Journal entry');
  if (original.status === 'REVERSED')
    throw new AppError(409, 'LEDGER_IMMUTABLE', 'This entry has already been reversed.');
  if (original.status !== 'POSTED')
    throw Errors.businessRule('Only posted entries can be reversed. Delete the draft instead.');
  if (original.reversalOfId)
    throw Errors.businessRule(
      'A reversal entry cannot itself be reversed. Post a new entry instead.',
    );
  const originalDate = isoFromDate(original.entryDate);
  if (input.reversalDate < originalDate) {
    throw Errors.validation(
      [
        {
          path: 'reversalDate',
          message: `Must be on or after the original date (${originalDate}).`,
        },
      ],
      'The reversal date cannot be before the original entry.',
    );
  }

  const lines = reversalLines(
    original.lines.map((l) => ({
      accountId: l.accountId,
      debit: l.debit.toFixed(2),
      credit: l.credit.toFixed(2),
      description: l.description,
      verticalId: l.verticalId,
    })),
  );
  const reversal = await postEntry(
    tx,
    {
      entryDate: input.reversalDate,
      description: `Reversal of ${original.entryNumber ?? original.id}: ${input.reason}`,
      sourceType: 'JOURNAL_REVERSAL',
      sourceId: original.id,
      postingEvent: 'REVERSAL',
      lines,
      reversalOfId: original.id,
    },
    actor,
  );
  // Link the original to its reversal: the only change the DB allows on a POSTED entry.
  await tx.journalEntry.update({
    where: { id: original.id },
    data: { status: 'REVERSED', reversedById: reversal.id },
  });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'ledger.journal_reversed',
      entityType: 'journal_entry',
      entityId: original.id,
      metadata: {
        reversalEntryId: reversal.id,
        reversalNumber: reversal.entryNumber,
        reason: input.reason,
      },
    },
    actor.meta,
  );
  return reversal;
}

import { createHash } from 'node:crypto';
import {
  Decimal,
  addDays,
  toMoneyString,
  type MatchSuggestionDto,
  type StatementImportResultDto,
  type statementImportSchema,
} from '@businessos/shared';
import type { z } from 'zod';
import type { Db, Tx } from '../../lib/db.js';
import { dateFromIso, isoFromDate } from '../../lib/dates.js';
import { Errors } from '../../lib/errors.js';
import { recordAudit } from '../audit/audit.service.js';
import { m } from '../documents/document-lines.js';
import type { PostingActor } from '../ledger/posting.service.js';
import { matchStatementLine } from './banking.service.js';

/** Days either side of the statement date in which a ledger line can match. */
const WINDOW_DAYS = 3;

/**
 * Imports parsed statement rows. Each row's hash includes its occurrence number among identical rows
 * in the file, so two genuine identical transactions both import, while re-importing the same file
 * (or an overlapping one) adds nothing twice (unique bank account + hash).
 */
export async function importStatement(
  tx: Tx,
  bankAccountId: string,
  input: z.output<typeof statementImportSchema>,
  actor: PostingActor,
): Promise<StatementImportResultDto> {
  const bank = await tx.bankAccount.findUnique({ where: { id: bankAccountId } });
  if (!bank || bank.kind === 'GATEWAY') throw Errors.notFound('Bank account');
  const seen = new Map<string, number>();
  const data = input.rows.map((r) => {
    const amount = toMoneyString(new Decimal(r.amount));
    const base = [
      r.txnDate,
      amount,
      r.description.trim().toLowerCase(),
      (r.reference ?? '').trim().toLowerCase(),
    ].join('|');
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return {
      bankAccountId,
      txnDate: dateFromIso(r.txnDate),
      description: r.description,
      amount,
      reference: r.reference,
      importHash: createHash('sha256')
        .update(`${base}|${String(n)}`)
        .digest('hex'),
    };
  });
  const result = await tx.bankStatementLine.createMany({ data, skipDuplicates: true });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'banking.statement_imported',
      entityType: 'bank_account',
      entityId: bankAccountId,
      metadata: { rows: data.length, imported: result.count },
    },
    actor.meta,
  );
  return { imported: result.count, duplicates: data.length - result.count, autoMatched: 0 };
}

async function candidatesFor(
  db: Db | Tx,
  accountId: string,
  line: { txnDate: Date; amount: { toFixed(dp: number): string } },
) {
  const date = isoFromDate(line.txnDate);
  const amount = new Decimal(m(line.amount));
  const rows = await db.journalLine.findMany({
    where: {
      accountId,
      statementMatch: null,
      entry: {
        status: { in: ['POSTED', 'REVERSED'] },
        entryDate: {
          gte: dateFromIso(addDays(date, -WINDOW_DAYS)),
          lte: dateFromIso(addDays(date, WINDOW_DAYS)),
        },
      },
      ...(amount.isPositive()
        ? { debit: amount.toFixed(2) }
        : { credit: amount.negated().toFixed(2) }),
    },
    include: { entry: true },
    take: 10,
  });
  return rows.map((l) => ({
    journalLineId: l.id,
    entryNumber: l.entry.entryNumber ?? '',
    entryDate: isoFromDate(l.entry.entryDate),
    description: l.entry.description,
    amount: toMoneyString(new Decimal(m(l.debit)).minus(m(l.credit))),
  }));
}

/** Ledger lines with the same signed amount within ±3 days, for each unmatched statement line. */
export async function matchSuggestions(
  db: Db,
  bankAccountId: string,
): Promise<MatchSuggestionDto[]> {
  const bank = await db.bankAccount.findUnique({ where: { id: bankAccountId } });
  if (!bank) throw Errors.notFound('Bank account');
  const lines = await db.bankStatementLine.findMany({
    where: { bankAccountId, matchedLineId: null },
    orderBy: { txnDate: 'asc' },
    take: 200,
  });
  const out: MatchSuggestionDto[] = [];
  for (const l of lines) {
    const candidates = await candidatesFor(db, bank.accountId, l);
    if (candidates.length > 0)
      out.push({
        statementLineId: l.id,
        txnDate: isoFromDate(l.txnDate),
        description: l.description,
        amount: m(l.amount),
        candidates,
      });
  }
  return out;
}

/**
 * Matches only unambiguous pairs: one candidate for the statement line, and that ledger line is the
 * candidate of no other statement line. Everything else is left for a person to decide.
 */
export async function autoMatch(
  db: Db,
  bankAccountId: string,
  actor: PostingActor,
): Promise<number> {
  const suggestions = await matchSuggestions(db, bankAccountId);
  const uses = new Map<string, number>();
  for (const s of suggestions)
    for (const c of s.candidates) uses.set(c.journalLineId, (uses.get(c.journalLineId) ?? 0) + 1);
  let matched = 0;
  for (const s of suggestions) {
    const [only] = s.candidates;
    if (s.candidates.length !== 1 || !only || uses.get(only.journalLineId) !== 1) continue;
    await db.$transaction((tx) =>
      matchStatementLine(tx, s.statementLineId, only.journalLineId, actor),
    );
    matched++;
  }
  return matched;
}

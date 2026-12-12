import type {
  JournalEntryDto,
  JournalEntrySummaryDto,
  JournalListQuery,
  PaginationMeta,
} from '@businessos/shared';
import type { JournalEntry, Prisma } from '../../generated/prisma/client.js';
import type { Db } from '../../lib/db.js';
import { dateFromIso, isoFromDate } from '../../lib/dates.js';
import { Errors } from '../../lib/errors.js';

function summary(e: JournalEntry): JournalEntrySummaryDto {
  return {
    id: e.id,
    entryNumber: e.entryNumber,
    entryDate: isoFromDate(e.entryDate),
    description: e.description,
    status: e.status,
    sourceType: e.sourceType,
    sourceId: e.sourceId,
    postingEvent: e.postingEvent,
    totalDebit: e.totalDebit.toFixed(2),
    reversalOfId: e.reversalOfId,
    reversedById: e.reversedById,
    createdAt: e.createdAt.toISOString(),
    postedAt: e.postedAt?.toISOString() ?? null,
  };
}

export async function listJournals(
  db: Db,
  q: JournalListQuery,
): Promise<{ data: JournalEntrySummaryDto[]; meta: PaginationMeta }> {
  const where: Prisma.JournalEntryWhereInput = {
    ...(q.status ? { status: q.status } : {}),
    ...(q.sourceType ? { sourceType: q.sourceType } : {}),
    ...(q.from || q.to
      ? {
          entryDate: {
            ...(q.from ? { gte: dateFromIso(q.from) } : {}),
            ...(q.to ? { lte: dateFromIso(q.to) } : {}),
          },
        }
      : {}),
    ...(q.q
      ? { OR: [{ description: { contains: q.q } }, { entryNumber: { contains: q.q } }] }
      : {}),
  };
  const [total, rows] = await Promise.all([
    db.journalEntry.count({ where }),
    db.journalEntry.findMany({
      where,
      orderBy: [{ entryDate: 'desc' }, { entryNumber: 'desc' }, { createdAt: 'desc' }],
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
  ]);
  return { data: rows.map(summary), meta: { page: q.page, pageSize: q.pageSize, total } };
}

export async function getJournal(db: Db, id: string): Promise<JournalEntryDto> {
  const e = await db.journalEntry.findUnique({
    where: { id },
    include: {
      lines: {
        orderBy: { lineNo: 'asc' },
        include: { account: { select: { code: true, name: true } } },
      },
      createdBy: { select: { id: true, name: true } },
      postedBy: { select: { id: true, name: true } },
      reversalOf: { select: { id: true, entryNumber: true } },
      reversal: { select: { id: true, entryNumber: true } },
    },
  });
  if (!e) throw Errors.notFound('Journal entry');
  return {
    ...summary(e),
    lines: e.lines.map((l) => ({
      id: l.id,
      lineNo: l.lineNo,
      accountId: l.accountId,
      accountCode: l.account.code,
      accountName: l.account.name,
      debit: l.debit.toFixed(2),
      credit: l.credit.toFixed(2),
      description: l.description,
    })),
    createdBy: e.createdBy,
    postedBy: e.postedBy,
    reversalOf: e.reversalOf,
    reversedBy: e.reversal,
  };
}

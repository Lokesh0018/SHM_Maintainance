import {
  DEBIT_NORMAL_TYPES,
  Decimal,
  toMoneyString,
  type AccountType,
  type GeneralLedgerDto,
  type TrialBalanceDto,
  type TrialBalanceRow,
} from '@businessos/shared';
import type { Db } from '../../lib/db.js';
import { isoFromDate } from '../../lib/dates.js';
import { Errors } from '../../lib/errors.js';

/** Statuses that count in reports: posted entries, and reversed originals (their reversal is also posted). */
const REPORTABLE = ['POSTED', 'REVERSED'] as const;

type Num = { toString(): string } | string | number | null;
const dec = (v: Num) => new Decimal(v === null ? '0' : v.toString());

/**
 * Trial balance over posted ledger lines (I9). Includes every active postable account and any
 * account with activity. Balances are cumulative (no year-end close yet; ACCOUNTING_RULES.md §6).
 */
export async function trialBalance(db: Db, from: string, to: string): Promise<TrialBalanceDto> {
  const rows = await db.$queryRaw<
    {
      id: string;
      code: string;
      name: string;
      account_type: AccountType;
      is_active: number | boolean;
      opening: Num;
      period_debit: Num;
      period_credit: Num;
    }[]
  >`
    SELECT a.id, a.code, a.name, a.account_type, a.is_active,
      COALESCE(SUM(CASE WHEN e.entry_date < ${from} THEN l.debit - l.credit END), 0) AS opening,
      COALESCE(SUM(CASE WHEN e.entry_date BETWEEN ${from} AND ${to} THEN l.debit END), 0) AS period_debit,
      COALESCE(SUM(CASE WHEN e.entry_date BETWEEN ${from} AND ${to} THEN l.credit END), 0) AS period_credit
    FROM accounts a
    LEFT JOIN journal_lines l ON l.account_id = a.id
    LEFT JOIN journal_entries e ON e.id = l.journal_entry_id AND e.status IN (${REPORTABLE[0]}, ${REPORTABLE[1]})
    WHERE a.is_group = FALSE
    GROUP BY a.id, a.code, a.name, a.account_type, a.is_active
    ORDER BY a.code`;

  let tDr = new Decimal(0);
  let tCr = new Decimal(0);
  let cDr = new Decimal(0);
  let cCr = new Decimal(0);
  const out: TrialBalanceRow[] = [];
  for (const r of rows) {
    const opening = dec(r.opening);
    const pd = dec(r.period_debit);
    const pc = dec(r.period_credit);
    const closing = opening.plus(pd).minus(pc);
    const active = r.is_active === true || r.is_active === 1;
    if (!active && opening.isZero() && pd.isZero() && pc.isZero()) continue;
    const closingDebit = closing.isPositive() && !closing.isZero() ? closing : new Decimal(0);
    const closingCredit = closing.isNegative() ? closing.abs() : new Decimal(0);
    tDr = tDr.plus(pd);
    tCr = tCr.plus(pc);
    cDr = cDr.plus(closingDebit);
    cCr = cCr.plus(closingCredit);
    out.push({
      accountId: r.id,
      code: r.code,
      name: r.name,
      accountType: r.account_type,
      openingBalance: toMoneyString(opening),
      periodDebit: toMoneyString(pd),
      periodCredit: toMoneyString(pc),
      closingDebit: toMoneyString(closingDebit),
      closingCredit: toMoneyString(closingCredit),
    });
  }
  return {
    from,
    to,
    rows: out,
    totals: {
      periodDebit: toMoneyString(tDr),
      periodCredit: toMoneyString(tCr),
      closingDebit: toMoneyString(cDr),
      closingCredit: toMoneyString(cCr),
    },
    balanced: tDr.equals(tCr) && cDr.equals(cCr),
  };
}

export const GL_MAX_LINES = 2000;

/** General ledger for one account with opening balance and running balance (normal direction). */
export async function generalLedger(
  db: Db,
  accountId: string,
  from: string,
  to: string,
): Promise<GeneralLedgerDto> {
  const account = await db.account.findUnique({ where: { id: accountId } });
  if (!account) throw Errors.notFound('Account');
  if (account.isGroup)
    throw Errors.businessRule('Choose a postable account; group accounts have no ledger lines.');
  const sign = DEBIT_NORMAL_TYPES.includes(account.accountType) ? 1 : -1;

  const [openingRow] = await db.$queryRaw<{ opening: Num }[]>`
    SELECT COALESCE(SUM(l.debit - l.credit), 0) AS opening
    FROM journal_lines l JOIN journal_entries e ON e.id = l.journal_entry_id
    WHERE l.account_id = ${accountId} AND e.status IN (${REPORTABLE[0]}, ${REPORTABLE[1]}) AND e.entry_date < ${from}`;

  // Totals over the whole range in SQL, so they stay correct even if the line list is truncated.
  const [totalsRow] = await db.$queryRaw<{ total_debit: Num; total_credit: Num }[]>`
    SELECT COALESCE(SUM(l.debit), 0) AS total_debit, COALESCE(SUM(l.credit), 0) AS total_credit
    FROM journal_lines l JOIN journal_entries e ON e.id = l.journal_entry_id
    WHERE l.account_id = ${accountId} AND e.status IN (${REPORTABLE[0]}, ${REPORTABLE[1]})
      AND e.entry_date BETWEEN ${from} AND ${to}`;
  const totalDebit = dec(totalsRow?.total_debit ?? 0);
  const totalCredit = dec(totalsRow?.total_credit ?? 0);

  const lines = await db.journalLine.findMany({
    where: {
      accountId,
      entry: {
        status: { in: [...REPORTABLE] },
        entryDate: { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) },
      },
    },
    include: {
      entry: { select: { id: true, entryNumber: true, entryDate: true, description: true } },
    },
    orderBy: [
      { entry: { entryDate: 'asc' } },
      { entry: { entryNumber: 'asc' } },
      { lineNo: 'asc' },
    ],
    take: GL_MAX_LINES + 1,
  });
  const truncated = lines.length > GL_MAX_LINES;
  const shown = truncated ? lines.slice(0, GL_MAX_LINES) : lines;

  const opening = dec(openingRow?.opening ?? 0).times(sign);
  let running = opening;
  const out = shown.map((l) => {
    const d = dec(l.debit.toString());
    const c = dec(l.credit.toString());
    running = running.plus(d.minus(c).times(sign));
    return {
      lineId: l.id,
      entryId: l.entry.id,
      entryNumber: l.entry.entryNumber ?? '',
      entryDate: isoFromDate(l.entry.entryDate),
      description: l.entry.description,
      lineDescription: l.description,
      debit: toMoneyString(d),
      credit: toMoneyString(c),
      balance: toMoneyString(running),
    };
  });

  return {
    account: {
      id: account.id,
      code: account.code,
      name: account.name,
      accountType: account.accountType,
    },
    from,
    to,
    openingBalance: toMoneyString(opening),
    closingBalance: toMoneyString(opening.plus(totalDebit.minus(totalCredit).times(sign))),
    totalDebit: toMoneyString(totalDebit),
    totalCredit: toMoneyString(totalCredit),
    lines: out,
    truncated,
  };
}

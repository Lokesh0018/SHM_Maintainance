import { financialYearOf, type AccountingPeriodDto } from '@businessos/shared';
import type { AccountingPeriod } from '../../generated/prisma/client.js';
import type { Tx } from '../../lib/db.js';
import { dateFromIso, isoFromDate } from '../../lib/dates.js';
import { AppError, Errors } from '../../lib/errors.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The 12 monthly periods (April–March) of the financial year containing `isoDate`. */
export function monthlyPeriods(isoDate: string) {
  const fy = financialYearOf(isoDate);
  const startYear = Number(fy.startDate.slice(0, 4));
  return Array.from({ length: 12 }, (_, i) => {
    const monthIndex = (3 + i) % 12; // April = 3
    const year = i < 9 ? startYear : startYear + 1;
    const start = new Date(Date.UTC(year, monthIndex, 1));
    const end = new Date(Date.UTC(year, monthIndex + 1, 0));
    return {
      fiscalYear: fy.label,
      name: `${MONTHS[monthIndex] ?? ''} ${year}`,
      startDate: start,
      endDate: end,
    };
  });
}

export async function ensureFiscalYearPeriods(tx: Tx, isoDate: string): Promise<void> {
  await tx.accountingPeriod.createMany({ data: monthlyPeriods(isoDate), skipDuplicates: true });
}

/**
 * Finds the period for a business date, creating the financial year's periods if needed, and
 * takes a shared lock so a concurrent close waits for this transaction (I6).
 * Throws PERIOD_CLOSED if the period is closed.
 */
export async function lockOpenPeriodFor(tx: Tx, isoDate: string): Promise<string> {
  await ensureFiscalYearPeriods(tx, isoDate);
  const rows = await tx.$queryRaw<{ id: string; status: string; name: string }[]>`
    SELECT id, status, name FROM accounting_periods
    WHERE start_date <= ${isoDate} AND end_date >= ${isoDate}
    LOCK IN SHARE MODE`;
  const period = rows[0];
  if (!period) throw Errors.businessRule(`No accounting period covers ${isoDate}.`);
  if (period.status !== 'OPEN') {
    throw new AppError(
      422,
      'PERIOD_CLOSED',
      `The accounting period ${period.name} is closed. Choose a date in an open period.`,
    );
  }
  return period.id;
}

export function periodToDto(p: AccountingPeriod): AccountingPeriodDto {
  return {
    id: p.id,
    fiscalYear: p.fiscalYear,
    name: p.name,
    startDate: isoFromDate(p.startDate),
    endDate: isoFromDate(p.endDate),
    status: p.status,
    closedAt: p.closedAt?.toISOString() ?? null,
  };
}

export { dateFromIso };

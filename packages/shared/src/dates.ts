import { z } from 'zod';

export const BUSINESS_TIMEZONE = 'Asia/Kolkata';
/** Financial year starts in April (month index 4, 1-based). */
export const FY_START_MONTH = 4;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidIsoDate(value: string): boolean {
  const m = ISO_DATE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/** A business (calendar) date, YYYY-MM-DD, without time zone. */
export const isoDateSchema = z
  .string()
  .refine(isValidIsoDate, { error: 'Must be a valid date (YYYY-MM-DD)' });

/** Today's business date in Asia/Kolkata as YYYY-MM-DD. */
export function businessToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: BUSINESS_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export interface FinancialYear {
  /** e.g. "2026-27" */
  label: string;
  /** e.g. "26-27", used in document numbers */
  shortLabel: string;
  startDate: string;
  endDate: string;
}

export function financialYearOf(isoDate: string): FinancialYear {
  if (!isValidIsoDate(isoDate)) throw new RangeError(`Invalid date: ${isoDate}`);
  const year = Number(isoDate.slice(0, 4));
  const month = Number(isoDate.slice(5, 7));
  const startYear = month >= FY_START_MONTH ? year : year - 1;
  const endYear = startYear + 1;
  const pad = (n: number) => String(n % 100).padStart(2, '0');
  return {
    label: `${startYear}-${pad(endYear)}`,
    shortLabel: `${pad(startYear)}-${pad(endYear)}`,
    startDate: `${startYear}-04-01`,
    endDate: `${endYear}-03-31`,
  };
}

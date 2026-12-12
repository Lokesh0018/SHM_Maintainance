/** A business date (YYYY-MM-DD) as the Date Prisma expects for a DATE column (UTC midnight). */
export function dateFromIso(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00.000Z`);
}

/** A DATE column value back to YYYY-MM-DD. */
export function isoFromDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

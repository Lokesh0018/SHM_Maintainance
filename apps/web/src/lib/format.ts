import { BUSINESS_TIMEZONE } from '@businessos/shared';

const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
});

/**
 * Display-only INR formatting with Indian digit grouping (₹12,34,567.00).
 * Input is the API's decimal string. Never use the result, or Number(), for calculations.
 */
export function formatINR(amount: string): string {
  return inr.format(Number(amount));
}

const dateTime = new Intl.DateTimeFormat('en-IN', {
  timeZone: BUSINESS_TIMEZONE,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
});

/** UTC timestamp (ISO) shown in Asia/Kolkata. */
export function formatDateTime(iso: string): string {
  return dateTime.format(new Date(iso));
}

const dateOnly = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'UTC',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

/** Business date (YYYY-MM-DD, no time zone) shown as e.g. 05 Apr 2026. */
export function formatDate(isoDate: string): string {
  return dateOnly.format(new Date(`${isoDate}T00:00:00Z`));
}

export function formatDuration(totalSeconds: number): string {
  const d = Math.floor(totalSeconds / 86_400);
  const h = Math.floor((totalSeconds % 86_400) / 3_600);
  const m = Math.floor((totalSeconds % 3_600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

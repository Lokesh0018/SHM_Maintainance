import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime, formatDuration, formatINR } from './format';

describe('format', () => {
  it('formats INR with Indian grouping', () => {
    expect(formatINR('1234567.5')).toBe('₹12,34,567.50');
    expect(formatINR('0.00')).toBe('₹0.00');
  });

  it('shows UTC timestamps in IST', () => {
    // 18:30 UTC is midnight IST the next day.
    expect(formatDateTime('2026-03-31T18:30:00.000Z')).toMatch(/01 Apr 2026/);
  });

  it('does not shift business dates across time zones', () => {
    expect(formatDate('2026-04-01')).toBe('01 Apr 2026');
  });

  it('formats durations', () => {
    expect(formatDuration(59)).toBe('0m');
    expect(formatDuration(3_700)).toBe('1h 1m');
    expect(formatDuration(90_000)).toBe('1d 1h');
  });
});

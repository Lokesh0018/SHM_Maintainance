import { describe, expect, it } from 'vitest';
import {
  daysBetween,
  domainInputSchema,
  reminderStage,
  reminderSettingsSchema,
} from './infrastructure.js';

const W = [30, 15, 7, 3];

describe('reminderStage', () => {
  it('is silent outside every window', () => {
    expect(reminderStage(31, W)).toBeNull();
    expect(reminderStage(400, W)).toBeNull();
  });
  it('picks the smallest window containing the days left', () => {
    expect(reminderStage(30, W)).toEqual({ kind: 'window', days: 30 });
    expect(reminderStage(16, W)).toEqual({ kind: 'window', days: 30 });
    expect(reminderStage(15, W)).toEqual({ kind: 'window', days: 15 });
    expect(reminderStage(10, W)).toEqual({ kind: 'window', days: 15 });
    expect(reminderStage(7, W)).toEqual({ kind: 'window', days: 7 });
    expect(reminderStage(3, W)).toEqual({ kind: 'window', days: 3 });
    expect(reminderStage(0, W)).toEqual({ kind: 'window', days: 3 });
  });
  it('flags expired assets', () => {
    expect(reminderStage(-1, W)).toEqual({ kind: 'expired' });
  });
  it('works with any window order', () => {
    expect(reminderStage(5, [3, 30, 7])).toEqual({ kind: 'window', days: 7 });
  });
});

describe('daysBetween', () => {
  it('counts calendar days across months and years', () => {
    expect(daysBetween('2026-12-12', '2026-12-12')).toBe(0);
    expect(daysBetween('2026-12-12', '2027-01-11')).toBe(30);
    expect(daysBetween('2026-12-12', '2026-12-01')).toBe(-11);
  });
});

describe('schemas', () => {
  it('normalises and validates domain names', () => {
    const base = {
      websiteId: '01900000-0000-7000-8000-000000000001',
      autoRenew: true,
      status: 'ACTIVE',
      notes: '',
      registrar: '',
      dnsProvider: '',
      registeredOn: '',
      expiresOn: '2027-01-01',
      renewalCost: '',
    };
    expect(domainInputSchema.parse({ ...base, name: ' SHMTechnologies.IN ' }).name).toBe(
      'shmtechnologies.in',
    );
    expect(domainInputSchema.safeParse({ ...base, name: 'https://x.com' }).success).toBe(false);
    expect(domainInputSchema.safeParse({ ...base, name: 'localhost' }).success).toBe(false);
  });
  it('rejects duplicate reminder windows', () => {
    expect(reminderSettingsSchema.safeParse({ days: [30, 30] }).success).toBe(false);
    expect(reminderSettingsSchema.safeParse({ days: [60, 30, 7] }).success).toBe(true);
  });
});

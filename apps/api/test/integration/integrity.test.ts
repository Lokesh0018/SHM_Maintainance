import { describe, expect, it, afterAll } from 'vitest';
import { integrityChecks } from '../../src/modules/system/integrity.service.js';
import { createTestContext } from './helpers.js';

/**
 * Phase 9 financial-invariant suite: run over everything the other test files posted (invoices,
 * receipts, bills, payments, transfers, journals, AMC and Razorpay, projects, client funds, payroll).
 */
const { db } = createTestContext();
afterAll(async () => {
  await db.$disconnect();
});

describe('financial invariants over the whole test ledger', () => {
  it('every invariant holds', async () => {
    const checks = await integrityChecks(db);
    expect(checks.length).toBeGreaterThanOrEqual(13);
    const failed = checks.filter((c) => !c.ok).map((c) => `${c.key}: ${c.detail}`);
    expect(failed).toEqual([]);
  });
});

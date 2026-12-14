import { describe, expect, it, afterAll } from 'vitest';
import { STRICT_SQL_MODE } from '../../src/lib/db.js';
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

describe('database session guarantees', () => {
  it('every connection runs in strict mode and UTC, whatever the server defaults', async () => {
    const [row] = await db.$queryRaw<{ mode: string; tz: string }[]>`
      SELECT @@SESSION.sql_mode AS mode, @@SESSION.time_zone AS tz`;
    for (const flag of STRICT_SQL_MODE.split(',')) expect(row?.mode.split(',')).toContain(flag);
    expect(row?.tz).toBe('+00:00');
    // NOW() is UTC, so it matches the app clock (stored values are UTC).
    const [clock] = await db.$queryRaw<{ now: Date }[]>`SELECT NOW(3) AS now`;
    expect(Math.abs((clock?.now.getTime() ?? 0) - Date.now())).toBeLessThan(60_000);
  });
});

describe('text search', () => {
  it('text search works and ignores case (Prisma "contains" on MySQL and MariaDB)', async () => {
    const name = `Search Probe ${String(Date.now())}`;
    const client = await db.client.create({ data: { name, clientType: 'BUSINESS' } });
    const found = await db.client.findMany({
      where: { name: { contains: name.toUpperCase().slice(7) } },
      select: { id: true },
    });
    expect(found.map((c) => c.id)).toContain(client.id);
    await db.client.delete({ where: { id: client.id } });
  });
});

import { randomBytes } from 'node:crypto';
import { SUPER_ADMIN_ROLE } from '@businessos/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../src/lib/password.js';
import { inTransaction } from '../../src/lib/transactions.js';
import { postEntry, reverseEntry } from '../../src/modules/ledger/posting.service.js';
import { PASSWORD, createTestContext, createUser, signIn, type Session } from './helpers.js';

/**
 * Ledger invariants against real MySQL (ACCOUNTING_RULES.md §5), through the posting service that
 * invoices, bills, payments, AMC, marketing and training use (there are no manual journal routes).
 * Posted entries can never be deleted, so each test creates its own accounts and asserts on them.
 */
const { app, db } = createTestContext();
const LEDGER_USER = 'ledger-tester@example.com';
let s: Session;
let userId: string;

async function newAccount(
  type: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE',
  opts: { group?: boolean; active?: boolean } = {},
) {
  const parent = await db.account.findUniqueOrThrow({
    where: { code: { ASSET: '1', LIABILITY: '2', EQUITY: '3', INCOME: '4', EXPENSE: '5' }[type] },
  });
  return db.account.create({
    data: {
      code: `T${randomBytes(5).toString('hex')}`,
      name: `Test ${type.toLowerCase()}`,
      accountType: type,
      parentId: parent.id,
      isGroup: opts.group ?? false,
      isActive: opts.active ?? true,
    },
  });
}

const line = (accountId: string, debit: string, credit: string) => ({
  accountId,
  debit,
  credit,
  description: '',
});

const actor = () => ({ userId, meta: null });
async function postTest(
  entryDate: string,
  lines: ReturnType<typeof line>[],
  description = 'Test entry',
) {
  return inTransaction(db, (tx) =>
    postEntry(
      tx,
      {
        entryDate,
        description,
        sourceType: 'TEST_DOC',
        sourceId: `t-${randomBytes(8).toString('hex')}`,
        postingEvent: 'POSTED',
        lines,
      },
      actor(),
    ),
  );
}
async function balanceOf(accountId: string): Promise<string> {
  const rows = await db.$queryRaw<{ b: { toString(): string } }[]>`
    SELECT COALESCE(SUM(l.debit - l.credit), 0) AS b FROM journal_lines l
    JOIN journal_entries e ON e.id = l.journal_entry_id
    WHERE l.account_id = ${accountId} AND e.status IN ('POSTED', 'REVERSED')`;
  return Number(rows[0]?.b.toString() ?? '0').toFixed(2);
}

beforeAll(async () => {
  const existing = await db.user.findUnique({ where: { email: LEDGER_USER } });
  if (existing) {
    await db.user.update({
      where: { id: existing.id },
      data: {
        passwordHash: await hashPassword(PASSWORD),
        isActive: true,
        mustChangePassword: false,
      },
    });
    await db.userTotp.deleteMany({ where: { userId: existing.id } });
    await db.loginAttempt.deleteMany({ where: { email: LEDGER_USER } });
    const role = await db.role.findUniqueOrThrow({ where: { key: SUPER_ADMIN_ROLE } });
    await db.userRole.upsert({
      where: { userId_roleId: { userId: existing.id, roleId: role.id } },
      create: { userId: existing.id, roleId: role.id },
      update: {},
    });
    userId = existing.id;
  } else {
    userId = (await createUser(db, { email: LEDGER_USER })).id;
  }
  s = await signIn(app, LEDGER_USER);
});
afterAll(async () => {
  await db.$disconnect();
});

describe('chart of accounts seed', () => {
  it('has the starter accounts and every posting role mapped', async () => {
    const res = await s.agent.get('/api/v1/ledger/accounts');
    expect(res.status).toBe(200);
    const codes = (res.body.data as { code: string }[]).map((a) => a.code);
    for (const c of [
      '1000',
      '1010',
      '1020',
      '1100',
      '2000',
      '2200',
      '3000',
      '4000',
      '4050',
      '5000',
      '5060',
    ])
      expect(codes).toContain(c);
    expect(await db.accountRoleLink.count()).toBe(30);
    expect(await db.businessVertical.count()).toBe(6);
  });
});

describe('posting', () => {
  it('posts a balanced entry with a gap-free FY number and an audit record', async () => {
    const bank = await newAccount('ASSET');
    const revenue = await newAccount('INCOME');
    const e = await postTest('2026-06-15', [
      line(bank.id, '10000.00', '0'),
      line(revenue.id, '0', '10000'),
    ]);
    expect(e.entryNumber).toMatch(/^JV\/26-27\/\d{6}$/);
    expect((await db.journalEntry.findUniqueOrThrow({ where: { id: e.id } })).status).toBe(
      'POSTED',
    );
    expect(await balanceOf(bank.id)).toBe('10000.00');
    expect(await balanceOf(revenue.id)).toBe('-10000.00');
    expect(
      await db.auditLog.count({ where: { action: 'ledger.journal_posted', entityId: e.id } }),
    ).toBe(1);
  });

  it('rejects unbalanced entries and reports the difference', async () => {
    const a = await newAccount('ASSET');
    const b = await newAccount('INCOME');
    await expect(
      postTest('2026-06-15', [line(a.id, '100.00', '0'), line(b.id, '0', '99.99')]),
    ).rejects.toMatchObject({ code: 'JOURNAL_UNBALANCED', details: { difference: '0.01' } });
  });

  it('rejects group and inactive accounts', async () => {
    const group = await newAccount('ASSET', { group: true });
    const inactive = await newAccount('ASSET', { active: false });
    const ok = await newAccount('INCOME');
    for (const bad of [group, inactive]) {
      await expect(
        postTest('2026-06-15', [line(bad.id, '5.00', '0'), line(ok.id, '0', '5.00')]),
      ).rejects.toMatchObject({ status: 422 });
    }
  });

  it('prevents posting the same source event twice (I7)', async () => {
    const a = await newAccount('ASSET');
    const b = await newAccount('INCOME');
    const sourceId = `test-${randomBytes(6).toString('hex')}`;
    const req = {
      entryDate: '2026-07-01',
      description: 'Invoice',
      sourceType: 'TEST_DOC',
      sourceId,
      postingEvent: 'ISSUED',
      lines: [line(a.id, '50', '0'), line(b.id, '0', '50')],
    };
    await inTransaction(db, (tx) => postEntry(tx, req, actor()));
    await expect(inTransaction(db, (tx) => postEntry(tx, req, actor()))).rejects.toMatchObject({
      code: 'DUPLICATE_POSTING',
    });
    expect(await db.journalEntry.count({ where: { sourceType: 'TEST_DOC', sourceId } })).toBe(1);
    expect(await balanceOf(a.id)).toBe('50.00');
  });

  it('is atomic: a failure after posting rolls back the entry and its number', async () => {
    const a = await newAccount('ASSET');
    const b = await newAccount('INCOME');
    const sourceId = `atomic-${randomBytes(6).toString('hex')}`;
    const req = {
      entryDate: '2026-08-01',
      description: 'Atomic',
      sourceType: 'TEST_DOC',
      sourceId,
      postingEvent: 'ISSUED',
      lines: [line(a.id, '75', '0'), line(b.id, '0', '75')],
    };
    let numberInsideFailedTx = '';
    await expect(
      inTransaction(db, async (tx) => {
        numberInsideFailedTx = (await postEntry(tx, req, { userId, meta: null })).entryNumber;
        throw new Error('simulated failure after posting');
      }),
    ).rejects.toThrow('simulated failure');
    expect(await db.journalEntry.count({ where: { sourceId } })).toBe(0);
    expect(await balanceOf(a.id)).toBe('0.00');
    // The number was released: the next posting reuses it (gap-free).
    const next = await inTransaction(db, (tx) => postEntry(tx, req, { userId, meta: null }));
    expect(next.entryNumber).toBe(numberInsideFailedTx);
  });

  it('allocates unique, consecutive numbers under concurrent posting', async () => {
    const a = await newAccount('ASSET');
    const b = await newAccount('INCOME');
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        inTransaction(db, (tx) =>
          postEntry(
            tx,
            {
              entryDate: '2026-09-10',
              description: `Concurrent ${i}`,
              sourceType: 'TEST_DOC',
              sourceId: `conc-${randomBytes(6).toString('hex')}`,
              postingEvent: 'ISSUED',
              lines: [line(a.id, '1', '0'), line(b.id, '0', '1')],
            },
            { userId, meta: null },
          ),
        ),
      ),
    );
    const nums = results.map((r) => Number(r.entryNumber.split('/')[2])).sort((x, y) => x - y);
    expect(new Set(nums).size).toBe(8);
    expect((nums.at(-1) ?? 0) - (nums[0] ?? 0)).toBe(7);
    expect(await balanceOf(a.id)).toBe('8.00');
  });
});

describe('immutability (I4)', () => {
  it('blocks direct SQL changes to posted entries (database triggers)', async () => {
    const a = await newAccount('ASSET');
    const b = await newAccount('INCOME');
    const e = await postTest('2026-06-21', [line(a.id, '10', '0'), line(b.id, '0', '10')]);
    await expect(
      db.$executeRaw`UPDATE journal_lines SET debit = 999 WHERE journal_entry_id = ${e.id} AND debit > 0`,
    ).rejects.toThrow(/LEDGER_IMMUTABLE/);
    await expect(
      db.$executeRaw`DELETE FROM journal_lines WHERE journal_entry_id = ${e.id}`,
    ).rejects.toThrow(/LEDGER_IMMUTABLE/);
    await expect(
      db.$executeRaw`UPDATE journal_entries SET description = 'tampered' WHERE id = ${e.id}`,
    ).rejects.toThrow(/LEDGER_IMMUTABLE/);
    await expect(db.$executeRaw`DELETE FROM journal_entries WHERE id = ${e.id}`).rejects.toThrow(
      /LEDGER_IMMUTABLE/,
    );
    await expect(
      db.$executeRaw`INSERT INTO journal_lines (id, journal_entry_id, line_no, account_id, debit, credit, created_at) VALUES (UUID(), ${e.id}, 9, ${a.id}, 1, 0, NOW(3))`,
    ).rejects.toThrow(/LEDGER_IMMUTABLE/);
    expect(await balanceOf(a.id)).toBe('10.00');
  });

  it('blocks posting an unbalanced draft even if the service is bypassed', async () => {
    const a = await newAccount('ASSET');
    const b = await newAccount('INCOME');
    const draft = await db.journalEntry.create({
      data: {
        entryDate: new Date('2026-06-22T00:00:00Z'),
        description: 'x',
        sourceType: 'TEST_DOC',
        sourceId: `draft-${randomBytes(6).toString('hex')}`,
        postingEvent: 'DRAFT',
        totalDebit: '10',
        lines: {
          create: [
            { lineNo: 1, accountId: a.id, debit: '10', credit: '0' },
            { lineNo: 2, accountId: b.id, debit: '0', credit: '9' },
          ],
        },
      },
    });
    const period = await db.accountingPeriod.findFirstOrThrow({ where: { status: 'OPEN' } });
    await expect(
      db.$executeRaw`UPDATE journal_entries SET status = 'POSTED', entry_number = 'JV/XX/BYPASS', posted_at = NOW(3), period_id = ${period.id} WHERE id = ${draft.id}`,
    ).rejects.toThrow(/LEDGER_INTEGRITY/);
    await db.journalLine.deleteMany({ where: { journalEntryId: draft.id } });
    await db.journalEntry.delete({ where: { id: draft.id } });
  });

  it('rejects creating an entry directly as POSTED', async () => {
    await expect(
      db.$executeRaw`INSERT INTO journal_entries (id, entry_date, description, source_type, source_id, posting_event, status, created_at, updated_at) VALUES (UUID(), '2026-06-01', 'x', 'X', UUID(), 'X', 'POSTED', NOW(3), NOW(3))`,
    ).rejects.toThrow(/LEDGER_INTEGRITY/);
  });
});

describe('reversal (I5)', () => {
  const reverse = (id: string, reversalDate: string, reason: string) =>
    inTransaction(db, (tx) => reverseEntry(tx, id, { reversalDate, reason }, actor()));

  it('creates an exact mirror, links both entries and nets the accounts to zero', async () => {
    const a = await newAccount('ASSET');
    const b = await newAccount('EXPENSE');
    const c = await newAccount('LIABILITY');
    const e = await postTest('2026-06-25', [
      line(b.id, '700', '0'),
      line(a.id, '300', '0'),
      line(c.id, '0', '1000'),
    ]);
    const rev = await reverse(e.id, '2026-06-30', 'Recorded twice');
    const original = await db.journalEntry.findUniqueOrThrow({ where: { id: e.id } });
    expect(original.status).toBe('REVERSED');
    expect(original.reversedById).toBe(rev.id);
    const mirror = await db.journalEntry.findUniqueOrThrow({
      where: { id: rev.id },
      include: { lines: { orderBy: { lineNo: 'asc' } } },
    });
    expect(mirror.reversalOfId).toBe(e.id);
    expect(mirror.lines.map((l) => [l.accountId, l.debit.toFixed(2), l.credit.toFixed(2)])).toEqual(
      [
        [b.id, '0.00', '700.00'],
        [a.id, '0.00', '300.00'],
        [c.id, '1000.00', '0.00'],
      ],
    );
    for (const acc of [a, b, c]) expect(await balanceOf(acc.id)).toBe('0.00');
  });

  it('cannot reverse twice, reverse a reversal, or date a reversal before the original', async () => {
    const a = await newAccount('ASSET');
    const b = await newAccount('INCOME');
    const e = await postTest('2026-07-05', [line(a.id, '10', '0'), line(b.id, '0', '10')]);
    await expect(reverse(e.id, '2026-07-04', 'oops')).rejects.toMatchObject({ status: 400 });
    const first = await reverse(e.id, '2026-07-06', 'error');
    await expect(reverse(e.id, '2026-07-06', 'again')).rejects.toMatchObject({ status: 409 });
    await expect(reverse(first.id, '2026-07-07', 'undo')).rejects.toMatchObject({ status: 422 });
  });
});

describe('accounting periods (I6)', () => {
  it('rejects postings into a closed period and accepts them after reopening', async () => {
    const a = await newAccount('ASSET');
    const b = await newAccount('INCOME');
    // An isolated future financial year so other tests are unaffected. Posting creates its periods.
    await postTest('2033-04-10', [line(a.id, '1', '0'), line(b.id, '0', '1')]);
    const periods = await db.accountingPeriod.findMany({
      where: { fiscalYear: '2033-34' },
      orderBy: { startDate: 'asc' },
    });
    expect(periods).toHaveLength(12);
    expect(periods[0]?.name).toBe('Apr 2033');
    const may = periods[1];
    if (!may) throw new Error('missing period');
    try {
      await db.accountingPeriod.update({
        where: { id: may.id },
        data: { status: 'CLOSED', closedAt: new Date() },
      });
      await expect(
        postTest('2033-05-15', [line(a.id, '5', '0'), line(b.id, '0', '5')]),
      ).rejects.toMatchObject({ code: 'PERIOD_CLOSED' });
      await db.accountingPeriod.update({
        where: { id: may.id },
        data: { status: 'OPEN', closedAt: null },
      });
      await postTest('2033-05-15', [line(a.id, '5', '0'), line(b.id, '0', '5')]);
      expect(await balanceOf(a.id)).toBe('6.00');
    } finally {
      await db.accountingPeriod.update({
        where: { id: may.id },
        data: { status: 'OPEN', closedAt: null, closedById: null },
      });
    }
  });
});

describe('trial balance', () => {
  it('debits equal credits across the whole ledger (I9)', async () => {
    const rows = await db.$queryRaw<{ d: { toString(): string }; c: { toString(): string } }[]>`
      SELECT COALESCE(SUM(l.debit), 0) AS d, COALESCE(SUM(l.credit), 0) AS c FROM journal_lines l
      JOIN journal_entries e ON e.id = l.journal_entry_id WHERE e.status IN ('POSTED', 'REVERSED')`;
    expect(rows[0]?.d.toString()).toBe(rows[0]?.c.toString());
  });
});

describe('authorization', () => {
  it('denies ledger access without permissions', async () => {
    await createUser(db, { email: 'no-perms@example.com', superAdmin: false });
    const other = await signIn(app, 'no-perms@example.com');
    expect((await other.agent.get('/api/v1/ledger/accounts')).status).toBe(403);
    const temp = { email: 'no-perms@example.com' };
    await db.auditLog.deleteMany({ where: { actor: temp } });
    await db.userSession.deleteMany({ where: { user: temp } });
    await db.user.deleteMany({ where: temp });
  });
});

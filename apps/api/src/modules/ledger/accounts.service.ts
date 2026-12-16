import { ACCOUNT_ROLES, type AccountDto, type AccountRole } from '@businessos/shared';
import type { Db, Tx } from '../../lib/db.js';

const isRole = (r: string): r is AccountRole => (ACCOUNT_ROLES as readonly string[]).includes(r);

export async function listAccounts(db: Db | Tx): Promise<AccountDto[]> {
  const [accounts, used] = await Promise.all([
    db.account.findMany({
      orderBy: { code: 'asc' },
      include: { roles: { select: { role: true } } },
    }),
    db.journalLine.groupBy({ by: ['accountId'] }),
  ]);
  const usedIds = new Set(used.map((u) => u.accountId));
  return accounts.map((a) => ({
    id: a.id,
    code: a.code,
    name: a.name,
    accountType: a.accountType,
    parentId: a.parentId,
    isGroup: a.isGroup,
    isSystem: a.isSystem,
    isActive: a.isActive,
    isCashAccount: a.isCashAccount,
    cashFlowCategory: a.cashFlowCategory,
    description: a.description,
    roles: a.roles.map((r) => r.role).filter(isRole),
    hasPostings: usedIds.has(a.id),
  }));
}

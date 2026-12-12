import {
  ACCOUNT_ROLES,
  type AccountDto,
  type AccountRole,
  type CreateAccountInput,
} from '@businessos/shared';
import type { z } from 'zod';
import type { createAccountSchema, updateAccountSchema } from '@businessos/shared';
import type { Db, Tx } from '../../lib/db.js';
import { Errors } from '../../lib/errors.js';
import type { RequestMeta } from '../../http/route.js';
import { recordAudit, toAuditJson } from '../audit/audit.service.js';

type CreateInput = z.output<typeof createAccountSchema>;
type UpdateInput = z.output<typeof updateAccountSchema>;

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

async function getAccountDto(tx: Tx, id: string): Promise<AccountDto> {
  const dto = (await listAccounts(tx)).find((a) => a.id === id);
  if (!dto) throw Errors.notFound('Account');
  return dto;
}

async function assertValidParent(
  tx: Tx,
  parentId: string | null,
  accountType: string,
  selfId?: string,
): Promise<void> {
  if (!parentId) return;
  if (parentId === selfId)
    throw Errors.validation([
      { path: 'parentId', message: 'An account cannot be its own parent.' },
    ]);
  const parent = await tx.account.findUnique({ where: { id: parentId } });
  if (!parent)
    throw Errors.validation([{ path: 'parentId', message: 'Parent account not found.' }]);
  if (!parent.isGroup)
    throw Errors.validation([{ path: 'parentId', message: 'The parent must be a group account.' }]);
  if (parent.accountType !== accountType) {
    throw Errors.validation([
      { path: 'parentId', message: 'The parent must have the same account type.' },
    ]);
  }
  // Prevent cycles: walk up from the parent.
  let cursor: string | null = parent.parentId;
  for (let depth = 0; cursor && depth < 20; depth++) {
    if (cursor === selfId)
      throw Errors.validation([
        { path: 'parentId', message: 'This would create a loop in the account tree.' },
      ]);
    const next: { parentId: string | null } | null = await tx.account.findUnique({
      where: { id: cursor },
      select: { parentId: true },
    });
    cursor = next?.parentId ?? null;
  }
}

function checkCashFlags(input: {
  isCashAccount: boolean;
  accountType: string;
  isGroup: boolean;
}): void {
  if (input.isCashAccount && (input.accountType !== 'ASSET' || input.isGroup)) {
    throw Errors.validation([
      {
        path: 'isCashAccount',
        message: 'Only postable asset accounts can be cash or bank accounts.',
      },
    ]);
  }
}

export async function createAccount(
  tx: Tx,
  input: CreateInput,
  actorId: string,
  meta: RequestMeta,
): Promise<AccountDto> {
  checkCashFlags(input);
  await assertValidParent(tx, input.parentId, input.accountType);
  const created = await tx.account.create({
    data: {
      code: input.code,
      name: input.name,
      accountType: input.accountType,
      parentId: input.parentId,
      isGroup: input.isGroup,
      isCashAccount: input.isCashAccount,
      cashFlowCategory: input.isCashAccount ? 'CASH' : input.cashFlowCategory,
      description: input.description,
    },
  });
  await recordAudit(
    tx,
    {
      actorUserId: actorId,
      action: 'ledger.account_created',
      entityType: 'account',
      entityId: created.id,
      after: toAuditJson(input),
    },
    meta,
  );
  return getAccountDto(tx, created.id);
}

/**
 * Updates an account. Once an account has postings (or is a system account) its type and
 * group flag are fixed, so historical reports keep their meaning.
 */
export async function updateAccount(
  tx: Tx,
  id: string,
  input: UpdateInput,
  actorId: string,
  meta: RequestMeta,
): Promise<AccountDto> {
  const before = await getAccountDto(tx, id);
  const locked = before.hasPostings || before.isSystem;
  if (locked && input.accountType !== before.accountType) {
    throw Errors.businessRule(
      'The account type cannot change for system accounts or accounts with postings.',
    );
  }
  if (before.hasPostings && input.isGroup !== before.isGroup) {
    throw Errors.businessRule('An account with postings cannot become a group account.');
  }
  if (input.isGroup && !before.isGroup) {
    const roles = before.roles.length;
    if (roles > 0)
      throw Errors.businessRule(
        'An account mapped to a posting role cannot become a group account.',
      );
  }
  if (!input.isActive && before.roles.length > 0) {
    throw Errors.businessRule(
      'Accounts mapped to posting roles cannot be deactivated. Remap the role first.',
    );
  }
  if (
    before.isGroup &&
    !input.isGroup &&
    (await tx.account.count({ where: { parentId: id } })) > 0
  ) {
    throw Errors.businessRule('A group with child accounts cannot become a postable account.');
  }
  checkCashFlags(input);
  await assertValidParent(tx, input.parentId, input.accountType, id);

  await tx.account.update({
    where: { id },
    data: {
      code: input.code,
      name: input.name,
      accountType: input.accountType,
      parentId: input.parentId,
      isGroup: input.isGroup,
      isActive: input.isActive,
      isCashAccount: input.isCashAccount,
      cashFlowCategory: input.isCashAccount ? 'CASH' : input.cashFlowCategory,
      description: input.description,
    },
  });
  const after = await getAccountDto(tx, id);
  await recordAudit(
    tx,
    {
      actorUserId: actorId,
      action: 'ledger.account_updated',
      entityType: 'account',
      entityId: id,
      before: toAuditJson(before),
      after: toAuditJson(after),
    },
    meta,
  );
  return after;
}

export type { CreateAccountInput };

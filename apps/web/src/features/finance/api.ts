import type { AccountDto, AccountingPeriodDto } from '@businessos/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

export const financeKeys = {
  accounts: ['ledger', 'accounts'] as const,
  verticals: ['ledger', 'verticals'] as const,
  journals: (params: object) => ['ledger', 'journals', params] as const,
  journal: (id: string) => ['ledger', 'journal', id] as const,
  periods: (fy: string) => ['ledger', 'periods', fy] as const,
  trialBalance: (from: string, to: string) => ['ledger', 'trial-balance', from, to] as const,
  generalLedger: (accountId: string, from: string, to: string) =>
    ['ledger', 'gl', accountId, from, to] as const,
};

export function useAccounts() {
  return useQuery({
    queryKey: financeKeys.accounts,
    queryFn: () => api.get<AccountDto[]>('/ledger/accounts'),
    staleTime: 60_000,
  });
}

export function usePeriods(fiscalYear: string) {
  return useQuery({
    queryKey: financeKeys.periods(fiscalYear),
    queryFn: () => api.get<AccountingPeriodDto[]>(`/ledger/periods?fiscalYear=${fiscalYear}`),
  });
}

/** Accounts in tree order with their depth (for indented display). */
export function treeOrder(
  accounts: readonly AccountDto[],
): { account: AccountDto; depth: number }[] {
  const children = new Map<string | null, AccountDto[]>();
  for (const a of accounts) {
    const key = a.parentId;
    children.set(key, [...(children.get(key) ?? []), a]);
  }
  for (const list of children.values())
    list.sort((x, y) => x.code.localeCompare(y.code, 'en', { numeric: true }));
  const out: { account: AccountDto; depth: number }[] = [];
  const ids = new Set(accounts.map((a) => a.id));
  const walk = (parent: string | null, depth: number) => {
    for (const a of children.get(parent) ?? []) {
      out.push({ account: a, depth });
      walk(a.id, depth + 1);
    }
  };
  walk(null, 0);
  // Orphans (parent not in list) at root level.
  for (const a of accounts)
    if (a.parentId && !ids.has(a.parentId)) out.push({ account: a, depth: 0 });
  return out;
}

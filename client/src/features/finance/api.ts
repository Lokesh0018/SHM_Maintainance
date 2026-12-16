import type { AccountDto } from '@businessos/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

/** Ledger accounts, for the expense/income account pickers on bills and purchase orders. */
export function useAccounts() {
  return useQuery({
    queryKey: ['ledger', 'accounts'],
    queryFn: () => api.get<AccountDto[]>('/ledger/accounts'),
    staleTime: 60_000,
  });
}

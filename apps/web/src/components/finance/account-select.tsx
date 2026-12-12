import { ACCOUNT_TYPES, type AccountDto, type AccountType } from '@businessos/shared';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

const TYPE_LABEL: Record<AccountType, string> = {
  ASSET: 'Assets',
  LIABILITY: 'Liabilities',
  EQUITY: 'Equity',
  INCOME: 'Income',
  EXPENSE: 'Expenses',
};

/** Native select grouped by account type (fast, accessible, works on mobile). */
export function AccountSelect({
  accounts,
  postableOnly = true,
  placeholder = 'Select account…',
  className,
  ...props
}: ComponentProps<'select'> & {
  accounts: readonly AccountDto[];
  postableOnly?: boolean;
  placeholder?: string;
}) {
  const usable = accounts.filter((a) => (postableOnly ? !a.isGroup && a.isActive : true));
  return (
    <select
      className={cn(
        'h-9 w-full min-w-0 rounded-md border border-input bg-surface-raised px-2 text-sm shadow-xs focus-visible:border-ring aria-invalid:border-danger',
        className,
      )}
      {...props}
    >
      <option value="">{placeholder}</option>
      {ACCOUNT_TYPES.map((type) => {
        const list = usable.filter((a) => a.accountType === type);
        if (list.length === 0) return null;
        return (
          <optgroup key={type} label={TYPE_LABEL[type]}>
            {list.map((a) => (
              <option key={a.id} value={a.id}>
                {a.code} · {a.name}
              </option>
            ))}
          </optgroup>
        );
      })}
    </select>
  );
}

export { TYPE_LABEL as ACCOUNT_TYPE_LABEL };

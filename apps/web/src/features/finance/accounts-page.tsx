import { zodResolver } from '@hookform/resolvers/zod';
import {
  ACCOUNT_TYPES,
  CASH_FLOW_CATEGORIES,
  PERMISSIONS,
  updateAccountSchema,
  type AccountDto,
  type AccountType,
} from '@businessos/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  FolderTree,
  Landmark,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Search,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Link } from 'react-router';
import { toast } from 'sonner';
import type { z } from 'zod';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { ACCOUNT_TYPE_LABEL } from '@/components/finance/account-select';
import { FormField } from '@/components/form-field';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { applyServerErrors } from '@/lib/forms';
import { cn } from '@/lib/utils';
import { financeKeys, treeOrder, useAccounts } from './api';

const selectClass =
  'h-9 w-full rounded-md border border-input bg-surface-raised px-2 text-sm shadow-xs focus-visible:border-ring aria-invalid:border-danger';

export function AccountsPage() {
  const user = useCurrentUser();
  const canManage = hasPermission(user, PERMISSIONS.LEDGER_ACCOUNTS_MANAGE);
  const q = useAccounts();
  const [search, setSearch] = useState('');
  const [type, setType] = useState<AccountType | ''>('');
  const [editing, setEditing] = useState<AccountDto | 'new' | null>(null);

  const rows = useMemo(() => {
    if (!q.data) return [];
    const term = search.trim().toLowerCase();
    return treeOrder(q.data).filter(
      ({ account }) =>
        (!type || account.accountType === type) &&
        (!term || `${account.code} ${account.name}`.toLowerCase().includes(term)),
    );
  }, [q.data, search, type]);

  return (
    <>
      <PageHeader
        title="Chart of Accounts"
        description="Every posting goes to one of these accounts. Posting rules use account roles, so codes and names can change safely."
        actions={
          canManage && (
            <Button onClick={() => setEditing('new')}>
              <Plus aria-hidden /> New account
            </Button>
          )
        }
      />
      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
          <div className="relative min-w-56 flex-1 sm:max-w-xs">
            <Search
              className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground"
              aria-hidden
            />
            <Input
              aria-label="Search accounts"
              placeholder="Search code or name"
              className="h-9 pl-8"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select
            aria-label="Account type"
            className={cn(selectClass, 'w-40')}
            value={type}
            onChange={(e) => setType(e.target.value as AccountType | '')}
          >
            <option value="">All types</option>
            {ACCOUNT_TYPES.map((t) => (
              <option key={t} value={t}>
                {ACCOUNT_TYPE_LABEL[t]}
              </option>
            ))}
          </select>
          {q.data && (
            <span className="num ml-auto text-xs text-muted-foreground">
              {rows.length} accounts
            </span>
          )}
        </div>
        {q.isPending ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 10 }, (_, i) => (
              <Skeleton key={i} className="h-8" />
            ))}
          </div>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState title="No accounts match" description="Clear the search or type filter." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-2.5 font-medium">
                    Account
                  </th>
                  <th scope="col" className="px-4 py-2.5 font-medium">
                    Type
                  </th>
                  <th scope="col" className="hidden px-4 py-2.5 font-medium lg:table-cell">
                    Posting roles
                  </th>
                  <th scope="col" className="px-4 py-2.5 font-medium">
                    Status
                  </th>
                  <th scope="col" className="w-24 px-4 py-2.5">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ account: a, depth }) => (
                  <tr
                    key={a.id}
                    className={cn('border-t', a.isGroup ? 'bg-surface/60' : 'hover:bg-surface/60')}
                  >
                    <td className="px-4 py-2" style={{ paddingLeft: `${16 + depth * 20}px` }}>
                      <div className="flex items-center gap-2">
                        {a.isGroup ? (
                          <FolderTree
                            className="size-4 shrink-0 text-muted-foreground"
                            aria-label="Group"
                          />
                        ) : a.isCashAccount ? (
                          <Landmark
                            className="size-4 shrink-0 text-primary"
                            aria-label="Cash or bank account"
                          />
                        ) : (
                          <span className="size-4 shrink-0" />
                        )}
                        <span className="num w-14 shrink-0 font-mono text-xs text-muted-foreground">
                          {a.code}
                        </span>
                        <span className={cn('truncate', a.isGroup && 'font-semibold')}>
                          {a.name}
                        </span>
                        {a.isSystem && (
                          <Lock
                            className="size-3 shrink-0 text-muted-foreground"
                            aria-label="System account"
                          />
                        )}
                      </div>
                      {a.description && (
                        <p className="ml-[88px] truncate text-xs text-muted-foreground">
                          {a.description}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-2 text-muted-foreground">
                      {ACCOUNT_TYPE_LABEL[a.accountType]}
                    </td>
                    <td className="hidden px-4 py-2 lg:table-cell">
                      <div className="flex flex-wrap gap-1">
                        {a.roles.map((r) => (
                          <Badge key={r} tone="info" className="font-mono text-[10px]">
                            {r}
                          </Badge>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-2">
                      {a.isActive ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>}
                    </td>
                    <td className="px-4 py-1.5 text-right">
                      <div className="flex justify-end gap-1">
                        {!a.isGroup && (
                          <Button asChild variant="ghost" size="sm">
                            <Link to={`/finance/general-ledger?accountId=${a.id}`}>Ledger</Link>
                          </Button>
                        )}
                        {canManage && (
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Edit ${a.name}`}
                            onClick={() => setEditing(a)}
                          >
                            <Pencil />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {editing && q.data && (
        <AccountDialog
          account={editing === 'new' ? null : editing}
          accounts={q.data}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

type FormValues = z.input<typeof updateAccountSchema>;
const FIELDS = [
  'code',
  'name',
  'accountType',
  'parentId',
  'isGroup',
  'isCashAccount',
  'cashFlowCategory',
  'description',
  'isActive',
] as const;

function AccountDialog({
  account,
  accounts,
  onClose,
}: {
  account: AccountDto | null;
  accounts: AccountDto[];
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const locked = account ? account.hasPostings || account.isSystem : false;
  const form = useForm<FormValues, unknown, z.output<typeof updateAccountSchema>>({
    resolver: zodResolver(updateAccountSchema),
    defaultValues: account
      ? {
          code: account.code,
          name: account.name,
          accountType: account.accountType,
          parentId: account.parentId,
          isGroup: account.isGroup,
          isCashAccount: account.isCashAccount,
          cashFlowCategory: account.cashFlowCategory,
          description: account.description ?? '',
          isActive: account.isActive,
        }
      : {
          code: '',
          name: '',
          accountType: 'EXPENSE',
          parentId: null,
          isGroup: false,
          isCashAccount: false,
          cashFlowCategory: 'OPERATING',
          description: '',
          isActive: true,
        },
  });
  const { errors } = form.formState;
  const accountType = useWatch({ control: form.control, name: 'accountType' });
  const isGroup = useWatch({ control: form.control, name: 'isGroup' });
  const parents = accounts.filter(
    (a) => a.isGroup && a.accountType === accountType && a.id !== account?.id,
  );

  const save = useMutation({
    mutationFn: (v: z.output<typeof updateAccountSchema>) => {
      if (account) return api.put<AccountDto>(`/ledger/accounts/${account.id}`, v);
      const { isActive: _ignored, ...create } = v;
      return api.post<AccountDto>('/ledger/accounts', create);
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: financeKeys.accounts });
      toast.success(account ? 'Account updated' : 'Account created');
      onClose();
    },
    onError: (err) => setFormError(applyServerErrors(err, form.setError, FIELDS)),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <form
          noValidate
          onSubmit={(e) =>
            void form.handleSubmit((v) => {
              setFormError(null);
              save.mutate(v);
            })(e)
          }
        >
          <DialogHeader>
            <DialogTitle>
              {account ? `Edit ${account.code} · ${account.name}` : 'New account'}
            </DialogTitle>
            <DialogDescription>
              {locked
                ? 'This account is a system account or has postings, so its type and group setting are fixed.'
                : 'Postable accounts receive journal lines; group accounts only organise them.'}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid gap-4 sm:grid-cols-2">
            {formError && (
              <Alert tone="danger" className="sm:col-span-2">
                <AlertCircle aria-hidden />
                <span>{formError}</span>
              </Alert>
            )}
            <FormField id="acc-code" label="Code" required error={errors.code?.message}>
              <Input className="font-mono" {...form.register('code')} />
            </FormField>
            <FormField id="acc-name" label="Name" required error={errors.name?.message}>
              <Input {...form.register('name')} />
            </FormField>
            <FormField id="acc-type" label="Type" required error={errors.accountType?.message}>
              <select
                className={selectClass}
                disabled={locked}
                {...form.register('accountType', {
                  onChange: () => form.setValue('parentId', null),
                })}
              >
                {ACCOUNT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {ACCOUNT_TYPE_LABEL[t]}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField id="acc-parent" label="Parent group" error={errors.parentId?.message}>
              <select
                className={selectClass}
                {...form.register('parentId', { setValueAs: (v: string) => (v === '' ? null : v) })}
              >
                <option value="">None (top level)</option>
                {parents.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} · {p.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField
              id="acc-cashflow"
              label="Cash-flow category"
              hint="How movements against this account are classified in the cash-flow statement."
              error={errors.cashFlowCategory?.message}
            >
              <select className={selectClass} {...form.register('cashFlowCategory')}>
                {CASH_FLOW_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c.charAt(0) + c.slice(1).toLowerCase()}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField id="acc-description" label="Description" error={errors.description?.message}>
              <Input {...form.register('description')} />
            </FormField>
            <fieldset className="flex flex-col gap-2 sm:col-span-2">
              <legend className="sr-only">Options</legend>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--primary)]"
                  disabled={locked}
                  {...form.register('isGroup')}
                />{' '}
                Group account (organises other accounts; cannot be posted to)
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--primary)]"
                  disabled={accountType !== 'ASSET' || isGroup}
                  {...form.register('isCashAccount')}
                />{' '}
                Cash or bank account (counts in cash reports)
              </label>
              {account && (
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--primary)]"
                    {...form.register('isActive')}
                  />{' '}
                  Active (inactive accounts cannot receive new postings)
                </label>
              )}
            </fieldset>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending && <Loader2 className="animate-spin" aria-hidden />}{' '}
              {account ? 'Save changes' : 'Create account'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

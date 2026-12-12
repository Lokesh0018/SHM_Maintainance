import { zodResolver } from '@hookform/resolvers/zod';
import {
  BANK_ACCOUNT_KINDS,
  PERMISSIONS,
  bankAccountInputSchema,
  businessToday,
  type BankAccountDto,
  type BankAccountInput,
} from '@businessos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Banknote, Landmark, Loader2, Plus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { toast } from 'sonner';
import type { z } from 'zod';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { Money } from '@/components/finance/money';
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
import { sumMoney, toMoneyString } from '@businessos/shared';

export function BankAccountsPage() {
  const user = useCurrentUser();
  const canWrite = hasPermission(user, PERMISSIONS.BANKING_WRITE);
  const q = useQuery({
    queryKey: ['banking', 'accounts'],
    queryFn: () => api.get<BankAccountDto[]>('/bank-accounts'),
  });
  const [creating, setCreating] = useState(false);
  const total = q.data ? toMoneyString(sumMoney(q.data.map((b) => b.balance))) : '0.00';
  return (
    <>
      <PageHeader
        title="Bank & Cash"
        description="Balances come from the ledger. Reconcile each account against its bank statement."
        actions={
          <>
            <Button asChild variant="secondary">
              <Link to="/finance/transfers">Transfers</Link>
            </Button>
            {canWrite && (
              <Button onClick={() => setCreating(true)}>
                <Plus aria-hidden /> New account
              </Button>
            )}
          </>
        }
      />
      {q.isPending ? (
        <div className="grid gap-3 md:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
      ) : q.isError ? (
        <Card>
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        </Card>
      ) : q.data.length === 0 ? (
        <Card>
          <EmptyState
            title="No bank or cash accounts"
            description="Add the accounts money moves through."
          />
        </Card>
      ) : (
        <>
          <p className="mb-3 text-sm text-muted-foreground">
            Total across accounts:{' '}
            <Money value={total} dashZero={false} className="font-semibold text-foreground" />
          </p>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {q.data.map((b) => (
              <Link
                key={b.id}
                to={`/finance/bank-accounts/${b.id}`}
                className="group rounded-lg border bg-surface-raised p-4 shadow-xs transition-colors hover:border-primary/40"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="flex size-9 items-center justify-center rounded-md bg-primary-soft text-primary">
                      {b.kind === 'BANK' ? (
                        <Landmark className="size-4" aria-hidden />
                      ) : (
                        <Banknote className="size-4" aria-hidden />
                      )}
                    </span>
                    <div>
                      <p className="font-medium group-hover:text-primary">{b.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {[
                          b.code,
                          b.bankName,
                          b.accountNumberLast4 && `•••• ${b.accountNumberLast4}`,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                  </div>
                  {!b.isActive && <Badge>Inactive</Badge>}
                </div>
                <p className="num mt-4 text-xl font-semibold">
                  <Money value={b.balance} dashZero={false} />
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {b.unreconciledCount > 0
                    ? `${b.unreconciledCount} unmatched statement line${b.unreconciledCount === 1 ? '' : 's'}`
                    : 'No unmatched statement lines'}
                </p>
              </Link>
            ))}
          </div>
        </>
      )}
      {creating && <CreateBankAccountDialog onClose={() => setCreating(false)} />}
    </>
  );
}

const FIELDS = [
  'name',
  'code',
  'kind',
  'bankName',
  'accountNumberLast4',
  'ifsc',
  'openingBalance',
  'openingDate',
] as const;

function CreateBankAccountDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<BankAccountInput, unknown, z.output<typeof bankAccountInputSchema>>({
    resolver: zodResolver(bankAccountInputSchema),
    defaultValues: {
      name: '',
      code: '',
      kind: 'BANK',
      bankName: '',
      accountNumberLast4: '',
      ifsc: '',
      openingBalance: '0',
      openingDate: businessToday(),
    },
  });
  const { errors } = form.formState;
  const save = useMutation({
    mutationFn: (v: z.output<typeof bankAccountInputSchema>) =>
      api.post<BankAccountDto>('/bank-accounts', v),
    onSuccess: () => {
      void qc.invalidateQueries();
      toast.success('Account created');
      onClose();
    },
    onError: (e) => setFormError(applyServerErrors(e, form.setError, FIELDS)),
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
            <DialogTitle>New bank or cash account</DialogTitle>
            <DialogDescription>
              Creates a cash-type ledger account. Only the last four digits of the account number
              are stored.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid gap-4 sm:grid-cols-2">
            {formError && (
              <Alert tone="danger" className="sm:col-span-2">
                <AlertCircle aria-hidden />
                <span>{formError}</span>
              </Alert>
            )}
            <FormField id="ba-name" label="Name" required error={errors.name?.message}>
              <Input placeholder="HDFC Current" {...form.register('name')} />
            </FormField>
            <FormField
              id="ba-code"
              label="Ledger code"
              required
              hint="e.g. 1011"
              error={errors.code?.message}
            >
              <Input className="font-mono" {...form.register('code')} />
            </FormField>
            <FormField id="ba-kind" label="Type" required error={errors.kind?.message}>
              <select
                className="h-9 w-full rounded-md border border-input bg-surface-raised px-2 text-sm"
                {...form.register('kind')}
              >
                {BANK_ACCOUNT_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {k === 'BANK' ? 'Bank account' : 'Cash'}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField id="ba-bank" label="Bank name" error={errors.bankName?.message}>
              <Input {...form.register('bankName')} />
            </FormField>
            <FormField
              id="ba-last4"
              label="Account number (last 4)"
              error={errors.accountNumberLast4?.message}
            >
              <Input
                inputMode="numeric"
                maxLength={4}
                className="font-mono"
                {...form.register('accountNumberLast4')}
              />
            </FormField>
            <FormField id="ba-ifsc" label="IFSC" error={errors.ifsc?.message}>
              <Input className="font-mono uppercase" maxLength={11} {...form.register('ifsc')} />
            </FormField>
            <FormField
              id="ba-open"
              label="Opening balance (₹)"
              required
              hint="Posted against Opening Balance Equity"
              error={errors.openingBalance?.message}
            >
              <Input
                inputMode="decimal"
                className="num text-right"
                {...form.register('openingBalance')}
              />
            </FormField>
            <FormField
              id="ba-date"
              label="Opening balance date"
              required
              error={errors.openingDate?.message}
            >
              <Input type="date" {...form.register('openingDate')} />
            </FormField>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending && <Loader2 className="animate-spin" aria-hidden />} Create account
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

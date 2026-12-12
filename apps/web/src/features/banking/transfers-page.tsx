import { zodResolver } from '@hookform/resolvers/zod';
import {
  PERMISSIONS,
  businessToday,
  transferInputSchema,
  type BankAccountDto,
  type TransferDto,
  type TransferInput,
} from '@businessos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, ArrowLeftRight, ArrowRight, Loader2, Plus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { toast } from 'sonner';
import type { z } from 'zod';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { ConfirmDialog } from '@/components/confirm-dialog';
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
import { ApiError, api } from '@/lib/api';
import { applyServerErrors } from '@/lib/forms';
import { formatDate } from '@/lib/format';

export function TransfersPage() {
  const user = useCurrentUser();
  const canWrite = hasPermission(user, PERMISSIONS.BANKING_WRITE);
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['banking', 'transfers'],
    queryFn: () => api.list<TransferDto>('/transfers?pageSize=100'),
  });
  const [creating, setCreating] = useState(false);
  const [voiding, setVoiding] = useState<TransferDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const voidMut = useMutation({
    mutationFn: ({ t, reason }: { t: TransferDto; reason: string }) =>
      api.post<undefined>(`/transfers/${t.id}/void`, {
        date: businessToday() < t.transferDate ? t.transferDate : businessToday(),
        reason,
      }),
    onSuccess: () => {
      void qc.invalidateQueries();
      toast.success('Transfer voided');
      setVoiding(null);
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : 'Could not void.'),
  });
  return (
    <>
      <PageHeader
        title="Transfers"
        description="Moving money between your own bank and cash accounts. Transfers never count as income or expense."
        actions={
          canWrite && (
            <Button onClick={() => setCreating(true)}>
              <Plus aria-hidden /> New transfer
            </Button>
          )
        }
      />
      <Card>
        {q.isPending ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-9" />
            ))}
          </div>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.data.data.length === 0 ? (
          <EmptyState
            icon={<ArrowLeftRight className="size-5" aria-hidden />}
            title="No transfers yet"
          />
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-surface text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Number
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Date
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  From → To
                </th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">
                  Amount
                </th>
                <th scope="col" className="px-4 py-2.5">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {q.data.data.map((t) => (
                <tr key={t.id} className="border-t">
                  <td className="px-4 py-2.5">
                    <Link
                      to={`/finance/journals/${t.journalEntryId}`}
                      className="font-mono text-xs text-primary hover:underline"
                    >
                      {t.transferNumber}
                    </Link>
                  </td>
                  <td className="num px-4 py-2.5">{formatDate(t.transferDate)}</td>
                  <td className="px-4 py-2.5">
                    <span className="inline-flex items-center gap-1.5">
                      {t.from.name}{' '}
                      <ArrowRight className="size-3.5 text-muted-foreground" aria-label="to" />{' '}
                      {t.to.name}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Money value={t.amount} />
                  </td>
                  <td className="px-4 py-1.5 text-right">
                    {t.status === 'VOID' ? (
                      <Badge>Void</Badge>
                    ) : (
                      canWrite && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setError(null);
                            setVoiding(t);
                          }}
                        >
                          Void
                        </Button>
                      )
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {creating && <TransferDialog onClose={() => setCreating(false)} />}
      <ConfirmDialog
        open={voiding !== null}
        onOpenChange={(o) => !o && setVoiding(null)}
        title={`Void ${voiding?.transferNumber ?? ''}?`}
        description="A reversal is posted dated today, moving the money back."
        confirmLabel="Void transfer"
        tone="danger"
        requireReason
        pending={voidMut.isPending}
        error={error}
        onConfirm={(reason) => voiding && voidMut.mutate({ t: voiding, reason })}
      />
    </>
  );
}

const FIELDS = [
  'transferDate',
  'fromBankAccountId',
  'toBankAccountId',
  'amount',
  'reference',
  'notes',
] as const;
const selectClass = 'h-9 w-full rounded-md border border-input bg-surface-raised px-2 text-sm';

function TransferDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const banks = useQuery({
    queryKey: ['banking', 'accounts'],
    queryFn: () => api.get<BankAccountDto[]>('/bank-accounts'),
  });
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<TransferInput, unknown, z.output<typeof transferInputSchema>>({
    resolver: zodResolver(transferInputSchema),
    defaultValues: {
      transferDate: businessToday(),
      fromBankAccountId: '',
      toBankAccountId: '',
      amount: '',
      reference: '',
      notes: '',
    },
  });
  const { errors } = form.formState;
  const save = useMutation({
    mutationFn: (v: z.output<typeof transferInputSchema>) => api.post<TransferDto>('/transfers', v),
    onSuccess: (t) => {
      void qc.invalidateQueries();
      toast.success(`Transfer ${t.transferNumber} posted`);
      onClose();
    },
    onError: (e) => setFormError(applyServerErrors(e, form.setError, FIELDS)),
  });
  const active = (banks.data ?? []).filter((b) => b.isActive);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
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
            <DialogTitle>New transfer</DialogTitle>
            <DialogDescription>
              Debits the destination and credits the source. Profit is not affected.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid gap-4 sm:grid-cols-2">
            {formError && (
              <Alert tone="danger" className="sm:col-span-2">
                <AlertCircle aria-hidden />
                <span>{formError}</span>
              </Alert>
            )}
            <FormField id="t-from" label="From" required error={errors.fromBankAccountId?.message}>
              <select className={selectClass} {...form.register('fromBankAccountId')}>
                <option value="">Select…</option>
                {active.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} (₹{b.balance})
                  </option>
                ))}
              </select>
            </FormField>
            <FormField id="t-to" label="To" required error={errors.toBankAccountId?.message}>
              <select className={selectClass} {...form.register('toBankAccountId')}>
                <option value="">Select…</option>
                {active.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField id="t-date" label="Date" required error={errors.transferDate?.message}>
              <Input type="date" {...form.register('transferDate')} />
            </FormField>
            <FormField id="t-amount" label="Amount (₹)" required error={errors.amount?.message}>
              <Input inputMode="decimal" className="num text-right" {...form.register('amount')} />
            </FormField>
            <FormField id="t-ref" label="Reference" error={errors.reference?.message}>
              <Input {...form.register('reference')} />
            </FormField>
            <FormField id="t-notes" label="Notes" error={errors.notes?.message}>
              <Input {...form.register('notes')} />
            </FormField>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending && <Loader2 className="animate-spin" aria-hidden />} Post transfer
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

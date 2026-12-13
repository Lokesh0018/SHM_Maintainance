import { StatementTools } from './statement-import';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  PERMISSIONS,
  businessToday,
  statementLineInputSchema,
  type BankAccountDto,
  type ReconciliationDto,
  type StatementLineInput,
} from '@businessos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Link2, Loader2, Plus, Trash2, Unlink } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';
import type { z } from 'zod';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { KpiTile } from '@/components/finance/kpi-tile';
import { Money } from '@/components/finance/money';
import { PageHeader } from '@/components/page-header';
import { ErrorState } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';

export function BankAccountPage() {
  const { id = '' } = useParams();
  const user = useCurrentUser();
  const canWrite = hasPermission(user, PERMISSIONS.BANKING_WRITE);
  const qc = useQueryClient();
  const [asOf, setAsOf] = useState(businessToday());
  const [selected, setSelected] = useState<string | null>(null);
  const accounts = useQuery({
    queryKey: ['banking', 'accounts'],
    queryFn: () => api.get<BankAccountDto[]>('/bank-accounts'),
  });
  const rec = useQuery({
    queryKey: ['banking', 'rec', id, asOf],
    queryFn: () => api.get<ReconciliationDto>(`/bank-accounts/${id}/reconciliation?asOf=${asOf}`),
  });
  const lines = useQuery({
    queryKey: ['banking', 'statement', id],
    queryFn: () =>
      api.get<ReconciliationDto['unmatchedStatement']>(`/bank-accounts/${id}/statement-lines`),
  });
  const refresh = () => void qc.invalidateQueries({ queryKey: ['banking'] });

  const onErr = (e: unknown) =>
    toast.error(
      e instanceof ApiError
        ? [e.message, ...e.fieldIssues.map((i) => i.message)].join(' ')
        : 'Action failed',
    );
  const match = useMutation({
    mutationFn: (journalLineId: string) =>
      api.post<undefined>(`/statement-lines/${selected ?? ''}/match`, { journalLineId }),
    onSuccess: () => {
      toast.success('Matched');
      setSelected(null);
      refresh();
    },
    onError: onErr,
  });
  const unmatch = useMutation({
    mutationFn: (lineId: string) => api.post<undefined>(`/statement-lines/${lineId}/unmatch`),
    onSuccess: refresh,
    onError: onErr,
  });
  const remove = useMutation({
    mutationFn: (lineId: string) => api.delete<undefined>(`/statement-lines/${lineId}`),
    onSuccess: refresh,
    onError: onErr,
  });

  const account = accounts.data?.find((a) => a.id === id);
  if (rec.isPending || accounts.isPending) return <Skeleton className="h-96" />;
  if (rec.isError) return <ErrorState error={rec.error} onRetry={() => void rec.refetch()} />;
  const r = rec.data;
  const selectedLine = r.unmatchedStatement.find((s) => s.id === selected);

  return (
    <>
      <PageHeader
        title={r.bankAccount.name}
        description="Match statement lines to ledger lines. Unmatched items show what still needs checking."
        actions={
          <>
            <Button asChild variant="ghost">
              <Link to="/finance/bank-accounts">
                <ArrowLeft aria-hidden /> Bank & Cash
              </Link>
            </Button>
            {account && (
              <Button asChild variant="secondary">
                <Link to={`/finance/general-ledger?accountId=${account.accountId}`}>Ledger</Link>
              </Button>
            )}
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor="rec-asof" className="text-xs text-muted-foreground">
            As of
          </Label>
          <Input
            id="rec-asof"
            type="date"
            className="h-8 w-40"
            value={asOf}
            onChange={(e) => e.target.value && setAsOf(e.target.value)}
          />
        </div>
      </div>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <KpiTile
          label="Ledger balance"
          value={r.ledgerBalance}
          hint={`Posted entries to ${formatDate(r.asOf)}`}
        />
        <KpiTile
          label="Statement lines total"
          value={r.statementTotal}
          hint="Sum of entered statement lines"
        />
        <div className="rounded-lg border bg-surface-raised px-4 py-3.5 shadow-xs">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Status
          </p>
          <p className="mt-1.5 text-sm">
            <span className="num font-semibold">{r.matchedCount}</span> matched
          </p>
          <p className="text-sm">
            <span className="num font-semibold">{r.unmatchedStatement.length}</span> statement /{' '}
            <span className="num font-semibold">{r.unmatchedLedger.length}</span> ledger unmatched
          </p>
        </div>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Statement lines</CardTitle>
              <CardDescription>
                {selected
                  ? 'Now pick the matching ledger line on the right.'
                  : 'Select an unmatched line to match it.'}
              </CardDescription>
            </div>
          </CardHeader>
          {canWrite && <AddStatementLine bankAccountId={id} onAdded={refresh} />}
          <ul className="divide-y border-t text-sm">
            {(lines.data ?? []).length === 0 && (
              <li className="px-5 py-6 text-center text-muted-foreground">
                No statement lines yet.
              </li>
            )}
            {(lines.data ?? []).map((s) => (
              <li
                key={s.id}
                className={cn(
                  'flex items-center gap-3 px-5 py-2.5',
                  selected === s.id && 'bg-primary-soft',
                )}
              >
                <span className="num w-24 shrink-0 text-xs text-muted-foreground">
                  {formatDate(s.txnDate)}
                </span>
                <span className="min-w-0 flex-1 truncate">
                  {s.description}
                  {s.matched && (
                    <span className="ml-2 font-mono text-xs text-success">
                      ↔ {s.matched.entryNumber}
                    </span>
                  )}
                </span>
                <Money
                  value={s.amount}
                  className={cn('font-medium', s.amount.startsWith('-') ? '' : 'text-success')}
                />
                {canWrite &&
                  (s.matched ? (
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label="Unmatch"
                      onClick={() => unmatch.mutate(s.id)}
                    >
                      <Unlink />
                    </Button>
                  ) : (
                    <>
                      <Button
                        size="sm"
                        variant={selected === s.id ? 'primary' : 'secondary'}
                        onClick={() => setSelected(selected === s.id ? null : s.id)}
                      >
                        {selected === s.id ? 'Selected' : 'Match'}
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label="Delete line"
                        onClick={() => remove.mutate(s.id)}
                      >
                        <Trash2 />
                      </Button>
                    </>
                  ))}
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Unmatched ledger lines</CardTitle>
              <CardDescription>
                Posted movements on this account not yet matched to the statement.
              </CardDescription>
            </div>
          </CardHeader>
          <ul className="divide-y border-t text-sm">
            {r.unmatchedLedger.length === 0 && (
              <li className="px-5 py-6 text-center text-muted-foreground">
                Everything is matched.
              </li>
            )}
            {r.unmatchedLedger.map((l) => {
              const candidate = selectedLine?.amount === l.amount;
              return (
                <li
                  key={l.journalLineId}
                  className={cn(
                    'flex items-center gap-3 px-5 py-2.5',
                    candidate && 'bg-success-soft',
                  )}
                >
                  <span className="num w-24 shrink-0 text-xs text-muted-foreground">
                    {formatDate(l.entryDate)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{l.description}</span>
                    <Link
                      to={`/finance/journals/${l.entryId}`}
                      className="font-mono text-xs text-primary hover:underline"
                    >
                      {l.entryNumber}
                    </Link>
                  </span>
                  <Money value={l.amount} className="font-medium" />
                  {selected && canWrite && (
                    <Button
                      size="sm"
                      variant={candidate ? 'primary' : 'ghost'}
                      disabled={match.isPending}
                      onClick={() => match.mutate(l.journalLineId)}
                    >
                      <Link2 aria-hidden /> Match
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      </div>
      <div className="mt-4">
        <StatementTools bankAccountId={id} canWrite={canWrite} />
      </div>
    </>
  );
}

function AddStatementLine({
  bankAccountId,
  onAdded,
}: {
  bankAccountId: string;
  onAdded: () => void;
}) {
  const form = useForm<StatementLineInput, unknown, z.output<typeof statementLineInputSchema>>({
    resolver: zodResolver(statementLineInputSchema),
    defaultValues: { txnDate: businessToday(), description: '', amount: '', reference: '' },
  });
  const add = useMutation({
    mutationFn: (v: z.output<typeof statementLineInputSchema>) =>
      api.post<{ id: string }>(`/bank-accounts/${bankAccountId}/statement-lines`, v),
    onSuccess: () => {
      form.reset({
        txnDate: form.getValues('txnDate'),
        description: '',
        amount: '',
        reference: '',
      });
      onAdded();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not add the line'),
  });
  const { errors } = form.formState;
  return (
    <CardContent className="border-t">
      <form
        noValidate
        className="grid gap-2 sm:grid-cols-[140px_1fr_130px_auto]"
        onSubmit={(e) => void form.handleSubmit((v) => add.mutate(v))(e)}
      >
        <Input aria-label="Statement date" type="date" {...form.register('txnDate')} />
        <Input
          aria-label="Statement description"
          placeholder="Description"
          aria-invalid={errors.description ? true : undefined}
          {...form.register('description')}
        />
        <Input
          aria-label="Signed amount"
          placeholder="+ in / − out"
          inputMode="decimal"
          className="num text-right"
          aria-invalid={errors.amount ? true : undefined}
          {...form.register('amount')}
        />
        <Button type="submit" variant="secondary" disabled={add.isPending}>
          {add.isPending ? <Loader2 className="animate-spin" aria-hidden /> : <Plus aria-hidden />}{' '}
          Add
        </Button>
      </form>
      {(errors.amount ?? errors.description) && (
        <p className="mt-1 text-xs text-danger">
          {errors.amount?.message ?? errors.description?.message}
        </p>
      )}
    </CardContent>
  );
}

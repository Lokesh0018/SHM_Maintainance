import { zodResolver } from '@hookform/resolvers/zod';
import {
  PERMISSIONS,
  businessToday,
  journalDraftSchema,
  sumMoney,
  toMoneyString,
  type AccountDto,
  type JournalEntryDto,
} from '@businessos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Plus,
  Save,
  Send,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { AccountSelect } from '@/components/finance/account-select';
import { Money } from '@/components/finance/money';
import { FormField } from '@/components/form-field';
import { PageHeader } from '@/components/page-header';
import { ErrorState } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, api } from '@/lib/api';
import { formatDate, formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { financeKeys, useAccounts } from './api';
import { JournalStatusBadge, sourceLabel } from './journal-status';

/** Editor schema: like the API schema, but a line's unused side may be left blank. */
const amount = z
  .string()
  .trim()
  .regex(/^(\d{1,13}(\.\d{1,2})?)?$/, { error: 'Enter an amount like 1250.50' });
const editorSchema = journalDraftSchema.extend({
  lines: z
    .array(
      z.object({
        accountId: z.string().min(1, { error: 'Choose an account' }),
        debit: amount,
        credit: amount,
        description: z.string().max(255),
      }),
    )
    .min(2, { error: 'A journal needs at least two lines' }),
});
type Values = z.input<typeof editorSchema>;

const emptyLine = { accountId: '', debit: '', credit: '', description: '' };

/** Sum of the parseable amounts in a column. Display only: the server is authoritative. */
function columnTotal(values: (string | undefined)[]): string {
  const ok = values.map((v) => (v ?? '').trim()).filter((v) => /^\d{1,13}(\.\d{1,2})?$/.test(v));
  return toMoneyString(sumMoney(ok.length ? ok : ['0']));
}

export function JournalPage() {
  const { id } = useParams();
  const accounts = useAccounts();
  const entry = useQuery({
    queryKey: financeKeys.journal(id ?? 'new'),
    queryFn: () => api.get<JournalEntryDto>(`/ledger/journals/${id ?? ''}`),
    enabled: Boolean(id),
  });

  if (accounts.isError)
    return <ErrorState error={accounts.error} onRetry={() => void accounts.refetch()} />;
  if (id && entry.isError)
    return <ErrorState error={entry.error} onRetry={() => void entry.refetch()} />;
  if (accounts.isPending || (id && entry.isPending)) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-72" />
      </div>
    );
  }
  if (!id || entry.data?.status === 'DRAFT')
    return <JournalEditor key={id ?? 'new'} entry={entry.data ?? null} accounts={accounts.data} />;
  if (!entry.data) return null;
  return <JournalView entry={entry.data} />;
}

function JournalEditor({
  entry,
  accounts,
}: {
  entry: JournalEntryDto | null;
  accounts: AccountDto[];
}) {
  const user = useCurrentUser();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const canPost = hasPermission(user, PERMISSIONS.JOURNALS_POST);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'post' | 'delete' | null>(null);

  const form = useForm<Values>({
    resolver: zodResolver(editorSchema),
    defaultValues: entry
      ? {
          entryDate: entry.entryDate,
          description: entry.description,
          lines: entry.lines.map((l) => ({
            accountId: l.accountId,
            debit: l.debit === '0.00' ? '' : l.debit,
            credit: l.credit === '0.00' ? '' : l.credit,
            description: l.description ?? '',
          })),
        }
      : { entryDate: businessToday(), description: '', lines: [emptyLine, emptyLine] },
  });
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'lines' });
  const lines = useWatch({ control: form.control, name: 'lines' });
  const totalDebit = columnTotal(lines.map((l) => l.debit));
  const totalCredit = columnTotal(lines.map((l) => l.credit));
  const difference = toMoneyString(sumMoney([totalDebit, `-${totalCredit}`]));
  const balanced = difference === '0.00' && totalDebit !== '0.00';
  const { errors, isDirty } = form.formState;

  const toBody = (v: Values) => ({
    ...v,
    lines: v.lines.map((l) => ({
      ...l,
      debit: l.debit.trim() === '' ? '0' : l.debit,
      credit: l.credit.trim() === '' ? '0' : l.credit,
    })),
  });

  const onError = (err: unknown) => {
    if (err instanceof ApiError) {
      const lineIssues = err.fieldIssues;
      for (const issue of lineIssues) {
        const m = /^lines\.(\d+)/.exec(issue.path);
        if (m)
          form.setError(`lines.${Number(m[1])}.accountId`, {
            type: 'server',
            message: issue.message,
          });
      }
      setFormError(err.message);
    } else setFormError('Something went wrong.');
  };

  const save = useMutation({
    mutationFn: (v: Values) =>
      entry
        ? api.put<JournalEntryDto>(`/ledger/journals/${entry.id}`, toBody(v))
        : api.post<JournalEntryDto>('/ledger/journals', toBody(v)),
    onSuccess: (saved) => {
      qc.setQueryData(financeKeys.journal(saved.id), saved);
      void qc.invalidateQueries({ queryKey: ['ledger', 'journals'] });
      form.reset(form.getValues());
      toast.success('Draft saved');
      if (!entry) void navigate(`/finance/journals/${saved.id}`, { replace: true });
    },
    onError,
  });

  const post = useMutation({
    mutationFn: async () => {
      // Save pending edits first so exactly what is on screen gets posted.
      let id = entry?.id;
      if (!id || isDirty) {
        const values = form.getValues();
        const saved = id
          ? await api.put<JournalEntryDto>(`/ledger/journals/${id}`, toBody(values))
          : await api.post<JournalEntryDto>('/ledger/journals', toBody(values));
        id = saved.id;
      }
      return api.post<JournalEntryDto>(`/ledger/journals/${id}/post`);
    },
    onSuccess: (posted) => {
      qc.setQueryData(financeKeys.journal(posted.id), posted);
      void qc.invalidateQueries({ queryKey: ['ledger'] });
      toast.success(`Posted as ${posted.entryNumber ?? ''}`);
      setConfirm(null);
      void navigate(`/finance/journals/${posted.id}`, { replace: true });
    },
    onError: (err) => {
      setConfirm(null);
      onError(err);
    },
  });

  const del = useMutation({
    mutationFn: () => api.delete<undefined>(`/ledger/journals/${entry?.id ?? ''}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['ledger', 'journals'] });
      toast.success('Draft deleted');
      void navigate('/finance/journals', { replace: true });
    },
    onError,
  });

  return (
    <>
      <PageHeader
        title={entry ? 'Edit draft journal' : 'New journal entry'}
        description="Drafts can be edited freely. Posting writes the entry to the ledger permanently."
        actions={
          <Button asChild variant="ghost">
            <Link to="/finance/journals">
              <ArrowLeft aria-hidden /> All journals
            </Link>
          </Button>
        }
      />
      <form
        noValidate
        onSubmit={(e) =>
          void form.handleSubmit((v) => {
            setFormError(null);
            save.mutate(v);
          })(e)
        }
      >
        <Card>
          <CardContent className="grid gap-4 border-b py-5 md:grid-cols-[200px_1fr]">
            <FormField id="entryDate" label="Entry date" required error={errors.entryDate?.message}>
              <Input type="date" {...form.register('entryDate')} />
            </FormField>
            <FormField
              id="description"
              label="Description"
              required
              hint="Explain why this entry is needed; it appears in the ledger and audit log."
              error={errors.description?.message}
            >
              <Input {...form.register('description')} />
            </FormField>
          </CardContent>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-surface text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th scope="col" className="w-10 px-4 py-2.5 font-medium">
                    #
                  </th>
                  <th scope="col" className="px-2 py-2.5 font-medium">
                    Account
                  </th>
                  <th scope="col" className="px-2 py-2.5 font-medium">
                    Line note
                  </th>
                  <th scope="col" className="w-36 px-2 py-2.5 text-right font-medium">
                    Debit (₹)
                  </th>
                  <th scope="col" className="w-36 px-2 py-2.5 text-right font-medium">
                    Credit (₹)
                  </th>
                  <th scope="col" className="w-12 px-2 py-2.5">
                    <span className="sr-only">Remove</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {fields.map((f, i) => {
                  const err = errors.lines?.[i];
                  return (
                    <tr key={f.id} className="border-t align-top">
                      <td className="num px-4 py-2.5 text-muted-foreground">{i + 1}</td>
                      <td className="px-2 py-1.5">
                        <AccountSelect
                          accounts={accounts}
                          aria-label={`Line ${i + 1} account`}
                          aria-invalid={err?.accountId ? true : undefined}
                          {...form.register(`lines.${i}.accountId`)}
                        />
                        {err?.accountId && (
                          <p className="mt-1 text-xs font-medium text-danger">
                            {err.accountId.message}
                          </p>
                        )}
                      </td>
                      <td className="px-2 py-1.5">
                        <Input
                          aria-label={`Line ${i + 1} note`}
                          {...form.register(`lines.${i}.description`)}
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <Input
                          inputMode="decimal"
                          aria-label={`Line ${i + 1} debit`}
                          aria-invalid={err?.debit ? true : undefined}
                          className="num text-right"
                          placeholder="0.00"
                          {...form.register(`lines.${i}.debit`, {
                            onChange: (e: { target: { value: string } }) => {
                              if (e.target.value) form.setValue(`lines.${i}.credit`, '');
                            },
                          })}
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <Input
                          inputMode="decimal"
                          aria-label={`Line ${i + 1} credit`}
                          aria-invalid={err?.credit ? true : undefined}
                          className="num text-right"
                          placeholder="0.00"
                          {...form.register(`lines.${i}.credit`, {
                            onChange: (e: { target: { value: string } }) => {
                              if (e.target.value) form.setValue(`lines.${i}.debit`, '');
                            },
                          })}
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Remove line ${i + 1}`}
                          disabled={fields.length <= 2}
                          onClick={() => remove(i)}
                        >
                          <Trash2 />
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t bg-surface/60 font-medium">
                  <td colSpan={2} className="px-4 py-2.5">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => append(emptyLine)}
                      disabled={fields.length >= 200}
                    >
                      <Plus aria-hidden /> Add line
                    </Button>
                  </td>
                  <td className="px-2 py-2.5 text-right text-muted-foreground">Totals</td>
                  <td className="px-2 py-2.5 text-right">
                    <Money value={totalDebit} dashZero={false} />
                  </td>
                  <td className="px-2 py-2.5 text-right">
                    <Money value={totalCredit} dashZero={false} />
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
          <div className="flex flex-col gap-3 px-5 py-3 sm:flex-row sm:items-center">
            <p
              role="status"
              aria-live="polite"
              className={cn(
                'flex items-center gap-2 text-sm font-medium',
                balanced ? 'text-success' : 'text-warning',
              )}
            >
              {balanced ? (
                <CheckCircle2 className="size-4" aria-hidden />
              ) : (
                <AlertCircle className="size-4" aria-hidden />
              )}
              {balanced ? (
                'Balanced'
              ) : totalDebit === '0.00' && totalCredit === '0.00' ? (
                'Enter amounts'
              ) : (
                <>
                  Out of balance by <Money value={difference.replace('-', '')} dashZero={false} />
                </>
              )}
            </p>
            {errors.lines?.root?.message && (
              <p className="text-sm text-danger">{errors.lines.root.message}</p>
            )}
          </div>
          {formError && (
            <div className="px-5 pb-3">
              <Alert tone="danger">
                <AlertCircle aria-hidden />
                <span>{formError}</span>
              </Alert>
            </div>
          )}
          <CardFooter className="justify-between">
            <div>
              {entry && (
                <Button
                  variant="ghost"
                  className="text-danger"
                  onClick={() => setConfirm('delete')}
                >
                  <Trash2 aria-hidden /> Delete draft
                </Button>
              )}
            </div>
            <div className="flex gap-2">
              <Button
                type="submit"
                variant="secondary"
                disabled={save.isPending || (Boolean(entry) && !isDirty)}
              >
                {save.isPending ? (
                  <Loader2 className="animate-spin" aria-hidden />
                ) : (
                  <Save aria-hidden />
                )}{' '}
                Save draft
              </Button>
              {canPost && (
                <Button
                  disabled={!balanced || post.isPending}
                  onClick={() => void form.trigger().then((ok) => ok && setConfirm('post'))}
                >
                  <Send aria-hidden /> Post to ledger
                </Button>
              )}
            </div>
          </CardFooter>
        </Card>
      </form>

      <ConfirmDialog
        open={confirm === 'post'}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Post this journal entry?"
        description="Posted entries are permanent. If something is wrong later, you will need to reverse the entry."
        confirmLabel="Post entry"
        pending={post.isPending}
        onConfirm={() => post.mutate()}
      >
        <p className="text-sm">
          Total <Money value={totalDebit} dashZero={false} className="font-semibold" /> dated{' '}
          {formatDate(form.getValues('entryDate'))}.
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === 'delete'}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Delete this draft?"
        description="The draft has not been posted, so deleting it does not affect the ledger."
        confirmLabel="Delete draft"
        tone="danger"
        pending={del.isPending}
        onConfirm={() => del.mutate()}
      />
    </>
  );
}

function JournalView({ entry }: { entry: JournalEntryDto }) {
  const user = useCurrentUser();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [reverseOpen, setReverseOpen] = useState(false);
  const [reversalDate, setReversalDate] = useState(() =>
    businessToday() < entry.entryDate ? entry.entryDate : businessToday(),
  );
  const [error, setError] = useState<string | null>(null);
  const canReverse =
    hasPermission(user, PERMISSIONS.JOURNALS_REVERSE) &&
    entry.status === 'POSTED' &&
    !entry.reversalOf;

  const reverse = useMutation({
    mutationFn: (reason: string) =>
      api.post<JournalEntryDto>(`/ledger/journals/${entry.id}/reverse`, { reversalDate, reason }),
    onSuccess: (rev) => {
      void qc.invalidateQueries({ queryKey: ['ledger'] });
      toast.success(`Reversed by ${rev.entryNumber ?? ''}`);
      setReverseOpen(false);
      void navigate(`/finance/journals/${rev.id}`);
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Reversal failed.'),
  });

  return (
    <>
      <PageHeader
        title={entry.entryNumber ?? 'Journal entry'}
        description={entry.description}
        actions={
          <>
            <Button asChild variant="ghost">
              <Link to="/finance/journals">
                <ArrowLeft aria-hidden /> All journals
              </Link>
            </Button>
            {canReverse && (
              <Button
                variant="secondary"
                onClick={() => {
                  setError(null);
                  setReverseOpen(true);
                }}
              >
                <Undo2 aria-hidden /> Reverse
              </Button>
            )}
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-2.5 font-medium">
                    Account
                  </th>
                  <th scope="col" className="hidden px-4 py-2.5 font-medium md:table-cell">
                    Note
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-right font-medium">
                    Debit
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-right font-medium">
                    Credit
                  </th>
                </tr>
              </thead>
              <tbody>
                {entry.lines.map((l) => (
                  <tr key={l.id} className="border-t">
                    <td className="px-4 py-2.5">
                      <Link
                        to={`/finance/general-ledger?accountId=${l.accountId}`}
                        className="hover:underline"
                      >
                        <span className="num mr-2 font-mono text-xs text-muted-foreground">
                          {l.accountCode}
                        </span>
                        {l.accountName}
                      </Link>
                    </td>
                    <td className="hidden px-4 py-2.5 text-muted-foreground md:table-cell">
                      {l.description ?? ''}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Money value={l.debit} />
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Money value={l.credit} />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t bg-surface/60 font-semibold">
                  <td className="px-4 py-2.5" colSpan={1}>
                    Total
                  </td>
                  <td className="hidden md:table-cell" />
                  <td className="px-4 py-2.5 text-right">
                    <Money value={entry.totalDebit} dashZero={false} />
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Money value={entry.totalDebit} dashZero={false} />
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Details</CardTitle>
            <JournalStatusBadge status={entry.status} />
          </CardHeader>
          <CardContent>
            <dl className="grid gap-3 text-sm">
              <Detail label="Entry date" value={formatDate(entry.entryDate)} />
              <Detail label="Source" value={sourceLabel(entry.sourceType)} />
              {entry.postedAt && (
                <Detail
                  label="Posted"
                  value={`${formatDateTime(entry.postedAt)}${entry.postedBy ? ` by ${entry.postedBy.name}` : ''}`}
                />
              )}
              {entry.createdBy && <Detail label="Created by" value={entry.createdBy.name} />}
              {entry.reversalOf && (
                <Detail
                  label="Reverses"
                  value={
                    <Link
                      className="font-mono text-primary hover:underline"
                      to={`/finance/journals/${entry.reversalOf.id}`}
                    >
                      {entry.reversalOf.entryNumber}
                    </Link>
                  }
                />
              )}
              {entry.reversedBy && (
                <Detail
                  label="Reversed by"
                  value={
                    <Link
                      className="font-mono text-primary hover:underline"
                      to={`/finance/journals/${entry.reversedBy.id}`}
                    >
                      {entry.reversedBy.entryNumber}
                    </Link>
                  }
                />
              )}
            </dl>
          </CardContent>
        </Card>
      </div>

      <ConfirmDialog
        open={reverseOpen}
        onOpenChange={setReverseOpen}
        title={`Reverse ${entry.entryNumber ?? 'entry'}?`}
        description="A new entry with debits and credits swapped will be posted. The original stays in the ledger, marked as reversed."
        confirmLabel="Post reversal"
        requireReason
        pending={reverse.isPending}
        error={error}
        onConfirm={(reason) => reverse.mutate(reason)}
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="reversal-date">Reversal date</Label>
          <Input
            id="reversal-date"
            type="date"
            min={entry.entryDate}
            value={reversalDate}
            onChange={(e) => setReversalDate(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            Must be in an open period, on or after {formatDate(entry.entryDate)}.
          </p>
        </div>
      </ConfirmDialog>
    </>
  );
}

function Detail({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_1fr] gap-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

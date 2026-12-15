import { Decimal, businessToday, toMoneyString, type PaymentDto } from '@businessos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Ban, BookOpenText, Link2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Money } from '@/components/finance/money';
import { PageHeader } from '@/components/page-header';
import { ErrorState } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { toDocView } from '@/features/documents/config';
import { PaymentStatusBadge } from '@/features/documents/status';

export function PaymentPage() {
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['payments', id],
    queryFn: () => api.get<PaymentDto>(`/payments/${id}`),
  });
  const [voidOpen, setVoidOpen] = useState(false);
  const [applyOpen, setApplyOpen] = useState(false);
  const [date, setDate] = useState(businessToday());
  const [error, setError] = useState<string | null>(null);

  const voidMut = useMutation({
    mutationFn: (reason: string) => api.post<PaymentDto>(`/payments/${id}/void`, { date, reason }),
    onSuccess: (p) => {
      qc.setQueryData(['payments', id], p);
      void qc.invalidateQueries();
      toast.success('Payment voided');
      setVoidOpen(false);
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : 'Could not void.'),
  });

  if (q.isPending) return <Skeleton className="h-96" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const p = q.data;
  const isReceipt = p.direction === 'RECEIPT';
  // Bills open their page; invoice pages were removed (2026-12-15), so invoices show as text.
  const docRoute = isReceipt ? null : '/finance/bills';

  return (
    <>
      <PageHeader
        title={`${isReceipt ? 'Receipt' : 'Payment'} ${p.paymentNumber}`}
        description={`${isReceipt ? 'From' : 'To'} ${p.party.name} · ${formatDate(p.paymentDate)}`}
        actions={
          <>
            <Button asChild variant="ghost">
              <Link to="/finance/payments">
                <ArrowLeft aria-hidden /> Payments
              </Link>
            </Button>
            <Button asChild variant="ghost">
              <Link to={`/finance/journals/${p.journalEntryId}`}>
                <BookOpenText aria-hidden /> Ledger entry
              </Link>
            </Button>
            {p.status === 'POSTED' && (
              <>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setError(null);
                    setDate(businessToday() < p.paymentDate ? p.paymentDate : businessToday());
                    setVoidOpen(true);
                  }}
                >
                  <Ban aria-hidden /> Void
                </Button>
                {p.unallocated !== '0.00' && (
                  <Button onClick={() => setApplyOpen(true)}>
                    <Link2 aria-hidden /> Apply advance
                  </Button>
                )}
              </>
            )}
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <Card>
          <CardHeader>
            <CardTitle>Allocations</CardTitle>
          </CardHeader>
          {p.allocations.length === 0 ? (
            <CardContent>
              <p className="text-sm text-muted-foreground">
                Not allocated. The full amount is held as an advance.
              </p>
            </CardContent>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-surface text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-2 font-medium">
                    Document
                  </th>
                  <th scope="col" className="px-4 py-2 font-medium">
                    Date
                  </th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">
                    Amount
                  </th>
                </tr>
              </thead>
              <tbody>
                {p.allocations.map((a) => (
                  <tr
                    key={a.id}
                    className={cn('border-t', a.voided && 'text-muted-foreground line-through')}
                  >
                    <td className="px-4 py-2">
                      {docRoute ? (
                        <Link
                          className="font-mono text-xs text-primary hover:underline"
                          to={`${docRoute}/${a.documentId}`}
                        >
                          {a.documentNumber}
                        </Link>
                      ) : (
                        <span className="font-mono text-xs">{a.documentNumber}</span>
                      )}
                    </td>
                    <td className="num px-4 py-2">{formatDate(a.allocationDate)}</td>
                    <td className="px-4 py-2 text-right">
                      <Money value={a.amount} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Summary</CardTitle>
            <PaymentStatusBadge status={p.status} />
          </CardHeader>
          <CardContent>
            <dl className="grid gap-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Amount</dt>
                <dd>
                  <Money value={p.amount} dashZero={false} />
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Allocated</dt>
                <dd>
                  <Money value={p.allocated} dashZero={false} />
                </dd>
              </div>
              <div className="flex justify-between font-semibold">
                <dt>Unallocated (advance)</dt>
                <dd>
                  <Money value={p.unallocated} dashZero={false} />
                </dd>
              </div>
              <div className="mt-2 flex justify-between border-t pt-2">
                <dt className="text-muted-foreground">
                  {isReceipt ? 'Deposited to' : 'Paid from'}
                </dt>
                <dd>{p.bankAccount.name}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Method</dt>
                <dd>{p.method.replace('_', ' ').toLowerCase()}</dd>
              </div>
              {p.reference && (
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Reference</dt>
                  <dd className="font-mono text-xs">{p.reference}</dd>
                </div>
              )}
              {p.notes && (
                <div>
                  <dt className="text-muted-foreground">Notes</dt>
                  <dd className="whitespace-pre-line">{p.notes}</dd>
                </div>
              )}
            </dl>
          </CardContent>
        </Card>
      </div>
      <ConfirmDialog
        open={voidOpen}
        onOpenChange={setVoidOpen}
        title={`Void ${p.paymentNumber}?`}
        description="All postings for this payment are reversed and its allocations released, so the documents become unpaid again."
        confirmLabel="Void payment"
        tone="danger"
        requireReason
        pending={voidMut.isPending}
        error={error}
        onConfirm={(reason) => voidMut.mutate(reason)}
      >
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="void-date">Void date</Label>
          <Input
            id="void-date"
            type="date"
            min={p.paymentDate}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
      </ConfirmDialog>
      {applyOpen && <ApplyAdvanceDialog payment={p} onClose={() => setApplyOpen(false)} />}
    </>
  );
}

function ApplyAdvanceDialog({ payment, onClose }: { payment: PaymentDto; onClose: () => void }) {
  const qc = useQueryClient();
  const isReceipt = payment.direction === 'RECEIPT';
  const docApi = isReceipt ? '/invoices' : '/bills';
  const docs = useQuery({
    queryKey: [docApi, 'open', payment.party.id],
    queryFn: () =>
      api.get<Record<string, unknown>[]>(
        `${docApi}?partyId=${payment.party.id}&open=true&pageSize=100`,
      ),
  });
  const [alloc, setAlloc] = useState<Record<string, string>>({});
  const [date, setDate] = useState(() =>
    businessToday() < payment.paymentDate ? payment.paymentDate : businessToday(),
  );
  const [error, setError] = useState<string | null>(null);
  const rows = (docs.data ?? []).map(toDocView);
  const valid = (v: string) => /^\d{1,13}(\.\d{1,2})?$/.test(v.trim());
  const sum = Object.values(alloc)
    .filter(valid)
    .reduce((acc, v) => acc.plus(v.trim()), new Decimal(0));
  const over = sum.gt(payment.unallocated);

  const apply = useMutation({
    mutationFn: () =>
      api.post<PaymentDto>(`/payments/${payment.id}/allocations`, {
        allocationDate: date,
        allocations: Object.entries(alloc)
          .filter(([, v]) => valid(v) && Number(v) > 0)
          .map(([documentId, v]) => ({ documentId, amount: toMoneyString(new Decimal(v.trim())) })),
      }),
    onSuccess: () => {
      void qc.invalidateQueries();
      toast.success('Advance applied');
      onClose();
    },
    onError: (e) =>
      setError(
        e instanceof ApiError
          ? [e.message, ...e.fieldIssues.map((i) => i.message)].join(' ')
          : 'Could not apply.',
      ),
  });

  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Apply advance"
      description={
        <>
          Allocate up to <Money value={payment.unallocated} dashZero={false} /> to open{' '}
          {isReceipt ? 'invoices' : 'bills'}.
        </>
      }
      confirmLabel="Apply"
      pending={apply.isPending}
      error={error ?? (over ? 'The total is more than the available advance.' : null)}
      onConfirm={() => !over && sum.gt(0) && apply.mutate()}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="apply-date">Date</Label>
        <Input
          id="apply-date"
          type="date"
          min={payment.paymentDate}
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No open documents for {payment.party.name}.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {rows.map((d) => (
            <li key={d.id} className="flex items-center gap-3 text-sm">
              <span className="w-32 font-mono text-xs">{d.number}</span>
              <span className="flex-1 text-muted-foreground">
                Outstanding <Money value={d.outstanding} />
              </span>
              <Input
                aria-label={`Apply to ${d.number ?? ''}`}
                inputMode="decimal"
                className="num w-32 text-right"
                placeholder="0.00"
                value={alloc[d.id] ?? ''}
                onChange={(e) => setAlloc((a) => ({ ...a, [d.id]: e.target.value }))}
              />
            </li>
          ))}
        </ul>
      )}
    </ConfirmDialog>
  );
}

import {
  AMC_INTERVAL_LABELS,
  PERMISSIONS,
  type ContractDto,
  type SubscriptionDto,
} from '@businessos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Ban,
  Copy,
  ExternalLink,
  FileText,
  Info,
  Loader2,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  Repeat,
  Zap,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { KpiTile } from '@/components/finance/kpi-tile';
import { Money } from '@/components/finance/money';
import { PageHeader } from '@/components/page-header';
import { ErrorState } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, api } from '@/lib/api';
import { formatDate, formatDateTime } from '@/lib/format';
import { ContractStatusBadge, SubscriptionBadge, subscriptionHint } from './common';
import { ContractDialog } from './forms';

const errorText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm">{children}</dd>
    </div>
  );
}

function Autopay({ contract }: { contract: ContractDto }) {
  const user = useCurrentUser();
  const canManage = hasPermission(user, PERMISSIONS.SUBSCRIPTIONS_MANAGE);
  const qc = useQueryClient();
  const [cancelling, setCancelling] = useState(false);
  const [atCycleEnd, setAtCycleEnd] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ['amc'] });
  const create = useMutation({
    mutationFn: () => api.post(`/maintenance/contracts/${contract.id}/subscription`),
    onSuccess: () => {
      void refresh();
      toast.success('Subscription created. Send the authorisation link to the customer.');
    },
    onError: (e) => toast.error(errorText(e, 'Could not create the subscription')),
  });
  const sub: SubscriptionDto | null = contract.subscription;
  const sync = useMutation({
    mutationFn: () => api.post(`/subscriptions/${sub?.id ?? ''}/sync`),
    onSuccess: () => {
      void refresh();
      toast.success('Refreshed from Razorpay');
    },
    onError: (e) => toast.error(errorText(e, 'Could not refresh')),
  });
  const cancel = useMutation({
    mutationFn: (reason: string) =>
      api.post(`/subscriptions/${sub?.id ?? ''}/cancel`, { atCycleEnd, reason }),
    onSuccess: () => {
      void refresh();
      setCancelling(false);
      toast.success('Cancellation sent to Razorpay');
    },
  });

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2">
          <Repeat className="size-4 text-muted-foreground" aria-hidden /> Razorpay autopay
        </CardTitle>
        {sub && <SubscriptionBadge status={sub.status} />}
      </CardHeader>
      <CardContent className="space-y-4">
        <Alert tone="info">
          <Info aria-hidden />
          <span>
            Autopay status is the mandate, not money. Collected amounts come only from captured
            payments, recorded as receipts below.
          </span>
        </Alert>
        {!sub ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              {contract.pastSubscriptions.length > 0
                ? 'The previous subscription has ended.'
                : 'No subscription yet.'}{' '}
              Creating one returns a Razorpay link where the customer authorises recurring payments
              of <Money value={contract.cycleTotal} /> per cycle.
            </p>
            {canManage && contract.status === 'ACTIVE' && (
              <Button onClick={() => create.mutate()} disabled={create.isPending}>
                {create.isPending ? (
                  <Loader2 className="animate-spin" aria-hidden />
                ) : (
                  <Zap aria-hidden />
                )}
                Set up autopay
              </Button>
            )}
          </div>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">{subscriptionHint(sub.status)}</p>
            {sub.status === 'CREATED' && sub.authLink && (
              <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/30 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate font-mono text-xs">{sub.authLink}</span>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    void navigator.clipboard
                      .writeText(sub.authLink ?? '')
                      .then(() => toast.success('Link copied'))
                  }
                >
                  <Copy aria-hidden /> Copy link
                </Button>
                <Button size="sm" variant="ghost" asChild>
                  <a href={sub.authLink} target="_blank" rel="noreferrer noopener">
                    <ExternalLink aria-hidden /> Open
                  </a>
                </Button>
              </div>
            )}
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Detail label="Cycles charged">
                <span className="num">
                  {sub.paidCount} of {sub.totalCount}
                </span>
              </Detail>
              <Detail label="Per cycle">
                <Money value={sub.cycleAmount} />
              </Detail>
              <Detail label="Next charge">
                {sub.chargeAt ? formatDateTime(sub.chargeAt) : '–'}
              </Detail>
              <Detail label="Failed charges">
                <span
                  className={sub.failedPaymentCount > 0 ? 'num font-medium text-danger' : 'num'}
                >
                  {sub.failedPaymentCount}
                </span>
              </Detail>
            </dl>
            {sub.lastFailureReason && (
              <p className="text-sm text-danger">Last failure: {sub.lastFailureReason}</p>
            )}
            <p className="text-xs text-muted-foreground">
              {sub.providerSubscriptionId} · {sub.mode === 'test' ? 'Test mode' : 'Live'} · state as
              of {formatDateTime(sub.statusAt)}
            </p>
            {canManage && (
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => sync.mutate()}
                  disabled={sync.isPending}
                >
                  <RefreshCw className={sync.isPending ? 'animate-spin' : ''} aria-hidden /> Refresh
                  from Razorpay
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setCancelling(true)}>
                  <Ban aria-hidden /> Cancel autopay
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>
      <ConfirmDialog
        open={cancelling}
        onOpenChange={setCancelling}
        title="Cancel Razorpay autopay?"
        description="Razorpay stops charging the customer. Invoices and receipts already recorded are kept."
        confirmLabel="Cancel autopay"
        tone="danger"
        requireReason
        pending={cancel.isPending}
        error={cancel.error ? errorText(cancel.error, 'Could not cancel') : null}
        onConfirm={(reason) => cancel.mutate(reason)}
      >
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-[var(--primary)]"
            checked={atCycleEnd}
            onChange={(e) => setAtCycleEnd(e.target.checked)}
          />
          At the end of the current cycle (not available before the first charge)
        </label>
      </ConfirmDialog>
    </Card>
  );
}

export function ContractPage() {
  const { id = '' } = useParams();
  const user = useCurrentUser();
  const canWrite = hasPermission(user, PERMISSIONS.AMC_WRITE);
  const canBill = hasPermission(user, PERMISSIONS.AMC_BILL);
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [statusChange, setStatusChange] = useState<'PAUSED' | 'ACTIVE' | 'CANCELLED' | null>(null);
  const q = useQuery({
    queryKey: ['amc', 'contract', id],
    queryFn: () => api.get<ContractDto>(`/maintenance/contracts/${id}`),
  });
  const bill = useMutation({
    mutationFn: () => api.post<{ invoiceId: string }>(`/maintenance/contracts/${id}/bill`),
    onSuccess: () => {
      void qc.invalidateQueries();
      toast.success('Invoice issued for the next cycle');
    },
    onError: (e) => toast.error(errorText(e, 'Could not bill the cycle')),
  });
  const changeStatus = useMutation({
    mutationFn: (reason: string) =>
      api.post(`/maintenance/contracts/${id}/status`, { status: statusChange, reason }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['amc'] });
      setStatusChange(null);
      toast.success('Contract updated');
    },
  });

  if (q.isPending)
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-24" />
        <Skeleton className="h-64" />
      </div>
    );
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const c = q.data;
  const ended = c.status === 'CANCELLED' || c.status === 'EXPIRED';
  const locked = c.subscription
    ? { billing: true, reason: 'Billing terms are fixed while Razorpay autopay is set up.' }
    : undefined;

  return (
    <>
      <PageHeader
        title={c.contractNumber}
        description={`${c.description} · ${c.client.name}`}
        actions={
          <>
            {canBill && c.canBillNextCycle && (
              <Button onClick={() => bill.mutate()} disabled={bill.isPending}>
                {bill.isPending ? (
                  <Loader2 className="animate-spin" aria-hidden />
                ) : (
                  <FileText aria-hidden />
                )}
                Invoice next cycle
              </Button>
            )}
            {canWrite && !ended && (
              <>
                <Button variant="secondary" onClick={() => setEditing(true)}>
                  <Pencil aria-hidden /> Edit
                </Button>
                {c.status === 'ACTIVE' ? (
                  <Button variant="ghost" onClick={() => setStatusChange('PAUSED')}>
                    <Pause aria-hidden /> Pause
                  </Button>
                ) : (
                  <Button variant="ghost" onClick={() => setStatusChange('ACTIVE')}>
                    <Play aria-hidden /> Resume
                  </Button>
                )}
                <Button variant="ghost" onClick={() => setStatusChange('CANCELLED')}>
                  <Ban aria-hidden /> Cancel contract
                </Button>
              </>
            )}
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <ContractStatusBadge status={c.status} />
        <Badge>{c.billingMethod === 'RAZORPAY' ? 'Razorpay autopay' : 'Manual invoices'}</Badge>
        <Badge>{AMC_INTERVAL_LABELS[c.interval]}</Badge>
      </div>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile
          label="Per cycle (incl. GST)"
          value={c.cycleTotal}
          hint={`${c.agreedPrice} before GST`}
        />
        <KpiTile label="Invoiced" value={c.invoiced} hint={`${c.cycles.length} cycle(s)`} />
        <KpiTile
          label="Collected"
          value={c.collected}
          tone="positive"
          hint="From recorded receipts"
        />
        <KpiTile
          label="Outstanding"
          value={c.outstanding}
          {...(c.outstanding !== '0.00' ? { tone: 'negative' as const } : {})}
        />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {c.billingMethod === 'RAZORPAY' && <Autopay contract={c} />}
          <Card>
            <CardHeader>
              <CardTitle>Billing cycles</CardTitle>
            </CardHeader>
            {c.cycles.length === 0 ? (
              <CardContent>
                <p className="text-sm text-muted-foreground">
                  {c.billingMethod === 'RAZORPAY'
                    ? 'Cycles are invoiced automatically when Razorpay captures a payment.'
                    : c.nextBillingDate
                      ? `The first cycle starts on ${formatDate(c.nextBillingDate)}. Invoice it from 30 days before.`
                      : 'No cycles to bill.'}
                </p>
              </CardContent>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-y bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2 font-medium">#</th>
                      <th className="px-4 py-2 font-medium">Period</th>
                      <th className="px-4 py-2 font-medium">Invoice</th>
                      <th className="px-4 py-2 text-right font-medium">Amount</th>
                      <th className="px-4 py-2 text-right font-medium">Paid</th>
                      <th className="hidden px-4 py-2 font-medium sm:table-cell">Source</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {c.cycles.map((cy) => (
                      <tr key={cy.id}>
                        <td className="num px-4 py-2">{cy.cycleNo}</td>
                        <td className="num px-4 py-2">
                          {formatDate(cy.periodStart)} – {formatDate(cy.periodEnd)}
                        </td>
                        <td className="px-4 py-2">
                          <Link
                            to={`/finance/invoices/${cy.invoiceId}`}
                            className="num text-primary hover:underline"
                          >
                            {cy.invoiceNumber ?? 'Draft'}
                          </Link>
                          <span className="ml-2 text-xs text-muted-foreground">
                            {cy.invoiceStatus.replace('_', ' ').toLowerCase()}
                          </span>
                        </td>
                        <td className="px-4 py-2 text-right">
                          <Money value={cy.total} />
                        </td>
                        <td className="px-4 py-2 text-right">
                          <Money value={cy.amountPaid} />
                        </td>
                        <td className="hidden px-4 py-2 text-xs text-muted-foreground sm:table-cell">
                          {cy.source === 'RAZORPAY'
                            ? `Razorpay ${cy.providerPaymentId ?? ''}`
                            : 'Manual'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Details</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-2 gap-4">
                <Detail label="Client">
                  <Link to={`/clients/${c.client.id}`} className="text-primary hover:underline">
                    {c.client.name}
                  </Link>
                </Detail>
                <Detail label="Website">
                  {c.website ? (
                    <Link
                      to={`/infrastructure/websites/${c.website.id}`}
                      className="text-primary hover:underline"
                    >
                      {c.website.name}
                    </Link>
                  ) : (
                    '–'
                  )}
                </Detail>
                <Detail label="Plan">{c.plan.name}</Detail>
                <Detail label="GST">
                  {c.taxType === 'NONE' ? 'None' : `${c.taxType.replace('_', ' + ')} ${c.taxRate}%`}
                </Detail>
                <Detail label="Start">{formatDate(c.startDate)}</Detail>
                <Detail label="End">{c.endDate ? formatDate(c.endDate) : 'Open-ended'}</Detail>
                <Detail label="Next billing">
                  {c.nextBillingDate ? formatDate(c.nextBillingDate) : '–'}
                </Detail>
                <Detail label="Auto-renew">{c.autoRenew ? 'Preferred' : 'No'}</Detail>
              </dl>
              {c.notes && <p className="mt-4 whitespace-pre-line text-sm">{c.notes}</p>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>History</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="space-y-3">
                {c.events.map((e) => (
                  <li key={e.id} className="border-l-2 pl-3 text-sm">
                    <p>{e.detail}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTime(e.createdAt)} ·{' '}
                      {e.source === 'USER'
                        ? (e.actor ?? 'User')
                        : e.source === 'RAZORPAY'
                          ? 'Razorpay'
                          : 'System'}
                    </p>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </div>
      </div>
      {editing && <ContractDialog contract={c} locked={locked} onClose={() => setEditing(false)} />}
      <ConfirmDialog
        open={statusChange !== null}
        onOpenChange={(o) => !o && setStatusChange(null)}
        title={
          statusChange === 'CANCELLED'
            ? 'Cancel this contract?'
            : statusChange === 'PAUSED'
              ? 'Pause this contract?'
              : 'Resume this contract?'
        }
        description={
          statusChange === 'CANCELLED'
            ? 'No further cycles are billed. Issued invoices stay as they are. This cannot be undone.'
            : statusChange === 'PAUSED'
              ? 'No cycles can be invoiced while paused.'
              : 'Billing continues from the next billing date.'
        }
        confirmLabel={
          statusChange === 'CANCELLED'
            ? 'Cancel contract'
            : statusChange === 'PAUSED'
              ? 'Pause'
              : 'Resume'
        }
        tone={statusChange === 'CANCELLED' ? 'danger' : 'primary'}
        requireReason
        pending={changeStatus.isPending}
        error={changeStatus.error ? errorText(changeStatus.error, 'Could not update') : null}
        onConfirm={(reason) => changeStatus.mutate(reason)}
      />
    </>
  );
}

import {
  FEE_TAX_TREATMENTS,
  GATEWAY_EVENT_STATUSES,
  PERMISSIONS,
  addDays,
  businessToday,
  type FeeTaxTreatment,
  type GatewayEventDto,
  type GatewayEventStatus,
  type GatewayOverviewDto,
  type SettlementDto,
} from '@businessos/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Inbox,
  Landmark,
  Loader2,
  Play,
  RotateCcw,
  Settings2,
} from 'lucide-react';
import { Fragment, useState } from 'react';
import { toast } from 'sonner';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { KpiTile } from '@/components/finance/kpi-tile';
import { Money } from '@/components/finance/money';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, api, toQueryString } from '@/lib/api';
import { formatDate, formatDateTime } from '@/lib/format';

const selectClass = 'h-9 w-full rounded-md border border-input bg-surface-raised px-2 text-sm';
const errorText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

const EVENT_TONE: Record<
  GatewayEventStatus,
  'neutral' | 'success' | 'warning' | 'danger' | 'info'
> = {
  PENDING: 'info',
  PROCESSED: 'success',
  IGNORED: 'neutral',
  FAILED: 'warning',
  DEAD: 'danger',
};
const EVENT_LABEL: Record<GatewayEventStatus, string> = {
  PENDING: 'Queued',
  PROCESSED: 'Processed',
  IGNORED: 'Ignored',
  FAILED: 'Retrying',
  DEAD: 'Needs attention',
};
const FEE_TAX_LABEL: Record<FeeTaxTreatment, string> = {
  EXPENSE: 'Expense (no input credit claimed)',
  INPUT_IGST: 'Input tax credit (IGST)',
};

function Setup({ o, canManage }: { o: GatewayOverviewDto; canManage: boolean }) {
  const qc = useQueryClient();
  const [bank, setBank] = useState(o.settings.settlementBankAccountId ?? '');
  const [treatment, setTreatment] = useState<FeeTaxTreatment>(o.settings.feeTaxTreatment);
  const save = useMutation({
    mutationFn: () =>
      api.put('/razorpay/settings', {
        settlementBankAccountId: bank || null,
        feeTaxTreatment: treatment,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['razorpay'] });
      toast.success('Razorpay settings saved');
    },
    onError: (e) => toast.error(errorText(e, 'Could not save')),
  });
  const webhookUrl = `${window.location.origin}/api/v1/webhooks/razorpay`;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Settings2 className="size-4 text-muted-foreground" aria-hidden /> Connection and settings
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <div className="flex flex-wrap gap-2">
          {o.configured ? (
            <Badge tone="success">
              <CheckCircle2 aria-hidden /> API keys set ({o.keyIdHint})
            </Badge>
          ) : (
            <Badge tone="warning">
              <AlertTriangle aria-hidden /> API keys not set
            </Badge>
          )}
          {o.webhookConfigured ? (
            <Badge tone="success">
              <CheckCircle2 aria-hidden /> Webhook secret set
            </Badge>
          ) : (
            <Badge tone="warning">
              <AlertTriangle aria-hidden /> Webhook secret not set
            </Badge>
          )}
          <Badge tone={o.mode === 'live' ? 'danger' : 'info'}>
            {o.mode === 'live' ? 'LIVE mode' : 'Test mode'}
          </Badge>
        </div>
        {!o.configured && (
          <p className="text-muted-foreground">
            Add RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET (test mode) to the
            API environment and restart the API and worker.
          </p>
        )}
        <div>
          <p className="text-xs text-muted-foreground">Webhook URL for the Razorpay Dashboard</p>
          <p className="mt-0.5 break-all font-mono text-xs">{webhookUrl}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Enable the subscription.* events. Receipts are created only from subscription.charged
            with a captured payment.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="rzp-bank">Settlements arrive in</Label>
            <select
              id="rzp-bank"
              className={selectClass}
              value={bank}
              disabled={!canManage}
              onChange={(e) => setBank(e.target.value)}
            >
              <option value="">Choose a bank account</option>
              {o.bankAccounts.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rzp-gst">GST on Razorpay fees</Label>
            <select
              id="rzp-gst"
              className={selectClass}
              value={treatment}
              disabled={!canManage}
              onChange={(e) => setTreatment(e.target.value as FeeTaxTreatment)}
            >
              {FEE_TAX_TREATMENTS.map((t) => (
                <option key={t} value={t}>
                  {FEE_TAX_LABEL[t]}
                </option>
              ))}
            </select>
            <p className="text-xs text-muted-foreground">Confirm with your accountant.</p>
          </div>
        </div>
        {canManage && (
          <Button size="sm" onClick={() => save.mutate()} disabled={save.isPending}>
            {save.isPending && <Loader2 className="animate-spin" aria-hidden />} Save settings
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

function Settlements({ canManage, configured }: { canManage: boolean; configured: boolean }) {
  const qc = useQueryClient();
  const [date, setDate] = useState(addDays(businessToday(), -1));
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ['razorpay', 'settlements'],
    queryFn: () => api.get<SettlementDto[]>('/razorpay/settlements'),
  });
  const fetchDay = useMutation({
    mutationFn: () =>
      api.post<{ settlements: number; posted: number; needsReview: number }>(
        '/razorpay/settlements/fetch',
        { date },
      ),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['razorpay'] });
      toast.success(
        `${r.settlements} settlement(s): ${r.posted} posted, ${r.needsReview} need review`,
      );
    },
    onError: (e) => toast.error(errorText(e, 'Could not import settlements')),
  });
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-end justify-between gap-3">
        <CardTitle className="flex items-center gap-2">
          <Landmark className="size-4 text-muted-foreground" aria-hidden /> Settlements
        </CardTitle>
        {canManage && configured && (
          <div className="flex items-end gap-2">
            <div className="space-y-1">
              <Label htmlFor="rzp-date" className="text-xs">
                Settled on
              </Label>
              <Input
                id="rzp-date"
                type="date"
                value={date}
                max={businessToday()}
                onChange={(e) => setDate(e.target.value)}
                className="h-8"
              />
            </div>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => fetchDay.mutate()}
              disabled={fetchDay.isPending}
            >
              {fetchDay.isPending ? (
                <Loader2 className="animate-spin" aria-hidden />
              ) : (
                <Download aria-hidden />
              )}
              Import
            </Button>
          </div>
        )}
      </CardHeader>
      {q.isPending ? (
        <div className="p-4">
          <Skeleton className="h-20" />
        </div>
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.data.length === 0 ? (
        <EmptyState
          icon={<Landmark className="size-5" aria-hidden />}
          title="No settlements imported"
          description="The worker imports the Razorpay settlement report hourly once keys are set. Each settlement posts only when every line matches a recorded payment."
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-y bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">Settlement</th>
                <th className="px-4 py-2 font-medium">Status</th>
                <th className="px-4 py-2 text-right font-medium">Gross</th>
                <th className="hidden px-4 py-2 text-right font-medium md:table-cell">Fees</th>
                <th className="hidden px-4 py-2 text-right font-medium md:table-cell">GST</th>
                <th className="px-4 py-2 text-right font-medium">Net to bank</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {q.data.map((s) => (
                <Fragment key={s.id}>
                  <tr>
                    <td className="px-4 py-2">
                      <button
                        type="button"
                        className="num text-left font-medium text-primary hover:underline"
                        aria-expanded={open === s.id}
                        onClick={() => setOpen(open === s.id ? null : s.id)}
                      >
                        {s.providerSettlementId}
                      </button>
                      <span className="block text-xs text-muted-foreground">
                        {formatDate(s.settledOn)}
                        {s.utr && ` · UTR ${s.utr}`}
                        {s.entryNumber && ` · ${s.entryNumber}`}
                      </span>
                    </td>
                    <td className="px-4 py-2">
                      {s.status === 'POSTED' ? (
                        <Badge tone="success">
                          <CheckCircle2 aria-hidden /> Posted
                        </Badge>
                      ) : (
                        <Badge tone="warning">
                          <AlertTriangle aria-hidden /> Needs review
                        </Badge>
                      )}
                    </td>
                    <td className="px-4 py-2 text-right">
                      <Money value={s.gross} />
                    </td>
                    <td className="hidden px-4 py-2 text-right md:table-cell">
                      <Money value={s.fees} />
                    </td>
                    <td className="hidden px-4 py-2 text-right md:table-cell">
                      <Money value={s.tax} />
                    </td>
                    <td className="px-4 py-2 text-right font-medium">
                      <Money value={s.net} />
                    </td>
                  </tr>
                  {(open === s.id || s.problems.length > 0) && (
                    <tr className="bg-muted/20">
                      <td colSpan={6} className="px-4 py-2 text-xs">
                        {s.problems.length > 0 && (
                          <ul className="mb-1 list-disc space-y-0.5 pl-4 text-danger">
                            {s.problems.map((p) => (
                              <li key={p}>{p}</li>
                            ))}
                          </ul>
                        )}
                        {open === s.id &&
                          s.items.map((i) => (
                            <p
                              key={`${i.type}-${i.entityId}`}
                              className="num text-muted-foreground"
                            >
                              {i.type} {i.entityId}: {i.amount} − fee {i.fee} (GST {i.tax}) ={' '}
                              {i.credit} · {i.matchStatus.replace('_', ' ').toLowerCase()}
                            </p>
                          ))}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function Events({ canManage }: { canManage: boolean }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<GatewayEventStatus | ''>('');
  const [page, setPage] = useState(1);
  const q = useQuery({
    queryKey: ['razorpay', 'events', status, page],
    queryFn: () =>
      api.list<GatewayEventDto>(`/razorpay/events${toQueryString({ status, page, pageSize: 20 })}`),
    placeholderData: keepPreviousData,
  });
  const retry = useMutation({
    mutationFn: (id: string) => api.post(`/razorpay/events/${id}/retry`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['razorpay'] });
      toast.success('Queued for another attempt');
    },
    onError: (e) => toast.error(errorText(e, 'Could not retry')),
  });
  const processNow = useMutation({
    mutationFn: () => api.post<{ processed: number; failed: number }>('/razorpay/events/process'),
    onSuccess: (r) => {
      void qc.invalidateQueries();
      toast.success(`${r.processed} processed, ${r.failed} failed`);
    },
    onError: (e) => toast.error(errorText(e, 'Could not process events')),
  });
  const total = q.data?.meta?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / 20));
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2">
          <Inbox className="size-4 text-muted-foreground" aria-hidden /> Webhook events
        </CardTitle>
        {canManage && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => processNow.mutate()}
            disabled={processNow.isPending}
          >
            {processNow.isPending ? (
              <Loader2 className="animate-spin" aria-hidden />
            ) : (
              <Play aria-hidden />
            )}
            Process queue now
          </Button>
        )}
      </CardHeader>
      <div
        className="flex flex-wrap gap-1 border-y px-4 py-2"
        role="group"
        aria-label="Event status"
      >
        {(['', ...GATEWAY_EVENT_STATUSES] as const).map((s) => (
          <Button
            key={s || 'all'}
            size="sm"
            variant={status === s ? 'secondary' : 'ghost'}
            aria-pressed={status === s}
            onClick={() => {
              setStatus(s);
              setPage(1);
            }}
          >
            {s ? EVENT_LABEL[s] : 'All'}
          </Button>
        ))}
      </div>
      {q.isPending ? (
        <div className="p-4">
          <Skeleton className="h-20" />
        </div>
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.data.data.length === 0 ? (
        <EmptyState
          icon={<Inbox className="size-5" aria-hidden />}
          title="No events"
          description="Verified Razorpay webhooks appear here. Unsigned or forged requests are rejected and never stored."
        />
      ) : (
        <>
          <ul className="divide-y">
            {q.data.data.map((e) => (
              <li key={e.id} className="flex flex-wrap items-start gap-3 px-4 py-2.5 text-sm">
                <span className="num w-36 shrink-0 text-xs text-muted-foreground">
                  {formatDateTime(e.receivedAt)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="font-mono text-xs">{e.eventType}</span>{' '}
                  <Badge tone={EVENT_TONE[e.status]} className="ml-1">
                    {EVENT_LABEL[e.status]}
                  </Badge>
                  {e.attempts > 1 && (
                    <span className="ml-2 text-xs text-muted-foreground">
                      {e.attempts} attempts
                    </span>
                  )}
                  {(e.lastError ?? e.result) && (
                    <span
                      className={`block text-xs ${e.lastError ? 'text-danger' : 'text-muted-foreground'}`}
                    >
                      {e.lastError ?? e.result}
                      {e.status === 'FAILED' &&
                        e.nextAttemptAt &&
                        ` · next try ${formatDateTime(e.nextAttemptAt)}`}
                    </span>
                  )}
                </span>
                {canManage && (e.status === 'FAILED' || e.status === 'DEAD') && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => retry.mutate(e.id)}
                    disabled={retry.isPending}
                  >
                    <RotateCcw aria-hidden /> Retry
                  </Button>
                )}
              </li>
            ))}
          </ul>
          <div className="flex items-center justify-between border-t px-4 py-3 text-sm">
            <span className="num text-muted-foreground">
              Page {page} of {pageCount}
            </span>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                <ChevronLeft aria-hidden /> Previous
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={page >= pageCount}
                onClick={() => setPage(page + 1)}
              >
                Next <ChevronRight aria-hidden />
              </Button>
            </div>
          </div>
        </>
      )}
    </Card>
  );
}

export function RazorpayPage() {
  const user = useCurrentUser();
  const canManage = hasPermission(user, PERMISSIONS.GATEWAY_MANAGE);
  const q = useQuery({
    queryKey: ['razorpay', 'overview'],
    queryFn: () => api.get<GatewayOverviewDto>('/razorpay/overview'),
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
  const o = q.data;
  const off = o.clearingDifference !== '0.00';
  const attention = o.eventCounts.DEAD + o.eventCounts.FAILED;
  return (
    <>
      <PageHeader
        title="Razorpay"
        description="Autopay webhooks, settlements and the Razorpay Clearing reconciliation."
      />
      {(off || attention > 0 || o.settlementsNeedingReview > 0) && (
        <Alert tone="warning" className="mb-4">
          <AlertTriangle aria-hidden />
          <span>
            {[
              off && 'Razorpay Clearing does not match the payments awaiting settlement.',
              attention > 0 && `${attention} webhook event(s) failed processing.`,
              o.settlementsNeedingReview > 0 &&
                `${o.settlementsNeedingReview} settlement(s) need review.`,
            ]
              .filter(Boolean)
              .join(' ')}
          </span>
        </Alert>
      )}
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <KpiTile
          label="Razorpay Clearing (ledger)"
          value={o.clearingBalance}
          hint="Captured by Razorpay, not yet in the bank"
        />
        <KpiTile
          label="Captured, awaiting settlement"
          value={o.capturedUnsettled}
          hint="Recorded autopay payments not in a posted settlement"
        />
        <KpiTile
          label="Difference"
          value={o.clearingDifference}
          {...(off ? { tone: 'negative' as const } : {})}
          hint={off ? 'Investigate: should be zero' : 'Reconciled'}
        />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Settlements canManage={canManage} configured={o.configured} />
          <Events canManage={canManage} />
        </div>
        <div>
          <Setup o={o} canManage={canManage} />
          {o.lastSettlementFetch && (
            <p className="mt-2 text-xs text-muted-foreground">
              Last settlement import {formatDateTime(o.lastSettlementFetch)}
            </p>
          )}
        </div>
      </div>
    </>
  );
}

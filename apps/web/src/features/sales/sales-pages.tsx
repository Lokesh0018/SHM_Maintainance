import {
  ACTIVITY_TYPES,
  LEAD_SOURCES,
  LEAD_STATUSES,
  LEAD_STATUS_LABELS,
  PERMISSIONS,
  addDays,
  businessToday,
  type LeadDto,
  type LeadStatus,
  type PipelineDto,
  type QuotationDto,
  type QuotationStatus,
  type QuotationSummaryDto,
  type SalesOrderDto,
  type SalesOrderSummaryDto,
} from '@businessos/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarClock,
  Check,
  FileText,
  Loader2,
  MessageSquarePlus,
  Pencil,
  Plus,
  Send,
  ShoppingCart,
  Target,
  UserPlus,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { ClientPicker } from '@/components/client-picker';
import { BarList } from '@/components/finance/bar-list';
import { KpiTile } from '@/components/finance/kpi-tile';
import { Money } from '@/components/finance/money';
import { blankLine, LineEditor, toApiLines, type EditorLine } from '@/components/line-editor';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, api, toQueryString } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { SimpleDialog, selectClass, textareaClass } from '@/features/projects/forms';

interface Vertical {
  id: string;
  name: string;
  isActive: boolean;
}
function useVerticals() {
  return useQuery({
    queryKey: ['ledger', 'verticals'],
    queryFn: () => api.get<Vertical[]>('/ledger/verticals'),
    staleTime: 60_000,
  });
}
const errorText = (e: unknown, fallback: string) =>
  e instanceof ApiError ? (e.fieldIssues[0]?.message ?? e.message) : fallback;

const LEAD_TONE: Record<LeadStatus, 'neutral' | 'info' | 'warning' | 'success' | 'danger'> = {
  NEW: 'info',
  CONTACTED: 'info',
  QUALIFIED: 'info',
  QUOTATION: 'warning',
  NEGOTIATION: 'warning',
  WON: 'success',
  LOST: 'neutral',
};
const Q_TONE: Record<QuotationStatus, 'neutral' | 'info' | 'success' | 'danger' | 'warning'> = {
  DRAFT: 'neutral',
  SENT: 'info',
  ACCEPTED: 'success',
  REJECTED: 'danger',
  EXPIRED: 'warning',
};
const SOURCE_LABEL: Record<(typeof LEAD_SOURCES)[number], string> = {
  WEBSITE: 'Website',
  REFERRAL: 'Referral',
  SOCIAL: 'Social media',
  EVENT: 'Event',
  COLD_OUTREACH: 'Cold outreach',
  OTHER: 'Other',
};

function LeadDialog({
  lead,
  onClose,
  onSaved,
}: {
  lead: LeadDto | null;
  onClose: () => void;
  onSaved?: (l: LeadDto) => void;
}) {
  const qc = useQueryClient();
  const verticals = useVerticals();
  return (
    <SimpleDialog
      title={lead ? `Edit ${lead.leadNumber}` : 'New lead'}
      description="Estimated value is a forecast for the pipeline. It is never counted as revenue."
      fields={[
        { name: 'companyName', label: 'Company or person', required: true },
        { name: 'title', label: 'What they need', required: true },
        { name: 'contactName', label: 'Contact name' },
        { name: 'phone', label: 'Phone' },
        { name: 'email', label: 'Email' },
        {
          name: 'source',
          label: 'Source',
          kind: 'select',
          options: LEAD_SOURCES.map((s) => ({ value: s, label: SOURCE_LABEL[s] })),
        },
        {
          name: 'status',
          label: 'Stage',
          kind: 'select',
          options: LEAD_STATUSES.map((s) => ({ value: s, label: LEAD_STATUS_LABELS[s] })),
        },
        {
          name: 'verticalId',
          label: 'Business line',
          kind: 'select',
          options: [
            { value: '', label: 'Not set' },
            ...(verticals.data ?? [])
              .filter((v) => v.isActive)
              .map((v) => ({ value: v.id, label: v.name })),
          ],
        },
        { name: 'estimatedValue', label: 'Estimated value (₹)', kind: 'money' },
        { name: 'expectedCloseDate', label: 'Expected close', kind: 'date' },
        { name: 'nextFollowUp', label: 'Next follow-up', kind: 'date' },
        { name: 'lostReason', label: 'Lost reason (if lost)' },
        { name: 'notes', label: 'Notes', kind: 'textarea', wide: true },
      ]}
      initial={{
        companyName: lead?.companyName ?? '',
        title: lead?.title ?? '',
        contactName: lead?.contactName ?? '',
        phone: lead?.phone ?? '',
        email: lead?.email ?? '',
        source: lead?.source ?? 'REFERRAL',
        status: lead?.status ?? 'NEW',
        verticalId: lead?.verticalId ?? '',
        estimatedValue: lead?.estimatedValue ?? '',
        expectedCloseDate: lead?.expectedCloseDate ?? '',
        nextFollowUp: lead?.nextFollowUp ?? addDays(businessToday(), 2),
        lostReason: lead?.lostReason ?? '',
        notes: lead?.notes ?? '',
      }}
      onSubmit={async (v) => {
        const body = { ...v, clientId: lead?.client?.id ?? '' };
        const saved = lead
          ? await api.put<LeadDto>(`/crm/leads/${lead.id}`, body)
          : await api.post<LeadDto>('/crm/leads', body);
        void qc.invalidateQueries({ queryKey: ['crm'] });
        onSaved?.(saved);
      }}
      onClose={onClose}
    />
  );
}

export function PipelinePage() {
  const user = useCurrentUser();
  const canWrite = hasPermission(user, PERMISSIONS.CRM_WRITE);
  const navigate = useNavigate();
  const [status, setStatus] = useState<LeadStatus | ''>('');
  const [due, setDue] = useState(false);
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const pipe = useQuery({
    queryKey: ['crm', 'pipeline'],
    queryFn: () => api.get<PipelineDto>('/crm/pipeline'),
  });
  const leads = useQuery({
    queryKey: ['crm', 'leads', status, due, search],
    queryFn: () =>
      api.list<LeadDto>(
        `/crm/leads${toQueryString({ status, due: due ? 'true' : '', q: search, pageSize: 100 })}`,
      ),
    placeholderData: keepPreviousData,
  });
  return (
    <>
      <PageHeader
        title="Sales Pipeline"
        description="Leads, follow-ups and quotations. Pipeline is a forecast and never counted as revenue."
        actions={
          canWrite && (
            <Button onClick={() => setCreating(true)}>
              <Plus aria-hidden /> New lead
            </Button>
          )
        }
      />
      {pipe.data && (
        <div className="mb-4 grid gap-3 lg:grid-cols-3">
          <div className="grid gap-3 sm:grid-cols-3 lg:col-span-2">
            <KpiTile
              label="Open pipeline (forecast)"
              value={pipe.data.openPipeline}
              hint="Not revenue"
            />
            <KpiTile
              label="Open quotations"
              value={pipe.data.openQuotations.total}
              hint={`${String(pipe.data.openQuotations.count)} draft or sent`}
            />
            <KpiTile
              label="Won this FY (estimated)"
              value={pipe.data.wonThisFy.estimatedValue}
              hint={`${String(pipe.data.wonThisFy.count)} lead(s) · revenue comes from invoices`}
            />
          </div>
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Pipeline by stage (estimated value)</CardTitle>
            </CardHeader>
            <CardContent>
              <BarList
                items={pipe.data.stages
                  .filter((s) => s.status !== 'WON' && s.status !== 'LOST')
                  .map((s) => ({
                    label: `${LEAD_STATUS_LABELS[s.status]} (${String(s.count)})`,
                    value: s.estimatedValue,
                  }))}
                emptyText="No open leads."
              />
            </CardContent>
          </Card>
        </div>
      )}
      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
          <Input
            aria-label="Search leads"
            placeholder="Company, need or number"
            className="w-full sm:w-64"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="flex flex-wrap gap-1" role="group" aria-label="Stage">
            {(['', ...LEAD_STATUSES] as const).map((st) => (
              <Button
                key={st || 'all'}
                size="sm"
                variant={status === st ? 'secondary' : 'ghost'}
                aria-pressed={status === st}
                onClick={() => setStatus(st)}
              >
                {st ? LEAD_STATUS_LABELS[st] : 'All'}
              </Button>
            ))}
          </div>
          <Button
            size="sm"
            variant={due ? 'secondary' : 'ghost'}
            aria-pressed={due}
            onClick={() => setDue(!due)}
          >
            <CalendarClock aria-hidden /> Follow-ups due{' '}
            {pipe.data ? `(${String(pipe.data.followUpsDue)})` : ''}
          </Button>
        </div>
        {leads.isPending ? (
          <div className="p-4">
            <Skeleton className="h-24" />
          </div>
        ) : leads.isError ? (
          <ErrorState error={leads.error} onRetry={() => void leads.refetch()} />
        ) : leads.data.data.length === 0 ? (
          <EmptyState
            icon={<Target className="size-5" aria-hidden />}
            title="No leads"
            description="Add enquiries as leads and log every follow-up."
          />
        ) : (
          <ul className="divide-y">
            {leads.data.data.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
                <span className="min-w-0 flex-1">
                  <Link
                    to={`/sales/leads/${l.id}`}
                    className="font-medium text-primary hover:underline"
                  >
                    {l.companyName}
                  </Link>
                  <span className="block text-xs text-muted-foreground">
                    <span className="num">{l.leadNumber}</span> · {l.title} ·{' '}
                    {SOURCE_LABEL[l.source]}
                  </span>
                </span>
                {l.nextFollowUp && l.status !== 'WON' && l.status !== 'LOST' && (
                  <span
                    className={`num text-xs ${l.nextFollowUp <= businessToday() ? 'font-medium text-danger' : 'text-muted-foreground'}`}
                  >
                    Follow up {formatDate(l.nextFollowUp)}
                  </span>
                )}
                {l.estimatedValue && <Money value={l.estimatedValue} />}
                <Badge tone={LEAD_TONE[l.status]}>{LEAD_STATUS_LABELS[l.status]}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {creating && (
        <LeadDialog
          lead={null}
          onClose={() => setCreating(false)}
          onSaved={(l) => void navigate(`/sales/leads/${l.id}`)}
        />
      )}
    </>
  );
}

export function LeadPage() {
  const { id = '' } = useParams();
  const user = useCurrentUser();
  const canWrite = hasPermission(user, PERMISSIONS.CRM_WRITE);
  const qc = useQueryClient();
  const [dialog, setDialog] = useState<'edit' | 'activity' | null>(null);
  const q = useQuery({
    queryKey: ['crm', 'lead', id],
    queryFn: () => api.get<LeadDto>(`/crm/leads/${id}`),
  });
  const convert = useMutation({
    mutationFn: () => api.post(`/crm/leads/${id}/convert`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['crm'] });
      toast.success('Client created from the lead');
    },
    onError: (e) => toast.error(errorText(e, 'Could not convert')),
  });
  if (q.isPending) return <Skeleton className="h-64" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const l = q.data;
  return (
    <>
      <PageHeader
        title={l.companyName}
        description={`${l.leadNumber} · ${l.title}`}
        actions={
          canWrite && (
            <>
              <Button variant="secondary" onClick={() => setDialog('activity')}>
                <MessageSquarePlus aria-hidden /> Log follow-up
              </Button>
              <Button variant="secondary" asChild>
                <Link to={`/sales/quotations/new?leadId=${l.id}`}>
                  <FileText aria-hidden /> New quotation
                </Link>
              </Button>
              <Button variant="ghost" onClick={() => setDialog('edit')}>
                <Pencil aria-hidden /> Edit
              </Button>
            </>
          )
        }
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Follow-ups</CardTitle>
          </CardHeader>
          <CardContent>
            {l.activities.length === 0 ? (
              <p className="text-sm text-muted-foreground">No follow-ups logged yet.</p>
            ) : (
              <ol className="space-y-3">
                {l.activities.map((a) => (
                  <li key={a.id} className="border-l-2 pl-3 text-sm">
                    <p>{a.summary}</p>
                    <p className="text-xs text-muted-foreground">
                      {a.type.toLowerCase()} · {formatDate(a.occurredOn)}
                      {a.by && ` · ${a.by}`}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
        <div className="space-y-4">
          <Card>
            <CardContent className="space-y-2 pt-5 text-sm">
              <p>
                <Badge tone={LEAD_TONE[l.status]}>{LEAD_STATUS_LABELS[l.status]}</Badge>{' '}
                {l.estimatedValue && (
                  <>
                    · est. <Money value={l.estimatedValue} />
                  </>
                )}
              </p>
              {l.nextFollowUp && <p>Next follow-up: {formatDate(l.nextFollowUp)}</p>}
              <p className="text-muted-foreground">
                {[l.contactName, l.phone, l.email].filter(Boolean).join(' · ')}
              </p>
              {l.lostReason && <p className="text-danger">Lost: {l.lostReason}</p>}
              {l.client ? (
                <p>
                  Client:{' '}
                  <Link to={`/clients/${l.client.id}`} className="text-primary hover:underline">
                    {l.client.name}
                  </Link>
                </p>
              ) : (
                canWrite && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => convert.mutate()}
                    disabled={convert.isPending}
                  >
                    <UserPlus aria-hidden /> Create client from lead
                  </Button>
                )
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Quotations</CardTitle>
            </CardHeader>
            <CardContent>
              {l.quotations.length === 0 ? (
                <p className="text-sm text-muted-foreground">None yet.</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {l.quotations.map((qt) => (
                    <li key={qt.id} className="flex justify-between gap-2">
                      <Link
                        to={`/sales/quotations/${qt.id}`}
                        className="num text-primary hover:underline"
                      >
                        {qt.number}
                      </Link>
                      <span>
                        <Money value={qt.total} />{' '}
                        <Badge tone={Q_TONE[qt.status]}>{qt.status.toLowerCase()}</Badge>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
      {dialog === 'edit' && <LeadDialog lead={l} onClose={() => setDialog(null)} />}
      {dialog === 'activity' && (
        <SimpleDialog
          title="Log a follow-up"
          fields={[
            {
              name: 'type',
              label: 'Type',
              kind: 'select',
              options: ACTIVITY_TYPES.map((t) => ({
                value: t,
                label: t.charAt(0) + t.slice(1).toLowerCase(),
              })),
            },
            { name: 'occurredOn', label: 'Date', kind: 'date', required: true },
            {
              name: 'summary',
              label: 'What happened',
              kind: 'textarea',
              required: true,
              wide: true,
            },
            { name: 'nextFollowUp', label: 'Next follow-up', kind: 'date' },
          ]}
          initial={{
            type: 'CALL',
            occurredOn: businessToday(),
            summary: '',
            nextFollowUp: addDays(businessToday(), 3),
          }}
          onSubmit={async (v) => {
            await api.post(`/crm/leads/${id}/activities`, v);
            void qc.invalidateQueries({ queryKey: ['crm'] });
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}

// ── Quotations ─────────────────────────────────────────────────────────────

export function QuotationsPage() {
  const [status, setStatus] = useState('');
  const q = useQuery({
    queryKey: ['crm', 'quotations', status],
    queryFn: () =>
      api.list<QuotationSummaryDto>(`/crm/quotations${toQueryString({ status, pageSize: 100 })}`),
    placeholderData: keepPreviousData,
  });
  return (
    <>
      <PageHeader
        title="Quotations"
        description="Every revision is kept. An accepted quotation becomes a sales order; only invoices are revenue."
        actions={
          <Button asChild>
            <Link to="/sales/quotations/new">
              <Plus aria-hidden /> New quotation
            </Link>
          </Button>
        }
      />
      <Card>
        <div className="flex flex-wrap gap-1 border-b px-4 py-3" role="group" aria-label="Status">
          {['', 'DRAFT', 'SENT', 'ACCEPTED', 'REJECTED'].map((st) => (
            <Button
              key={st || 'all'}
              size="sm"
              variant={status === st ? 'secondary' : 'ghost'}
              aria-pressed={status === st}
              onClick={() => setStatus(st)}
            >
              {st ? st.charAt(0) + st.slice(1).toLowerCase() : 'All'}
            </Button>
          ))}
        </div>
        {q.isPending ? (
          <div className="p-4">
            <Skeleton className="h-24" />
          </div>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.data.data.length === 0 ? (
          <EmptyState icon={<FileText className="size-5" aria-hidden />} title="No quotations" />
        ) : (
          <ul className="divide-y">
            {q.data.data.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
                <span className="min-w-0 flex-1">
                  <Link
                    to={`/sales/quotations/${x.id}`}
                    className="num font-medium text-primary hover:underline"
                  >
                    {x.quotationNumber}
                  </Link>
                  <span className="text-muted-foreground"> · rev {x.currentRevision}</span>
                  <span className="block text-xs text-muted-foreground">
                    {x.party.name} {x.party.kind === 'lead' && '(lead)'} · valid until{' '}
                    {x.validUntil ? formatDate(x.validUntil) : '–'}
                  </span>
                </span>
                <Money value={x.total} />
                <Badge tone={Q_TONE[x.status]}>{x.status.toLowerCase()}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

function verticalTargets(v: Vertical[] | undefined) {
  return (v ?? []).filter((x) => x.isActive).map((x) => ({ value: x.id, label: x.name }));
}

function QuotationEditor({
  quote,
  onDone,
}: {
  quote: QuotationDto | null;
  onDone: (id: string) => void;
}) {
  const [params] = useSearchParams();
  const verticals = useVerticals();
  const cur = quote?.revisions.find((r) => r.revisionNo === quote.currentRevision);
  const [clientId, setClientId] = useState(quote?.client?.id ?? '');
  const leadId = quote?.lead?.id ?? params.get('leadId') ?? '';
  const [issueDate, setIssueDate] = useState(businessToday());
  const [validUntil, setValidUntil] = useState(addDays(businessToday(), 30));
  const [terms, setTerms] = useState(cur?.terms ?? '');
  const [lines, setLines] = useState<EditorLine[]>(
    cur?.lines.map((l) => ({
      description: l.description,
      target: l.verticalId,
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      discount: l.discount,
      taxType: l.taxType,
      taxRate: l.taxRate,
    })) ?? [blankLine()],
  );
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => {
      const body = {
        leadId,
        clientId,
        issueDate,
        validUntil,
        notes: '',
        terms,
        lines: toApiLines(lines, 'verticalId'),
      };
      return quote
        ? api.put<QuotationDto>(`/crm/quotations/${quote.id}`, body)
        : api.post<QuotationDto>('/crm/quotations', body);
    },
    onSuccess: (q) => {
      toast.success(
        quote?.status === 'SENT'
          ? `Revision ${String(q.currentRevision)} created`
          : 'Quotation saved',
      );
      onDone(q.id);
    },
    onError: (e) => setError(errorText(e, 'Could not save')),
  });
  return (
    <Card>
      <CardContent className="space-y-4 pt-5">
        {error && (
          <Alert tone="danger">
            <span>{error}</span>
          </Alert>
        )}
        {quote?.status === 'SENT' && (
          <Alert tone="info">
            <span>
              This quotation was sent. Saving keeps revision {quote.currentRevision} and creates a
              new one to send.
            </span>
          </Alert>
        )}
        <div className="grid gap-4 sm:grid-cols-4">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="q-client">Client {leadId && '(optional for a lead)'}</Label>
            <ClientPicker
              id="q-client"
              value={clientId}
              onChange={setClientId}
              current={quote?.client}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="q-date">Date</Label>
            <Input
              id="q-date"
              type="date"
              value={issueDate}
              onChange={(e) => setIssueDate(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="q-valid">Valid until</Label>
            <Input
              id="q-valid"
              type="date"
              value={validUntil}
              onChange={(e) => setValidUntil(e.target.value)}
            />
          </div>
        </div>
        <LineEditor
          lines={lines}
          onChange={setLines}
          targetLabel="Business line"
          targets={verticalTargets(verticals.data)}
        />
        <div className="space-y-1.5">
          <Label htmlFor="q-terms">Terms</Label>
          <textarea
            id="q-terms"
            rows={3}
            className={textareaClass}
            value={terms}
            onChange={(e) => setTerms(e.target.value)}
          />
        </div>
        <div className="flex justify-end">
          <Button onClick={() => save.mutate()} disabled={save.isPending}>
            {save.isPending && <Loader2 className="animate-spin" aria-hidden />} Save quotation
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export function NewQuotationPage() {
  const navigate = useNavigate();
  return (
    <>
      <PageHeader
        title="New quotation"
        description="Nothing is posted. Send it, record the client's decision, then raise an order."
      />
      <QuotationEditor quote={null} onDone={(id) => void navigate(`/sales/quotations/${id}`)} />
    </>
  );
}

export function QuotationPage() {
  const { id = '' } = useParams();
  const user = useCurrentUser();
  const canWrite = hasPermission(user, PERMISSIONS.CRM_WRITE);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [decision, setDecision] = useState<'ACCEPTED' | 'REJECTED' | null>(null);
  const [rev, setRev] = useState<number | null>(null);
  const q = useQuery({
    queryKey: ['crm', 'quotation', id],
    queryFn: () => api.get<QuotationDto>(`/crm/quotations/${id}`),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['crm'] });
  const send = useMutation({
    mutationFn: () => api.post(`/crm/quotations/${id}/send`),
    onSuccess: () => {
      void refresh();
      toast.success('Marked as sent');
    },
    onError: (e) => toast.error(errorText(e, 'Could not send')),
  });
  const order = useMutation({
    mutationFn: () =>
      api.post<SalesOrderDto>(`/crm/quotations/${id}/sales-order`, {
        orderDate: businessToday(),
        customerReference: '',
      }),
    onSuccess: (o) => {
      void refresh();
      void navigate(`/sales/orders/${o.id}`);
    },
    onError: (e) => toast.error(errorText(e, 'Could not create the order')),
  });
  if (q.isPending) return <Skeleton className="h-64" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const qt = q.data;
  const shown =
    qt.revisions.find((r) => r.revisionNo === (rev ?? qt.currentRevision)) ?? qt.revisions[0];
  return (
    <>
      <PageHeader
        title={`Quotation ${qt.quotationNumber}`}
        description={`${qt.party.name}${qt.party.kind === 'lead' ? ' (lead)' : ''} · revision ${String(qt.currentRevision)}`}
        actions={
          canWrite && (
            <>
              {(qt.status === 'DRAFT' || qt.status === 'SENT') && !editing && (
                <Button variant="secondary" onClick={() => setEditing(true)}>
                  <Pencil aria-hidden /> {qt.status === 'SENT' ? 'Revise' : 'Edit'}
                </Button>
              )}
              {qt.status === 'DRAFT' && (
                <Button onClick={() => send.mutate()} disabled={send.isPending}>
                  <Send aria-hidden /> Mark sent
                </Button>
              )}
              {qt.status === 'SENT' && (
                <>
                  <Button onClick={() => setDecision('ACCEPTED')}>
                    <Check aria-hidden /> Accepted
                  </Button>
                  <Button variant="ghost" onClick={() => setDecision('REJECTED')}>
                    <X aria-hidden /> Rejected
                  </Button>
                </>
              )}
              {qt.status === 'ACCEPTED' &&
                (qt.salesOrderId ? (
                  <Button variant="secondary" asChild>
                    <Link to={`/sales/orders/${qt.salesOrderId}`}>
                      <ShoppingCart aria-hidden /> View order
                    </Link>
                  </Button>
                ) : (
                  <Button onClick={() => order.mutate()} disabled={order.isPending}>
                    <ShoppingCart aria-hidden /> Create sales order
                  </Button>
                ))}
            </>
          )
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Badge tone={Q_TONE[qt.status]}>{qt.status.toLowerCase()}</Badge>
        {qt.lead && (
          <Link to={`/sales/leads/${qt.lead.id}`} className="text-sm text-primary hover:underline">
            Lead {qt.lead.number}
          </Link>
        )}
        {qt.decisionNote && (
          <span className="text-sm text-muted-foreground">“{qt.decisionNote}”</span>
        )}
      </div>
      {editing ? (
        <QuotationEditor
          quote={qt}
          onDone={() => {
            setEditing(false);
            setRev(null);
            void refresh();
          }}
        />
      ) : (
        shown && (
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <CardTitle>
                Revision {shown.revisionNo} · {formatDate(shown.issueDate)} · valid until{' '}
                {formatDate(shown.validUntil)}
              </CardTitle>
              {qt.revisions.length > 1 && (
                <select
                  aria-label="Revision"
                  className={`${selectClass} w-auto`}
                  value={shown.revisionNo}
                  onChange={(e) => setRev(Number(e.target.value))}
                >
                  {qt.revisions.map((r) => (
                    <option key={r.id} value={r.revisionNo}>
                      Revision {r.revisionNo} · {r.total}
                    </option>
                  ))}
                </select>
              )}
            </CardHeader>
            <table className="w-full text-sm">
              <tbody className="divide-y border-t">
                {shown.lines.map((l) => (
                  <tr key={l.id}>
                    <td className="px-4 py-2">{l.description}</td>
                    <td className="num px-4 py-2 text-right">
                      {l.quantity} × <Money value={l.unitPrice} />
                    </td>
                    <td className="num px-4 py-2 text-right text-muted-foreground">GST {l.tax}</td>
                    <td className="px-4 py-2 text-right">
                      <Money value={l.total} />
                    </td>
                  </tr>
                ))}
                <tr>
                  <td colSpan={3} className="px-4 py-2 text-right font-semibold">
                    Total
                  </td>
                  <td className="px-4 py-2 text-right font-semibold">
                    <Money value={shown.total} />
                  </td>
                </tr>
              </tbody>
            </table>
            {shown.terms && (
              <p className="whitespace-pre-line border-t px-4 py-3 text-sm text-muted-foreground">
                {shown.terms}
              </p>
            )}
          </Card>
        )
      )}
      {decision && (
        <DecisionDialog
          quote={qt}
          decision={decision}
          onClose={() => {
            setDecision(null);
            void refresh();
          }}
        />
      )}
    </>
  );
}

function DecisionDialog({
  quote,
  decision,
  onClose,
}: {
  quote: QuotationDto;
  decision: 'ACCEPTED' | 'REJECTED';
  onClose: () => void;
}) {
  const [clientId, setClientId] = useState(quote.client?.id ?? '');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () =>
      api.post(`/crm/quotations/${quote.id}/decision`, { decision, note, clientId }),
    onSuccess: () => {
      toast.success(decision === 'ACCEPTED' ? 'Quotation accepted' : 'Quotation rejected');
      onClose();
    },
    onError: (e) => setError(errorText(e, 'Could not save')),
  });
  return (
    <SimpleDialogShell
      title={
        decision === 'ACCEPTED' ? 'Client accepted the quotation' : 'Client rejected the quotation'
      }
      onClose={onClose}
    >
      {error && (
        <Alert tone="danger">
          <span>{error}</span>
        </Alert>
      )}
      {decision === 'ACCEPTED' && !quote.client && (
        <div className="space-y-1.5">
          <Label htmlFor="d-client">Client</Label>
          <ClientPicker id="d-client" value={clientId} onChange={setClientId} />
          <p className="text-xs text-muted-foreground">Or create the client from the lead first.</p>
        </div>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="d-note">Note</Label>
        <Input id="d-note" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={() => save.mutate()} disabled={save.isPending}>
          {save.isPending && <Loader2 className="animate-spin" aria-hidden />} Save
        </Button>
      </div>
    </SimpleDialogShell>
  );
}

function SimpleDialogShell({
  title,
  children,
  onClose,
}: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <DialogBody className="space-y-4">{children}</DialogBody>
      </DialogContent>
    </Dialog>
  );
}

// ── Sales orders ───────────────────────────────────────────────────────────

export function SalesOrdersPage() {
  const q = useQuery({
    queryKey: ['crm', 'orders'],
    queryFn: () => api.list<SalesOrderSummaryDto>('/crm/sales-orders?pageSize=100'),
  });
  return (
    <>
      <PageHeader
        title="Sales Orders"
        description="Client commitments. Revenue is posted only by the invoices raised from them."
      />
      <Card>
        {q.isPending ? (
          <div className="p-4">
            <Skeleton className="h-24" />
          </div>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.data.data.length === 0 ? (
          <EmptyState
            icon={<ShoppingCart className="size-5" aria-hidden />}
            title="No sales orders"
            description="Accept a quotation to create its order."
          />
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 font-medium">Order</th>
                <th className="px-4 py-2.5 text-right font-medium">Order value</th>
                <th className="px-4 py-2.5 text-right font-medium">Invoiced</th>
                <th className="hidden px-4 py-2.5 text-right font-medium md:table-cell">
                  Collected
                </th>
                <th className="px-4 py-2.5 text-right font-medium">To invoice</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {q.data.data.map((o) => (
                <tr key={o.id}>
                  <td className="px-4 py-2.5">
                    <Link
                      to={`/sales/orders/${o.id}`}
                      className="num font-medium text-primary hover:underline"
                    >
                      {o.orderNumber}
                    </Link>
                    <span className="block text-xs text-muted-foreground">
                      {o.client.name} · {formatDate(o.orderDate)}{' '}
                      {o.status !== 'OPEN' && `· ${o.status.toLowerCase()}`}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Money value={o.total} />
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Money value={o.invoiced} />
                  </td>
                  <td className="hidden px-4 py-2.5 text-right md:table-cell">
                    <Money value={o.collected} />
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Money value={o.remainingToInvoice} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}

export function SalesOrderPage() {
  const { id = '' } = useParams();
  const user = useCurrentUser();
  const canWrite =
    hasPermission(user, PERMISSIONS.CRM_WRITE) && hasPermission(user, PERMISSIONS.SALES_WRITE);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['crm', 'order', id],
    queryFn: () => api.get<SalesOrderDto>(`/crm/sales-orders/${id}`),
  });
  const invoice = useMutation({
    mutationFn: () =>
      api.post<{ invoiceId: string }>(`/crm/sales-orders/${id}/invoice`, {
        issueDate: businessToday(),
        dueDate: addDays(businessToday(), 15),
      }),
    onSuccess: (r) => {
      void qc.invalidateQueries();
      toast.success('Draft invoice created — review and issue it');
      void navigate(`/finance/invoices/${r.invoiceId}`);
    },
    onError: (e) => toast.error(errorText(e, 'Could not create the invoice')),
  });
  const status = useMutation({
    mutationFn: (st: 'OPEN' | 'CLOSED' | 'CANCELLED') =>
      api.post(`/crm/sales-orders/${id}/status`, { status: st }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['crm'] }),
    onError: (e) => toast.error(errorText(e, 'Could not update')),
  });
  if (q.isPending) return <Skeleton className="h-64" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const o = q.data;
  return (
    <>
      <PageHeader
        title={`Sales order ${o.orderNumber}`}
        description={`${o.client.name}${o.customerReference ? ` · client PO ${o.customerReference}` : ''}${o.quotationNumber ? ` · from ${o.quotationNumber}` : ''}`}
        actions={
          canWrite &&
          o.status === 'OPEN' && (
            <>
              <Button onClick={() => invoice.mutate()} disabled={invoice.isPending}>
                <FileText aria-hidden /> Create invoice draft
              </Button>
              <Button variant="ghost" onClick={() => status.mutate('CLOSED')}>
                Close order
              </Button>
              <Button variant="ghost" onClick={() => status.mutate('CANCELLED')}>
                Cancel
              </Button>
            </>
          )
        }
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <KpiTile label="Order value" value={o.total} hint="Commitment, not revenue" />
        <KpiTile label="Invoiced" value={o.invoiced} />
        <KpiTile label="Collected" value={o.collected} tone="positive" />
        <KpiTile label="Left to invoice (before GST)" value={o.remainingToInvoice} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <table className="w-full text-sm">
            <tbody className="divide-y">
              {o.lines.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-2">{l.description}</td>
                  <td className="num px-4 py-2 text-right">
                    {l.quantity} × <Money value={l.unitPrice} />
                  </td>
                  <td className="px-4 py-2 text-right">
                    <Money value={l.total} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Invoices</CardTitle>
          </CardHeader>
          <CardContent>
            {o.invoices.length === 0 ? (
              <p className="text-sm text-muted-foreground">Not invoiced yet.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {o.invoices.map((i) => (
                  <li key={i.id} className="flex justify-between gap-2">
                    <Link
                      to={`/finance/invoices/${i.id}`}
                      className="num text-primary hover:underline"
                    >
                      {i.number ?? 'Draft'}
                    </Link>
                    <span className="num text-xs">
                      {i.status.toLowerCase()} · <Money value={i.total} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}

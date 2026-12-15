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
} from '@businessos/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, MessageSquarePlus, Pencil, Plus, Target, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { BarList } from '@/components/finance/bar-list';
import { KpiTile } from '@/components/finance/kpi-tile';
import { Money } from '@/components/finance/money';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, api, toQueryString } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { SimpleDialog } from '@/features/projects/forms';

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

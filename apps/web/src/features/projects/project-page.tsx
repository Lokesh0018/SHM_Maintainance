import {
  COST_CATEGORY_LABELS,
  PERMISSIONS,
  businessToday,
  type MilestoneDto,
  type ProjectDto,
} from '@businessos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Circle,
  FileText,
  Flag,
  Pencil,
  Plus,
  Scale,
  Trash2,
  Users,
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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, api } from '@/lib/api';
import { formatDate, formatDateTime } from '@/lib/format';
import { CostPanel } from '@/features/costs/cost-panel';
import { PROJECT_STATUS_LABEL, ProjectDialog, SimpleDialog } from './forms';
import { STATUS_TONE } from './projects-page';

type Dialog =
  | { kind: 'edit' }
  | { kind: 'milestone'; milestone: MilestoneDto | null }
  | { kind: 'invoice'; milestone: MilestoneDto }
  | { kind: 'team' }
  | { kind: 'adjust' };

export function ProjectPage() {
  const { id = '' } = useParams();
  const user = useCurrentUser();
  const canWrite = hasPermission(user, PERMISSIONS.PROJECTS_WRITE);
  const canInvoice = canWrite && hasPermission(user, PERMISSIONS.SALES_POST);
  const canAdjust = canWrite && hasPermission(user, PERMISSIONS.JOURNALS_POST);
  const qc = useQueryClient();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [removing, setRemoving] = useState<{ path: string; label: string } | null>(null);
  const q = useQuery({
    queryKey: ['projects', 'detail', id],
    queryFn: () => api.get<ProjectDto>(`/projects/${id}`),
  });
  const refresh = () => qc.invalidateQueries();
  const complete = useMutation({
    mutationFn: (ms: MilestoneDto) =>
      api.post(`/projects/${id}/milestones/${ms.id}/complete`, {
        completedOn: ms.completedOn ? null : businessToday(),
      }),
    onSuccess: () => void refresh(),
    onError: (e) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: (path: string) => api.delete(path),
    onSuccess: () => {
      void refresh();
      setRemoving(null);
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
  const p = q.data;
  const f = p.figures;

  return (
    <>
      <PageHeader
        title={p.name}
        description={`${p.projectNumber} · ${p.client.name} · ${p.type.name}${p.location ? ` · ${p.location}` : ''}`}
        actions={
          canWrite && (
            <Button variant="secondary" onClick={() => setDialog({ kind: 'edit' })}>
              <Pencil aria-hidden /> Edit
            </Button>
          )
        }
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <Badge tone={STATUS_TONE[p.status]}>{PROJECT_STATUS_LABEL[p.status]}</Badge>
        {p.startDate && (
          <Badge>{`${formatDate(p.startDate)}${p.endDate ? ` – ${formatDate(p.endDate)}` : ''}`}</Badge>
        )}
      </div>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <KpiTile label="Contract value" value={f.contractValue} hint="Not posted · before GST" />
        <KpiTile label="Invoiced" value={f.invoiced} hint={`${f.invoicedTaxable} before GST`} />
        <KpiTile
          label="Collected"
          value={f.collected}
          tone="positive"
          hint={`${f.outstanding} outstanding`}
        />
        <KpiTile
          label="Recognised revenue"
          value={f.recognized}
          hint={f.deferred !== '0.00' ? `${f.deferred} deferred` : 'From invoiced milestones'}
        />
        <KpiTile
          label="Margin"
          value={f.margin}
          tone="positive"
          hint={`Cost ${f.actualCost}${f.estimatedCost ? ` of ${f.estimatedCost} est.` : ''}${f.marginPercent ? ` · ${f.marginPercent}%` : ''}`}
        />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2">
                <Flag className="size-4 text-muted-foreground" aria-hidden /> Milestones
              </CardTitle>
              {canWrite && p.status !== 'CANCELLED' && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setDialog({ kind: 'milestone', milestone: null })}
                >
                  <Plus aria-hidden /> Add milestone
                </Button>
              )}
            </CardHeader>
            {p.milestones.length === 0 ? (
              <CardContent>
                <p className="text-sm text-muted-foreground">
                  Split the contract value into milestones; each is invoiced once when due.
                </p>
              </CardContent>
            ) : (
              <ul className="divide-y border-t">
                {p.milestones.map((ms) => (
                  <li key={ms.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
                    <button
                      type="button"
                      disabled={!canWrite}
                      onClick={() => complete.mutate(ms)}
                      aria-label={ms.completedOn ? `Reopen ${ms.name}` : `Mark ${ms.name} complete`}
                      className="text-muted-foreground disabled:cursor-default"
                    >
                      {ms.completedOn ? (
                        <CheckCircle2 className="size-4 text-success" aria-hidden />
                      ) : (
                        <Circle className="size-4" aria-hidden />
                      )}
                    </button>
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">
                        {ms.seq}. {ms.name}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {ms.dueDate ? `Due ${formatDate(ms.dueDate)}` : 'No due date'}
                        {ms.completedOn && ` · completed ${formatDate(ms.completedOn)}`}
                      </span>
                    </span>
                    <Money value={ms.amount} />
                    {ms.invoice ? (
                      <Link
                        to={`/finance/invoices/${ms.invoice.id}`}
                        className="num text-xs text-primary hover:underline"
                      >
                        {ms.invoice.number} · paid {ms.invoice.paid} of {ms.invoice.total}
                      </Link>
                    ) : (
                      <span className="flex gap-1">
                        {canInvoice && (
                          <Button
                            size="sm"
                            onClick={() => setDialog({ kind: 'invoice', milestone: ms })}
                          >
                            <FileText aria-hidden /> Invoice
                          </Button>
                        )}
                        {canWrite && (
                          <>
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              aria-label={`Edit ${ms.name}`}
                              onClick={() => setDialog({ kind: 'milestone', milestone: ms })}
                            >
                              <Pencil />
                            </Button>
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              aria-label={`Remove ${ms.name}`}
                              onClick={() =>
                                setRemoving({
                                  path: `/projects/${id}/milestones/${ms.id}`,
                                  label: ms.name,
                                })
                              }
                            >
                              <Trash2 />
                            </Button>
                          </>
                        )}
                      </span>
                    )}
                  </li>
                ))}
                <li className="flex justify-between px-4 py-2 text-xs text-muted-foreground">
                  <span>Not yet scheduled in milestones</span>
                  <Money value={f.unscheduled} />
                </li>
              </ul>
            )}
          </Card>
          <CostPanel
            targetType="PROJECT"
            targetId={p.id}
            costs={p.costs}
            canWrite={canWrite}
            title="Project costs"
          />
          {p.costByCategory.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {p.costByCategory
                .map((c) => `${COST_CATEGORY_LABELS[c.category]} ${c.amount}`)
                .join(' · ')}
            </p>
          )}
        </div>
        <div className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2">
                <Users className="size-4 text-muted-foreground" aria-hidden /> Team
              </CardTitle>
              {canWrite && (
                <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'team' })}>
                  <Plus aria-hidden /> Add
                </Button>
              )}
            </CardHeader>
            <CardContent>
              {p.team.length === 0 ? (
                <p className="text-sm text-muted-foreground">No one assigned.</p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {p.team.map((t) => (
                    <li key={t.id} className="flex items-center justify-between gap-2">
                      <span>
                        {t.memberName}
                        <span className="block text-xs text-muted-foreground">
                          {t.role} · {t.allocationPercent}%
                        </span>
                      </span>
                      {canWrite && (
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`Remove ${t.memberName}`}
                          onClick={() =>
                            setRemoving({
                              path: `/projects/${id}/team/${t.id}`,
                              label: t.memberName,
                            })
                          }
                        >
                          <Trash2 />
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2">
                <Scale className="size-4 text-muted-foreground" aria-hidden /> Revenue recognition
              </CardTitle>
              {canAdjust && (
                <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'adjust' })}>
                  <Plus aria-hidden /> Adjust
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <p className="text-muted-foreground">
                Revenue is recognised when milestones are invoiced. An accountant can defer part of
                it to Deferred Revenue and release it later.
              </p>
              {p.adjustments.map((a) => (
                <div key={a.id} className="border-l-2 pl-3">
                  <p>
                    {a.type === 'DEFER' ? 'Deferred' : 'Released'} <Money value={a.amount} /> on{' '}
                    {formatDate(a.date)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {a.reason} · {a.entryNumber} · {a.createdBy ?? ''} ·{' '}
                    {formatDateTime(a.createdAt)}
                  </p>
                </div>
              ))}
            </CardContent>
          </Card>
          {p.scope && (
            <Card>
              <CardHeader>
                <CardTitle>Scope</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="whitespace-pre-line text-sm">{p.scope}</p>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {dialog?.kind === 'edit' && <ProjectDialog project={p} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'milestone' && (
        <SimpleDialog
          title={dialog.milestone ? 'Edit milestone' : 'Add milestone'}
          description={`Milestones cannot exceed the contract value (${f.unscheduled} unscheduled).`}
          fields={[
            { name: 'name', label: 'Milestone', required: true, wide: true },
            { name: 'dueDate', label: 'Due date', kind: 'date' },
            { name: 'amount', label: 'Amount (₹, before GST)', kind: 'money', required: true },
          ]}
          initial={{
            name: dialog.milestone?.name ?? '',
            dueDate: dialog.milestone?.dueDate ?? '',
            amount: dialog.milestone?.amount ?? '',
          }}
          onSubmit={async (v) => {
            await (dialog.milestone
              ? api.put(`/projects/${id}/milestones/${dialog.milestone.id}`, v)
              : api.post(`/projects/${id}/milestones`, v));
            void refresh();
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'invoice' && (
        <SimpleDialog
          title={`Invoice "${dialog.milestone.name}"`}
          description={`Issues an invoice for ${dialog.milestone.amount} plus GST to ${p.client.name}. Each milestone is invoiced once.`}
          fields={[
            { name: 'issueDate', label: 'Invoice date', kind: 'date', required: true },
            { name: 'dueDate', label: 'Due date', kind: 'date', required: true },
          ]}
          initial={{ issueDate: businessToday(), dueDate: businessToday() }}
          submitLabel="Issue invoice"
          onSubmit={async (v) => {
            await api.post(`/projects/${id}/milestones/${dialog.milestone.id}/invoice`, v);
            toast.success('Milestone invoiced');
            void refresh();
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'team' && (
        <SimpleDialog
          title="Add team member"
          fields={[
            { name: 'memberName', label: 'Name', required: true },
            { name: 'role', label: 'Role', required: true },
            { name: 'allocationPercent', label: 'Allocation %', kind: 'number', required: true },
            { name: 'fromDate', label: 'From', kind: 'date' },
            { name: 'toDate', label: 'To', kind: 'date' },
          ]}
          initial={{ memberName: '', role: '', allocationPercent: '100', fromDate: '', toDate: '' }}
          onSubmit={async (v) => {
            await api.post(`/projects/${id}/team`, v);
            void refresh();
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'adjust' && (
        <SimpleDialog
          title="Revenue recognition adjustment"
          description={`Posts a journal between Industrial revenue and Deferred Revenue. Recognised now: ${f.recognized}; deferred: ${f.deferred}.`}
          fields={[
            {
              name: 'type',
              label: 'Adjustment',
              kind: 'select',
              required: true,
              options: [
                { value: 'DEFER', label: 'Defer (move revenue to Deferred Revenue)' },
                { value: 'RELEASE', label: 'Release (recognise deferred revenue)' },
              ],
              wide: true,
            },
            { name: 'date', label: 'Date', kind: 'date', required: true },
            { name: 'amount', label: 'Amount (₹)', kind: 'money', required: true },
            {
              name: 'reason',
              label: 'Reason (accountant review)',
              kind: 'textarea',
              required: true,
              wide: true,
            },
          ]}
          initial={{ type: 'DEFER', date: businessToday(), amount: '', reason: '' }}
          submitLabel="Post adjustment"
          onSubmit={async (v) => {
            await api.post(`/projects/${id}/revenue-adjustments`, v);
            toast.success('Adjustment posted');
            void refresh();
          }}
          onClose={() => setDialog(null)}
        />
      )}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Remove ${removing?.label ?? ''}?`}
        description="Only items that are not invoiced can be removed."
        confirmLabel="Remove"
        tone="danger"
        pending={remove.isPending}
        error={remove.error instanceof ApiError ? remove.error.message : null}
        onConfirm={() => removing && remove.mutate(removing.path)}
      />
    </>
  );
}

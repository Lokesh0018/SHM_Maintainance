import {
  PERMISSIONS,
  PROJECT_STATUSES,
  type ProjectStatus,
  type ProjectSummaryDto,
  type ProjectTypeDto,
} from '@businessos/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Factory,
  Plus,
  Search,
  Settings2,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { Money } from '@/components/finance/money';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { api, toQueryString } from '@/lib/api';
import { downloadCsv, toCsv } from '@/lib/csv';
import { PROJECT_STATUS_LABEL, ProjectDialog } from './forms';

export const STATUS_TONE: Record<ProjectStatus, 'success' | 'info' | 'warning' | 'neutral'> = {
  PLANNED: 'info',
  ACTIVE: 'success',
  ON_HOLD: 'warning',
  COMPLETED: 'neutral',
  CANCELLED: 'neutral',
};

function TypesDialog({ onClose, canWrite }: { onClose: () => void; canWrite: boolean }) {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const q = useQuery({
    queryKey: ['projects', 'types'],
    queryFn: () => api.get<ProjectTypeDto[]>('/project-types'),
  });
  const add = useMutation({
    mutationFn: () => api.post('/project-types', { name, isActive: true }),
    onSuccess: () => {
      setName('');
      void qc.invalidateQueries({ queryKey: ['projects', 'types'] });
    },
    onError: (e) => toast.error(e.message),
  });
  const toggle = useMutation({
    mutationFn: (t: ProjectTypeDto) =>
      api.put(`/project-types/${t.id}`, { name: t.name, isActive: !t.isActive }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['projects', 'types'] }),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Project types</DialogTitle>
          <DialogDescription>Retired types stay on existing projects.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <ul className="divide-y rounded-md border text-sm">
            {q.data?.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-2 px-3 py-2">
                <span className={t.isActive ? '' : 'text-muted-foreground line-through'}>
                  {t.name}
                  <span className="ml-2 text-xs text-muted-foreground">{t.projectCount}</span>
                </span>
                {canWrite && (
                  <Button size="sm" variant="ghost" onClick={() => toggle.mutate(t)}>
                    {t.isActive ? 'Retire' : 'Restore'}
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {canWrite && (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (name.trim()) add.mutate();
              }}
            >
              <Input
                aria-label="New project type"
                placeholder="New type"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <Button type="submit" variant="secondary" disabled={!name.trim() || add.isPending}>
                Add
              </Button>
            </form>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

export function ProjectsPage() {
  const user = useCurrentUser();
  const canWrite = hasPermission(user, PERMISSIONS.PROJECTS_WRITE);
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<ProjectStatus | ''>('');
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const [types, setTypes] = useState(false);
  const q = useQuery({
    queryKey: ['projects', 'list', page, status, search],
    queryFn: () =>
      api.list<ProjectSummaryDto>(
        `/projects${toQueryString({ page, pageSize: 25, status, q: search })}`,
      ),
    placeholderData: keepPreviousData,
  });
  const total = q.data?.meta?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / 25));
  const exportCsv = () => {
    const rows = q.data?.data ?? [];
    downloadCsv(
      `projects-profitability-${new Date().toISOString().slice(0, 10)}.csv`,
      toCsv(
        [
          'Project',
          'Name',
          'Client',
          'Type',
          'Status',
          'Contract value',
          'Invoiced (incl. GST)',
          'Collected',
          'Outstanding',
          'Recognised revenue',
          'Deferred',
          'Estimated cost',
          'Actual cost',
          'Margin',
          'Margin %',
        ],
        rows.map((p) => [
          p.projectNumber,
          p.name,
          p.client.name,
          p.type.name,
          p.status,
          p.figures.contractValue,
          p.figures.invoiced,
          p.figures.collected,
          p.figures.outstanding,
          p.figures.recognized,
          p.figures.deferred,
          p.figures.estimatedCost,
          p.figures.actualCost,
          p.figures.margin,
          p.figures.marginPercent,
        ]),
      ),
    );
  };
  return (
    <>
      <PageHeader
        title="Projects"
        description="Industrial and AI CCTV projects. Contract, invoiced, collected, recognised and cost are separate figures."
        actions={
          <>
            <Button variant="ghost" onClick={() => setTypes(true)}>
              <Settings2 aria-hidden /> Types
            </Button>
            <Button variant="secondary" onClick={exportCsv} disabled={!q.data?.data.length}>
              <Download aria-hidden /> Export CSV
            </Button>
            {canWrite && (
              <Button onClick={() => setCreating(true)}>
                <Plus aria-hidden /> New project
              </Button>
            )}
          </>
        }
      />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
          <div className="relative w-full sm:w-72">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              aria-label="Search projects"
              placeholder="Number, name or client"
              className="pl-8"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Status">
            {(['', ...PROJECT_STATUSES] as const).map((s) => (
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
                {s ? PROJECT_STATUS_LABEL[s] : 'All'}
              </Button>
            ))}
          </div>
        </div>
        {q.isPending ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.data.data.length === 0 ? (
          <EmptyState
            icon={<Factory className="size-5" aria-hidden />}
            title={search || status ? 'No projects match' : 'No projects yet'}
            description="Create a project, add milestones that add up to the contract value, then invoice them as work is delivered."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Project</th>
                    <th className="px-4 py-2.5 text-right font-medium">Contract</th>
                    <th className="hidden px-4 py-2.5 text-right font-medium md:table-cell">
                      Invoiced
                    </th>
                    <th className="hidden px-4 py-2.5 text-right font-medium lg:table-cell">
                      Collected
                    </th>
                    <th className="px-4 py-2.5 text-right font-medium">Recognised</th>
                    <th className="hidden px-4 py-2.5 text-right font-medium lg:table-cell">
                      Cost
                    </th>
                    <th className="px-4 py-2.5 text-right font-medium">Margin</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {q.data.data.map((p) => (
                    <tr key={p.id} className="hover:bg-muted/30">
                      <td className="px-4 py-2.5">
                        <Link
                          to={`/projects/${p.id}`}
                          className="font-medium text-primary hover:underline"
                        >
                          {p.name}
                        </Link>
                        <span className="block text-xs text-muted-foreground">
                          <span className="num">{p.projectNumber}</span> · {p.client.name} ·{' '}
                          {p.type.name}
                        </span>
                        <Badge tone={STATUS_TONE[p.status]} className="mt-1">
                          {PROJECT_STATUS_LABEL[p.status]}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <Money value={p.figures.contractValue} />
                      </td>
                      <td className="hidden px-4 py-2.5 text-right md:table-cell">
                        <Money value={p.figures.invoiced} />
                      </td>
                      <td className="hidden px-4 py-2.5 text-right lg:table-cell">
                        <Money value={p.figures.collected} />
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <Money value={p.figures.recognized} />
                      </td>
                      <td className="hidden px-4 py-2.5 text-right lg:table-cell">
                        <Money value={p.figures.actualCost} />
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <Money
                          value={p.figures.margin}
                          className={p.figures.margin.startsWith('-') ? 'text-danger' : ''}
                        />
                        {p.figures.marginPercent && (
                          <span className="num block text-xs text-muted-foreground">
                            {p.figures.marginPercent}%
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
      {creating && (
        <ProjectDialog
          project={null}
          onClose={() => setCreating(false)}
          onSaved={(p) => void navigate(`/projects/${p.id}`)}
        />
      )}
      {types && <TypesDialog canWrite={canWrite} onClose={() => setTypes(false)} />}
    </>
  );
}

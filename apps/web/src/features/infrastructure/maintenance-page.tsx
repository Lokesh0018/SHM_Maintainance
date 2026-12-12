import { PERMISSIONS, type MaintenanceLogDto, type WebsiteSummaryDto } from '@businessos/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Pencil, Trash2, Wrench } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api, toQueryString } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { CATEGORY_OPTIONS } from './common';
import { MaintenanceDialog } from './forms';

export function MaintenancePage() {
  const user = useCurrentUser();
  const canWrite = hasPermission(user, PERMISSIONS.INFRA_WRITE);
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [category, setCategory] = useState('');
  const [dialog, setDialog] = useState<Record<string, unknown> | 'new' | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ['infra', 'logs', 'all', page, category],
    queryFn: () =>
      api.list<MaintenanceLogDto>(
        `/infrastructure/maintenance-logs${toQueryString({ page, pageSize: 25, category })}`,
      ),
    placeholderData: keepPreviousData,
  });
  const sites = useQuery({
    queryKey: ['infra', 'website-options'],
    queryFn: () => api.get<WebsiteSummaryDto[]>('/infrastructure/websites?pageSize=100'),
  });
  const del = useMutation({
    mutationFn: (id: string) => api.delete<undefined>(`/infrastructure/maintenance-logs/${id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['infra'] });
      setDeleting(null);
    },
  });
  const total = q.data?.meta?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / 25));
  return (
    <>
      <PageHeader
        title="Maintenance Logs"
        description="Service history across all websites."
        actions={
          canWrite && (
            <Button onClick={() => setDialog('new')}>
              <Wrench aria-hidden /> Log work
            </Button>
          )
        }
      />
      <Card>
        <div className="flex flex-wrap gap-1 border-b px-4 py-3" role="group" aria-label="Category">
          {[{ value: '', label: 'All' }, ...CATEGORY_OPTIONS].map((c) => (
            <Button
              key={c.value || 'all'}
              size="sm"
              variant={category === c.value ? 'secondary' : 'ghost'}
              aria-pressed={category === c.value}
              onClick={() => {
                setCategory(c.value);
                setPage(1);
              }}
            >
              {c.label}
            </Button>
          ))}
        </div>
        {q.isPending ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.data.data.length === 0 ? (
          <EmptyState
            icon={<Wrench className="size-5" aria-hidden />}
            title="No maintenance logged"
          />
        ) : (
          <>
            <ul className="divide-y">
              {q.data.data.map((l) => (
                <li key={l.id} className="flex gap-3 px-4 py-3 text-sm">
                  <span className="num w-24 shrink-0 text-muted-foreground">
                    {formatDate(l.performedOn)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{l.summary}</span>{' '}
                    <Badge className="ml-1">{l.category.toLowerCase()}</Badge>
                    <span className="block text-xs text-muted-foreground">
                      <Link
                        to={`/infrastructure/websites/${l.websiteId}`}
                        className="hover:underline"
                      >
                        {l.websiteName}
                      </Link>
                      {l.performedBy && ` · ${l.performedBy}`}
                      {l.durationMinutes !== null && ` · ${l.durationMinutes} min`}
                    </span>
                    {l.details && (
                      <span className="block whitespace-pre-line text-muted-foreground">
                        {l.details}
                      </span>
                    )}
                  </span>
                  {canWrite && (
                    <span className="flex gap-1">
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label="Edit entry"
                        onClick={() => setDialog(l as unknown as Record<string, unknown>)}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label="Delete entry"
                        onClick={() => setDeleting(l.id)}
                      >
                        <Trash2 />
                      </Button>
                    </span>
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
      {dialog && (
        <MaintenanceDialog
          websites={(sites.data ?? []).map((w) => ({ id: w.id, name: w.name }))}
          log={dialog === 'new' ? null : dialog}
          onClose={() => setDialog(null)}
        />
      )}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this entry?"
        description="Removed from the history; the deletion is audited."
        confirmLabel="Delete"
        tone="danger"
        pending={del.isPending}
        onConfirm={() => deleting && del.mutate(deleting)}
      />
    </>
  );
}

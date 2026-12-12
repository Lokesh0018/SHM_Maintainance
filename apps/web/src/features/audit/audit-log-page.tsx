import type { AuditLogEntry } from '@businessos/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ScrollText } from 'lucide-react';
import { Fragment, useState } from 'react';
import { useSearchParams } from 'react-router';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { api, toQueryString } from '@/lib/api';
import { formatDateTime } from '@/lib/format';

const PAGE_SIZE = 25;
const CATEGORIES = [
  { value: '', label: 'All activity' },
  { value: 'auth.', label: 'Sign-in & security' },
  { value: 'settings.', label: 'Settings changes' },
  { value: 'user.', label: 'Users' },
];

function actionTone(action: string): 'danger' | 'warning' | 'info' | 'neutral' {
  if (/failed|disabled/.test(action)) return 'danger';
  if (/password|mfa/.test(action)) return 'warning';
  if (action.startsWith('settings.')) return 'info';
  return 'neutral';
}

export function AuditLogPage() {
  // Filter and page live in the URL, so they survive reloads and can be shared.
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const action = params.get('action') ?? '';
  const [expanded, setExpanded] = useState<string | null>(null);

  const q = useQuery({
    queryKey: ['audit-logs', { page, action }],
    queryFn: () =>
      api.list<AuditLogEntry>(`/audit-logs${toQueryString({ page, pageSize: PAGE_SIZE, action })}`),
    placeholderData: keepPreviousData,
  });

  const update = (next: { page?: number; action?: string }) => {
    const p = new URLSearchParams(params);
    if (next.action !== undefined) {
      if (next.action) p.set('action', next.action);
      else p.delete('action');
      p.delete('page');
    }
    if (next.page !== undefined) {
      if (next.page > 1) p.set('page', String(next.page));
      else p.delete('page');
    }
    setParams(p);
  };

  const total = q.data?.meta?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <>
      <PageHeader
        title="Audit Logs"
        description="Every sign-in, security change and settings change. Entries cannot be edited or deleted."
      />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
          <Label htmlFor="audit-category" className="text-muted-foreground">
            Show
          </Label>
          <select
            id="audit-category"
            value={action}
            onChange={(e) => update({ action: e.target.value })}
            className="h-8 rounded-md border border-input bg-surface-raised px-2 text-sm"
          >
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
          {q.data && (
            <span className="ml-auto text-xs text-muted-foreground num">
              {total.toLocaleString('en-IN')} {total === 1 ? 'entry' : 'entries'}
            </span>
          )}
        </div>

        {q.isPending ? (
          <div className="space-y-2 p-4" role="status" aria-label="Loading audit log">
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className="h-9 w-full" />
            ))}
          </div>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.data.data.length === 0 ? (
          <EmptyState
            icon={<ScrollText className="size-5" aria-hidden />}
            title="No matching activity"
            description="Try a different filter."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-surface text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      Time (IST)
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      Action
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      Actor
                    </th>
                    <th scope="col" className="hidden px-4 py-2.5 font-medium md:table-cell">
                      Entity
                    </th>
                    <th scope="col" className="hidden px-4 py-2.5 font-medium lg:table-cell">
                      IP address
                    </th>
                    <th scope="col" className="w-10 px-2 py-2.5">
                      <span className="sr-only">Details</span>
                    </th>
                  </tr>
                </thead>
                <tbody className={q.isPlaceholderData ? 'opacity-60' : undefined}>
                  {q.data.data.map((e) => {
                    const open = expanded === e.id;
                    return (
                      <Fragment key={e.id}>
                        <tr className="border-t hover:bg-surface/70">
                          <td className="num whitespace-nowrap px-4 py-2.5 text-muted-foreground">
                            {formatDateTime(e.createdAt)}
                          </td>
                          <td className="px-4 py-2.5">
                            <Badge tone={actionTone(e.action)} className="font-mono">
                              {e.action}
                            </Badge>
                          </td>
                          <td className="px-4 py-2.5">
                            {e.actor ? (
                              e.actor.name
                            ) : (
                              <span className="text-muted-foreground">System</span>
                            )}
                          </td>
                          <td className="hidden px-4 py-2.5 text-muted-foreground md:table-cell">
                            {e.entityType ?? '—'}
                          </td>
                          <td className="num hidden px-4 py-2.5 font-mono text-xs text-muted-foreground lg:table-cell">
                            {e.ip ?? '—'}
                          </td>
                          <td className="px-2 py-1.5">
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-expanded={open}
                              aria-label={open ? 'Hide details' : 'Show details'}
                              onClick={() => setExpanded(open ? null : e.id)}
                            >
                              {open ? <ChevronUp /> : <ChevronDown />}
                            </Button>
                          </td>
                        </tr>
                        {open && (
                          <tr className="border-t bg-surface/60">
                            <td colSpan={6} className="px-4 py-3">
                              <AuditDetail entry={e} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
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
                  onClick={() => update({ page: page - 1 })}
                >
                  <ChevronLeft aria-hidden /> Previous
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={page >= pageCount}
                  onClick={() => update({ page: page + 1 })}
                >
                  Next <ChevronRight aria-hidden />
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>
    </>
  );
}

function AuditDetail({ entry }: { entry: AuditLogEntry }) {
  const blocks: [string, unknown][] = [
    ['Before', entry.before],
    ['After', entry.after],
    ['Details', entry.metadata],
  ];
  return (
    <div className="grid gap-3 text-xs">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt className="text-muted-foreground">Actor</dt>
        <dd>{entry.actor ? `${entry.actor.name} <${entry.actor.email}>` : 'System'}</dd>
        <dt className="text-muted-foreground">Entity</dt>
        <dd className="font-mono">
          {entry.entityType ? `${entry.entityType} ${entry.entityId ?? ''}` : '—'}
        </dd>
        <dt className="text-muted-foreground">Request ID</dt>
        <dd className="font-mono">{entry.requestId ?? '—'}</dd>
        <dt className="text-muted-foreground">User agent</dt>
        <dd className="break-all">{entry.userAgent ?? '—'}</dd>
      </dl>
      <div className="grid gap-3 md:grid-cols-2">
        {blocks
          .filter(([, v]) => v !== null && v !== undefined)
          .map(([label, v]) => (
            <div key={label}>
              <p className="mb-1 font-medium">{label}</p>
              <pre className="max-h-64 overflow-auto rounded-md border bg-surface-raised p-2 font-mono">
                {JSON.stringify(v, null, 2)}
              </pre>
            </div>
          ))}
      </div>
    </div>
  );
}

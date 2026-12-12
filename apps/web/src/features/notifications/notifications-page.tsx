import type { NotificationDto } from '@businessos/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck, ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { SeverityIcon } from '@/app/shell/notification-bell';
import { PageHeader } from '@/components/page-header';
import { EmptyState, ErrorState } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api, toQueryString } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';

export function NotificationsPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [unread, setUnread] = useState(false);
  const q = useQuery({
    queryKey: ['notifications', 'page', page, unread],
    queryFn: () =>
      api.list<NotificationDto>(
        `/notifications${toQueryString({ page, pageSize: 25, unread: unread ? 'true' : '' })}`,
      ),
    placeholderData: keepPreviousData,
  });
  const markAll = useMutation({
    mutationFn: () => api.post('/notifications/read-all'),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
  const markOne = useMutation({
    mutationFn: (id: string) => api.post(`/notifications/${id}/read`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
  const total = q.data?.meta?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / 25));
  return (
    <>
      <PageHeader
        title="Notifications"
        description="Expiry reminders and other alerts. Each reminder is raised once per reminder window."
        actions={
          <Button variant="secondary" onClick={() => markAll.mutate()}>
            <CheckCheck aria-hidden /> Mark all read
          </Button>
        }
      />
      <Card>
        <div className="flex gap-1 border-b px-4 py-3" role="group" aria-label="Filter">
          <Button
            size="sm"
            variant={!unread ? 'secondary' : 'ghost'}
            aria-pressed={!unread}
            onClick={() => {
              setUnread(false);
              setPage(1);
            }}
          >
            All
          </Button>
          <Button
            size="sm"
            variant={unread ? 'secondary' : 'ghost'}
            aria-pressed={unread}
            onClick={() => {
              setUnread(true);
              setPage(1);
            }}
          >
            Unread
          </Button>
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
            icon={<Bell className="size-5" aria-hidden />}
            title={unread ? 'No unread notifications' : 'No notifications yet'}
          />
        ) : (
          <>
            <ul className="divide-y">
              {q.data.data.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    className={cn(
                      'flex w-full gap-3 px-4 py-3 text-left hover:bg-surface',
                      !n.readAt && 'bg-primary-soft/40',
                    )}
                    onClick={() => {
                      if (!n.readAt) markOne.mutate(n.id);
                      if (n.linkPath) void navigate(n.linkPath);
                    }}
                  >
                    <SeverityIcon severity={n.severity} />
                    <span className="min-w-0 flex-1">
                      <span className={cn('block text-sm', !n.readAt && 'font-semibold')}>
                        {n.title}
                      </span>
                      {n.body && (
                        <span className="block text-xs text-muted-foreground">{n.body}</span>
                      )}
                    </span>
                    <span className="num shrink-0 text-xs text-muted-foreground">
                      {formatDateTime(n.createdAt)}
                    </span>
                  </button>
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
    </>
  );
}

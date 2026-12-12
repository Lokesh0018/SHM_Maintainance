import { PERMISSIONS, type NotificationDto } from '@businessos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Bell, CheckCheck, Info } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { hasPermission, useCurrentUser } from '../auth';

export function SeverityIcon({ severity }: { severity: NotificationDto['severity'] }) {
  if (severity === 'CRITICAL')
    return <AlertTriangle className="size-4 shrink-0 text-danger" aria-label="Critical" />;
  if (severity === 'WARNING')
    return <AlertTriangle className="size-4 shrink-0 text-warning" aria-label="Warning" />;
  return <Info className="size-4 shrink-0 text-info" aria-label="Information" />;
}

/** Header notification centre: unread count, latest items, mark read. Polls every minute. */
export function NotificationBell() {
  const user = useCurrentUser();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const enabled = hasPermission(user, PERMISSIONS.NOTIFICATIONS_READ);
  const count = useQuery({
    queryKey: ['notifications', 'count'],
    queryFn: () => api.get<{ count: number }>('/notifications/unread-count'),
    refetchInterval: 60_000,
    enabled,
  });
  const list = useQuery({
    queryKey: ['notifications', 'latest'],
    queryFn: () => api.get<NotificationDto[]>('/notifications?pageSize=8'),
    enabled: enabled && open,
  });
  const markAll = useMutation({
    mutationFn: () => api.post('/notifications/read-all'),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
  const markOne = useMutation({
    mutationFn: (id: string) => api.post(`/notifications/${id}/read`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['notifications'] }),
  });

  if (!enabled) return null;
  const unread = count.data?.count ?? 0;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="relative"
          aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
        >
          <Bell />
          {unread > 0 && (
            <span
              className="num absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-semibold text-white"
              aria-hidden
            >
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(380px,calc(100vw-2rem))]">
        <div className="flex items-center justify-between border-b px-4 py-2.5">
          <p className="text-sm font-semibold">Notifications</p>
          <Button
            variant="ghost"
            size="sm"
            disabled={unread === 0 || markAll.isPending}
            onClick={() => markAll.mutate()}
          >
            <CheckCheck aria-hidden /> Mark all read
          </Button>
        </div>
        <ul className="max-h-96 divide-y overflow-y-auto">
          {list.isPending && (
            <li className="px-4 py-6 text-center text-sm text-muted-foreground">Loading…</li>
          )}
          {list.data?.length === 0 && (
            <li className="px-4 py-6 text-center text-sm text-muted-foreground">
              You're all caught up.
            </li>
          )}
          {list.data?.map((n) => (
            <li key={n.id}>
              <button
                type="button"
                className={cn(
                  'flex w-full gap-3 px-4 py-3 text-left hover:bg-surface',
                  !n.readAt && 'bg-primary-soft/40',
                )}
                onClick={() => {
                  if (!n.readAt) markOne.mutate(n.id);
                  setOpen(false);
                  if (n.linkPath) void navigate(n.linkPath);
                }}
              >
                <SeverityIcon severity={n.severity} />
                <span className="min-w-0 flex-1">
                  <span className={cn('block text-sm', !n.readAt && 'font-semibold')}>
                    {n.title}
                  </span>
                  {n.body && (
                    <span className="block truncate text-xs text-muted-foreground">{n.body}</span>
                  )}
                  <span className="block text-[11px] text-muted-foreground">
                    {formatDateTime(n.createdAt)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <div className="border-t px-4 py-2 text-center">
          <Link
            to="/notifications"
            className="text-sm font-medium text-primary hover:underline"
            onClick={() => setOpen(false)}
          >
            View all
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}

import { PERMISSIONS } from '@businessos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Play, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ApiError, api } from '@/lib/api';

export function RemindersSettingsPage() {
  const user = useCurrentUser();
  const canWrite = hasPermission(user, PERMISSIONS.INFRA_WRITE);
  const qc = useQueryClient();
  const settings = useQuery({
    queryKey: ['infra', 'reminder-settings'],
    queryFn: () => api.get<{ days: number[] }>('/infrastructure/reminder-settings'),
  });
  const [draft, setDraft] = useState<number[] | null>(null);
  const [newDay, setNewDay] = useState('');
  const days = draft ?? settings.data?.days ?? [];

  const save = useMutation({
    mutationFn: () => api.put<{ days: number[] }>('/infrastructure/reminder-settings', { days }),
    onSuccess: (r) => {
      qc.setQueryData(['infra', 'reminder-settings'], r);
      setDraft(null);
      toast.success('Reminder windows saved');
    },
    onError: (e) =>
      toast.error(
        e instanceof ApiError
          ? [e.message, ...e.fieldIssues.map((i) => i.message)].join(' ')
          : 'Could not save',
      ),
  });
  const run = useMutation({
    mutationFn: () =>
      api.post<{ created: number; checked: number }>('/infrastructure/reminders/run'),
    onSuccess: (r) => {
      void qc.invalidateQueries();
      toast.success(
        `Checked ${r.checked} items; ${r.created} new reminder${r.created === 1 ? '' : 's'}`,
      );
    },
  });

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Expiry reminder windows</CardTitle>
            <CardDescription>
              Days before expiry when a reminder is raised for domains, hosting, SSL and servers.
              Each window fires once per expiry date.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <ul className="flex flex-wrap gap-2" aria-label="Reminder windows">
            {[...days]
              .sort((a, b) => b - a)
              .map((d) => (
                <li key={d}>
                  <Badge tone="info" className="py-1 text-sm">
                    {d} days
                    {canWrite && (
                      <button
                        type="button"
                        aria-label={`Remove ${d}-day reminder`}
                        className="ml-1 rounded hover:bg-info/10"
                        onClick={() => setDraft(days.filter((x) => x !== d))}
                      >
                        <X className="size-3" />
                      </button>
                    )}
                  </Badge>
                </li>
              ))}
          </ul>
          {canWrite && (
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const n = Number(newDay);
                if (Number.isInteger(n) && n >= 1 && n <= 365 && !days.includes(n)) {
                  setDraft([...days, n]);
                  setNewDay('');
                }
              }}
            >
              <Input
                aria-label="Days before expiry"
                inputMode="numeric"
                className="w-32"
                placeholder="e.g. 60"
                value={newDay}
                onChange={(e) => setNewDay(e.target.value)}
              />
              <Button type="submit" size="sm" variant="secondary">
                <Plus aria-hidden /> Add window
              </Button>
            </form>
          )}
        </CardContent>
        {canWrite && (
          <CardFooter>
            <Button variant="secondary" disabled={draft === null} onClick={() => setDraft(null)}>
              Discard
            </Button>
            <Button
              disabled={draft === null || days.length === 0 || save.isPending}
              onClick={() => save.mutate()}
            >
              {save.isPending && <Loader2 className="animate-spin" aria-hidden />} Save windows
            </Button>
          </CardFooter>
        )}
      </Card>
      {canWrite && (
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Run reminders now</CardTitle>
              <CardDescription>
                Reminders and SSL checks also run automatically every hour. Running them again never
                creates duplicate reminders.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <Button
              variant="secondary"
              disabled={run.isPending}
              onClick={() => run.mutate()}
              className="cursor-pointer"
            >
              {run.isPending ? (
                <Loader2 className="animate-spin" aria-hidden />
              ) : (
                <Play aria-hidden />
              )}
              Check expiry dates now
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

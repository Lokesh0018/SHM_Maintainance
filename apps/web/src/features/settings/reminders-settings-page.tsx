import { PERMISSIONS, type JobRunDto } from '@businessos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, CircleAlert, Loader2, Play, Plus, X } from 'lucide-react';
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
import { formatDateTime } from '@/lib/format';

export function RemindersSettingsPage() {
  const user = useCurrentUser();
  const canWrite = hasPermission(user, PERMISSIONS.INFRA_WRITE);
  const canSeeJobs = hasPermission(user, PERMISSIONS.SYSTEM_STATUS_READ);
  const qc = useQueryClient();
  const settings = useQuery({
    queryKey: ['infra', 'reminder-settings'],
    queryFn: () => api.get<{ days: number[] }>('/infrastructure/reminder-settings'),
  });
  const jobs = useQuery({
    queryKey: ['system', 'jobs'],
    queryFn: () => api.get<JobRunDto[]>('/system/jobs'),
    enabled: canSeeJobs,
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
      {canSeeJobs && (
        <Card>
          <CardHeader className="items-center">
            <div>
              <CardTitle>Background jobs</CardTitle>
              <CardDescription>
                The worker runs scheduled jobs every hour. Jobs are safe to rerun.
              </CardDescription>
            </div>
            {canWrite && (
              <Button
                size="sm"
                variant="secondary"
                disabled={run.isPending}
                onClick={() => run.mutate()}
              >
                {run.isPending ? (
                  <Loader2 className="animate-spin" aria-hidden />
                ) : (
                  <Play aria-hidden />
                )}{' '}
                Run reminders now
              </Button>
            )}
          </CardHeader>
          {(jobs.data?.length ?? 0) === 0 ? (
            <CardContent>
              <p className="text-sm text-muted-foreground">
                No runs yet. Start the worker with{' '}
                <code className="rounded bg-muted px-1">pnpm dev</code>.
              </p>
            </CardContent>
          ) : (
            <ul className="max-h-96 divide-y overflow-y-auto text-sm">
              {jobs.data?.map((j) => (
                <li key={j.id} className="flex items-start gap-3 px-5 py-2.5">
                  {j.status === 'SUCCEEDED' ? (
                    <CheckCircle2 className="mt-0.5 size-4 text-success" aria-label="Succeeded" />
                  ) : j.status === 'FAILED' ? (
                    <CircleAlert className="mt-0.5 size-4 text-danger" aria-label="Failed" />
                  ) : (
                    <Loader2 className="mt-0.5 size-4 animate-spin" aria-label="Running" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block font-mono text-xs">{j.jobName}</span>
                    <span className="block text-xs text-muted-foreground">
                      {formatDateTime(j.startedAt)}
                      {j.error && ` · ${j.error}`}
                    </span>
                  </span>
                  {j.summary !== null &&
                    typeof j.summary === 'object' &&
                    'created' in j.summary && (
                      <span className="num text-xs text-muted-foreground">
                        {String((j.summary as { created: number }).created)} new
                      </span>
                    )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}

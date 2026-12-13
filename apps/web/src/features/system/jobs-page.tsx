import { PERMISSIONS, type JobStatusDto } from '@businessos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Clock, Loader2, Play } from 'lucide-react';
import { toast } from 'sonner';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { PageHeader } from '@/components/page-header';
import { ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';

function RunButton({ job }: { job: JobStatusDto }) {
  const qc = useQueryClient();
  const run = useMutation({
    mutationFn: () => api.post(`/system/jobs/${job.name}/run`),
    onSuccess: () => {
      void qc.invalidateQueries();
      toast.success(`${job.label} finished`);
    },
    onError: (e) => {
      void qc.invalidateQueries({ queryKey: ['system', 'jobs'] });
      toast.error(e instanceof ApiError ? e.message : `${job.label} failed`);
    },
  });
  return (
    <Button size="sm" variant="secondary" onClick={() => run.mutate()} disabled={run.isPending}>
      {run.isPending ? <Loader2 className="animate-spin" aria-hidden /> : <Play aria-hidden />} Run
      now
    </Button>
  );
}

export function JobsPage() {
  const user = useCurrentUser();
  const canRun = hasPermission(user, PERMISSIONS.SETTINGS_WRITE);
  const q = useQuery({
    queryKey: ['system', 'jobs', 'status'],
    queryFn: () => api.get<JobStatusDto[]>('/system/jobs/status'),
    refetchInterval: 30_000,
  });
  return (
    <>
      <PageHeader
        title="Background Jobs"
        description="The worker runs these hourly. Every job is safe to run again: it never duplicates notifications, emails or postings."
      />
      <Card>
        {q.isPending ? (
          <div className="p-4">
            <Skeleton className="h-40" />
          </div>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : (
          <ul className="divide-y">
            {q.data.map((j) => {
              const st = j.lastRun?.status;
              return (
                <li key={j.name} className="flex flex-wrap items-start gap-3 px-4 py-3 text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{j.label}</span>{' '}
                    {st === 'SUCCEEDED' ? (
                      <Badge tone="success">
                        <CheckCircle2 aria-hidden /> OK
                      </Badge>
                    ) : st === 'FAILED' ? (
                      <Badge tone="danger">
                        <AlertTriangle aria-hidden /> Failed
                      </Badge>
                    ) : st === 'RUNNING' ? (
                      <Badge tone="info">
                        <Clock aria-hidden /> Running
                      </Badge>
                    ) : (
                      <Badge>Never run</Badge>
                    )}
                    <span className="block text-xs text-muted-foreground">{j.description}</span>
                    <span className="block text-xs text-muted-foreground">
                      {j.lastRun
                        ? `Last run ${formatDateTime(j.lastRun.startedAt)} (${j.lastRun.trigger.toLowerCase()})`
                        : 'No runs yet'}
                      {j.lastSuccessAt &&
                        st !== 'SUCCEEDED' &&
                        ` · last success ${formatDateTime(j.lastSuccessAt)}`}{' '}
                      · {j.runs7d} runs, {j.failures7d} failed in 7 days
                    </span>
                    {st === 'FAILED' && j.lastRun?.error && (
                      <span className="block text-xs text-danger">{j.lastRun.error}</span>
                    )}
                  </span>
                  {canRun && j.canRunNow && <RunButton job={j} />}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}

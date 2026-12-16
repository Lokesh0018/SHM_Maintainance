import { PERMISSIONS, EMAIL_MIN_SEVERITIES, type EmailOverviewDto } from '@businessos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Mail, RotateCcw, Send } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { ErrorState } from '@/components/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, api } from '@/lib/api';

const selectClass =
  'h-10 w-full cursor-pointer rounded-full border border-input bg-white/90 px-4 text-sm';

function Form({ o, canWrite }: { o: EmailOverviewDto; canWrite: boolean }) {
  const qc = useQueryClient();
  const [enabled, setEnabled] = useState(o.settings.enabled);
  const [recipients, setRecipients] = useState(o.settings.recipients.join(', '));
  const [minSeverity, setMin] = useState(o.settings.minSeverity);
  const list = recipients
    .split(/[,\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  const err = (e: unknown, f: string) =>
    e instanceof ApiError ? (e.fieldIssues[0]?.message ?? e.message) : f;
  const save = useMutation({
    mutationFn: () => api.put('/settings/email', { enabled, recipients: list, minSeverity }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['settings', 'email'] });
      toast.success('Email settings saved');
    },
    onError: (e) => toast.error(err(e, 'Could not save')),
  });
  const test = useMutation({
    mutationFn: () => api.post('/settings/email/test', { to: list }),
    onSuccess: () => toast.success('Test email sent'),
    onError: (e) => toast.error(err(e, 'Could not send')),
  });
  const retry = useMutation({
    mutationFn: () => api.post<{ queued: number }>('/settings/email/retry-failed'),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['settings', 'email'] });
      toast.success(`${String(r.queued)} email(s) queued again`);
    },
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Mail className="size-4 text-muted-foreground" aria-hidden /> Email notifications
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {!o.smtpConfigured && (
          <Alert tone="warning">
            <span>
              SMTP is not configured on the server. Set SMTP_HOST, SMTP_USER, SMTP_PASSWORD and
              EMAIL_FROM in the API environment and restart the API and worker. Until then alerts
              stay in the notification centre only.
            </span>
          </Alert>
        )}
        <div className="flex flex-wrap gap-2">
          <Badge tone={o.smtpConfigured ? 'success' : 'warning'}>
            {o.smtpConfigured ? `Sending as ${o.from ?? ''}` : 'SMTP not set'}
          </Badge>
          <Badge>{o.sent7d} sent in 7 days</Badge>
          <Badge>{o.pending} waiting</Badge>
          {o.failed > 0 && <Badge tone="danger">{o.failed} failed</Badge>}
        </div>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            className="size-4 accent-[var(--primary)]"
            checked={enabled}
            disabled={!canWrite}
            onChange={(e) => setEnabled(e.target.checked)}
          />
          Email new alerts (sent as a digest by the worker, each alert at most once)
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="em-to">Recipients</Label>
            <Input
              id="em-to"
              value={recipients}
              disabled={!canWrite}
              placeholder="owner@example.com, accounts@example.com"
              onChange={(e) => setRecipients(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="em-min">Send alerts from</Label>
            <select
              id="em-min"
              className={selectClass}
              value={minSeverity}
              disabled={!canWrite}
              onChange={(e) => setMin(e.target.value as typeof minSeverity)}
            >
              {EMAIL_MIN_SEVERITIES.map((s) => (
                <option key={s} value={s}>
                  {s === 'INFO'
                    ? 'All alerts'
                    : s === 'WARNING'
                      ? 'Warnings and critical'
                      : 'Critical only'}
                </option>
              ))}
            </select>
          </div>
        </div>
        {canWrite && (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => save.mutate()} disabled={save.isPending}>
              {save.isPending && <Loader2 className="animate-spin" aria-hidden />} Save
            </Button>
            <Button
              variant="secondary"
              onClick={() => test.mutate()}
              disabled={!o.smtpConfigured || list.length === 0 || test.isPending}
            >
              <Send aria-hidden /> Send test email
            </Button>
            {o.failed > 0 && (
              <Button variant="ghost" onClick={() => retry.mutate()}>
                <RotateCcw aria-hidden /> Retry failed
              </Button>
            )}
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          Turning email on never sends older alerts; only alerts raised afterwards are emailed.
        </p>
      </CardContent>
    </Card>
  );
}

export function EmailSettingsPage() {
  const user = useCurrentUser();
  const q = useQuery({
    queryKey: ['settings', 'email'],
    queryFn: () => api.get<EmailOverviewDto>('/settings/email'),
  });
  if (q.isPending) return <Skeleton className="h-64" />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  return (
    <Form
      key={JSON.stringify(q.data.settings)}
      o={q.data}
      canWrite={hasPermission(user, PERMISSIONS.SETTINGS_WRITE)}
    />
  );
}

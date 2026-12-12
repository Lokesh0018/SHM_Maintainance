import { PERMISSIONS, type CompanySettings, type SystemStatus } from '@businessos/shared';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  CheckCircle2,
  CircleAlert,
  Database,
  Landmark,
  Server,
  ShieldCheck,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { PageHeader } from '@/components/page-header';
import { ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { formatDate, formatDuration } from '@/lib/format';

function greeting(): string {
  const hour = Number(
    new Intl.DateTimeFormat('en-IN', {
      hour: 'numeric',
      hour12: false,
      timeZone: 'Asia/Kolkata',
    }).format(new Date()),
  );
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function DashboardPage() {
  const user = useCurrentUser();
  const firstName = user.name.split(' ')[0] ?? user.name;
  return (
    <>
      <PageHeader
        title={`${greeting()}, ${firstName}`}
        description="Account security, company profile and system health."
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <SecurityCard />
        {hasPermission(user, PERMISSIONS.SETTINGS_READ) && <CompanyCard />}
        {hasPermission(user, PERMISSIONS.SYSTEM_STATUS_READ) && <SystemCard />}
      </div>
      <Card className="mt-4">
        <CardContent className="flex flex-col gap-1 py-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-medium">Financial dashboards</p>
            <p className="text-sm text-muted-foreground">
              Cash, revenue, receivables and payables will appear here once the accounting ledger
              and invoicing modules are live. BusinessOS shows only figures that come from posted
              ledger entries.
            </p>
          </div>
        </CardContent>
      </Card>
    </>
  );
}

function CheckRow({
  ok,
  label,
  detail,
  action,
}: {
  ok: boolean;
  label: string;
  detail: string;
  action?: ReactNode;
}) {
  return (
    <li className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
      {ok ? (
        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-label="Done" />
      ) : (
        <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-label="Action needed" />
      )}
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{label}</p>
        <p className="text-xs text-muted-foreground">{detail}</p>
      </div>
      {action}
    </li>
  );
}

function SecurityCard() {
  const user = useCurrentUser();
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-primary" aria-hidden /> Account security
          </CardTitle>
          <CardDescription>Protects every financial record in BusinessOS.</CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          <CheckRow
            ok={!user.mustChangePassword}
            label="Personal password set"
            detail="Temporary password replaced."
          />
          <CheckRow
            ok={user.mfaEnabled}
            label="Two-step verification"
            detail={
              user.mfaEnabled
                ? 'Authenticator app required at sign-in.'
                : 'Strongly recommended for the admin account.'
            }
            action={
              !user.mfaEnabled && (
                <Button asChild size="sm" variant="secondary">
                  <Link to="/settings/security">Set up</Link>
                </Button>
              )
            }
          />
        </ul>
      </CardContent>
    </Card>
  );
}

function CompanyCard() {
  const q = useQuery({
    queryKey: ['settings', 'company'],
    queryFn: () => api.get<CompanySettings>('/settings/company'),
  });
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle className="flex items-center gap-2">
            <Landmark className="size-4 text-primary" aria-hidden /> Company profile
          </CardTitle>
          <CardDescription>Used on invoices and reports.</CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        {q.isPending ? (
          <div className="space-y-3">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-4 w-3/5" />
          </div>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : (
          <>
            <p className="font-medium">{q.data.legalName}</p>
            <ul className="mt-3 divide-y">
              <CheckRow
                ok={q.data.gstin !== null}
                label="GSTIN"
                detail={q.data.gstin ?? 'Not set. Needed before GST invoices.'}
              />
              <CheckRow
                ok={Boolean(
                  q.data.addressLine1 && q.data.city && q.data.stateCode && q.data.postalCode,
                )}
                label="Registered address"
                detail={
                  q.data.addressLine1
                    ? [q.data.city, q.data.state].filter(Boolean).join(', ')
                    : 'Not set.'
                }
              />
            </ul>
            <Button asChild variant="link" className="mt-3 h-auto px-0">
              <Link to="/settings/company">
                Edit profile <ArrowRight aria-hidden />
              </Link>
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function SystemCard() {
  const q = useQuery({
    queryKey: ['system', 'status'],
    queryFn: () => api.get<SystemStatus>('/system/status'),
    refetchInterval: 60_000,
  });
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle className="flex items-center gap-2">
            <Server className="size-4 text-primary" aria-hidden /> System status
          </CardTitle>
          <CardDescription>Live from the API server.</CardDescription>
        </div>
        {q.data && (
          <Badge tone={q.data.database.status === 'ok' ? 'success' : 'danger'}>
            {q.data.database.status === 'ok' ? (
              <CheckCircle2 aria-hidden />
            ) : (
              <CircleAlert aria-hidden />
            )}
            {q.data.database.status === 'ok' ? 'Operational' : 'Degraded'}
          </Badge>
        )}
      </CardHeader>
      <CardContent>
        {q.isPending ? (
          <div className="space-y-3">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-4 w-full" />
            ))}
          </div>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <dt className="text-muted-foreground">Business date</dt>
            <dd className="num text-right font-medium">{formatDate(q.data.businessDate)}</dd>
            <dt className="text-muted-foreground">Financial year</dt>
            <dd className="num text-right font-medium">FY {q.data.financialYear}</dd>
            <dt className="flex items-center gap-1.5 text-muted-foreground">
              <Database className="size-3.5" aria-hidden /> Database
            </dt>
            <dd className="num text-right font-medium">
              {q.data.database.latencyMs === null
                ? 'Unreachable'
                : `${q.data.database.latencyMs} ms`}
            </dd>
            <dt className="text-muted-foreground">API uptime</dt>
            <dd className="num text-right font-medium">
              {formatDuration(q.data.api.uptimeSeconds)}
            </dd>
            <dt className="text-muted-foreground">Version</dt>
            <dd className="num text-right font-medium">
              {q.data.api.version} · {q.data.api.environment}
            </dd>
          </dl>
        )}
      </CardContent>
    </Card>
  );
}

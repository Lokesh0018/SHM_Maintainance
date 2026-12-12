import {
  AGEING_BUCKETS,
  AGEING_LABELS,
  PERMISSIONS,
  type BucketAmounts,
  type DashboardDto,
  type SystemStatus,
} from '@businessos/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  CheckCircle2,
  CircleAlert,
  Server,
  ShieldCheck,
  Table2,
  BarChart3,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Link, useSearchParams } from 'react-router';
import { hasPermission, useCurrentUser } from '@/app/auth';
import { BarList } from '@/components/finance/bar-list';
import { KpiTile } from '@/components/finance/kpi-tile';
import {
  PeriodPicker,
  PERIOD_PRESETS,
  presetRange,
  type PeriodPreset,
} from '@/components/finance/period-picker';
import { Money } from '@/components/finance/money';
import { PageHeader } from '@/components/page-header';
import { ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { api, toQueryString } from '@/lib/api';
import { formatDate, formatDuration, formatINR } from '@/lib/format';
import { sourceLabel } from '@/features/finance/journal-status';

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
  const canSeeFinance = hasPermission(user, PERMISSIONS.REPORTS_READ);
  return (
    <>
      {canSeeFinance ? (
        <FinancialDashboard title={`${greeting()}, ${firstName}`} />
      ) : (
        <PageHeader title={`${greeting()}, ${firstName}`} />
      )}
      <h2 className="mb-3 mt-8 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
        System and security
      </h2>
      <div className="grid gap-4 lg:grid-cols-2">
        <SecurityCard />
        {hasPermission(user, PERMISSIONS.SYSTEM_STATUS_READ) && <SystemCard />}
      </div>
    </>
  );
}

// ── Financial dashboard ───────────────────────────────────────────────────

const compact = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 });
const axisTick = { fill: 'var(--muted-foreground)', fontSize: 12 };

function FinancialDashboard({ title }: { title: string }) {
  const [params, setParams] = useSearchParams();
  const presetParam = params.get('period') as PeriodPreset | null;
  const preset: PeriodPreset =
    presetParam && (PERIOD_PRESETS as readonly string[]).includes(presetParam) ? presetParam : 'fy';
  const range =
    preset === 'custom'
      ? {
          from: params.get('from') ?? presetRange('month').from,
          to: params.get('to') ?? presetRange('month').to,
        }
      : presetRange(preset);

  const q = useQuery({
    queryKey: ['dashboard', range.from, range.to],
    queryFn: () => api.get<DashboardDto>(`/dashboard/overview${toQueryString({ ...range })}`),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader
        title={title}
        description={`Figures from posted ledger entries, ${formatDate(range.from)} – ${formatDate(range.to)}.`}
        actions={
          <PeriodPicker
            preset={preset}
            range={range}
            onChange={(p, r) =>
              setParams(p === 'custom' ? { period: p, from: r.from, to: r.to } : { period: p }, {
                replace: true,
              })
            }
          />
        }
      />
      {q.isPending ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className="h-24" />
            ))}
          </div>
          <Skeleton className="h-80" />
        </div>
      ) : q.isError ? (
        <Card>
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        </Card>
      ) : (
        <div className={q.isPlaceholderData ? 'opacity-60 transition-opacity' : undefined}>
          <DashboardBody d={q.data} />
        </div>
      )}
    </>
  );
}

function DashboardBody({ d }: { d: DashboardDto }) {
  const k = d.kpis;
  return (
    <div className="flex flex-col gap-4">
      <section aria-label="Cash" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile
          label="Cash received"
          value={k.cashReceived}
          hint="Customer receipts into bank and cash"
        />
        <KpiTile label="Cash paid" value={k.cashPaid} hint="Vendor payments out of bank and cash" />
        <KpiTile
          label="Net cash movement"
          value={k.netCashMovement}
          tone="positive"
          hint="Received − paid (transfers excluded)"
        />
        <KpiTile
          label="Cash & bank balance"
          value={k.cashBalance}
          hint={`As of ${formatDate(d.to)}`}
        />
      </section>
      <section aria-label="Accrual" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile label="Recognised revenue" value={k.revenue} hint="Accrual basis (invoiced)" />
        <KpiTile label="Recognised expenses" value={k.expenses} hint="Accrual basis (billed)" />
        <KpiTile
          label="Net profit / loss"
          value={k.netProfit}
          tone="positive"
          hint="Revenue − expenses"
        />
        <KpiTile
          label="Receivables"
          value={k.receivables}
          hint={
            k.overdueReceivables === '0.00' ? (
              'Nothing overdue'
            ) : (
              <span className="text-danger">{formatINR(k.overdueReceivables)} overdue</span>
            )
          }
        />
      </section>

      <div className="grid gap-4 xl:grid-cols-2">
        <MonthlyChart d={d} />
        <CashTrendChart d={d} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="Revenue by business line"
          description="Recognised revenue in the period"
          link={{ to: '/finance/profit-loss', label: 'Profit & loss' }}
        >
          <BarList items={d.revenueByVertical.map((v) => ({ label: v.name, value: v.amount }))} />
        </Panel>
        <Panel
          title="Expenses by category"
          description="Largest expense accounts in the period"
          link={{ to: '/finance/profit-loss', label: 'Profit & loss' }}
        >
          <BarList
            items={d.expensesByAccount.map((v) => ({ label: v.name, value: v.amount }))}
            color="var(--chart-1)"
          />
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="Receivables ageing"
          description={`Owed by clients, as of ${formatDate(d.to)}`}
          link={{ to: '/finance/receivables', label: 'Details' }}
        >
          <AgeingBars buckets={d.receivablesAgeing} />
        </Panel>
        <Panel
          title="Payables ageing"
          description={`Owed to vendors, as of ${formatDate(d.to)}`}
          link={{ to: '/finance/payables', label: 'Details' }}
        >
          <AgeingBars buckets={d.payablesAgeing} />
        </Panel>
      </div>

      <Panel
        title="Recently posted"
        description="Latest ledger entries"
        link={{ to: '/finance/journals', label: 'All journals' }}
      >
        {d.recent.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Nothing posted yet.</p>
        ) : (
          <ul className="-mx-1 divide-y">
            {d.recent.map((r) => (
              <li key={r.entryId}>
                <Link
                  to={`/finance/journals/${r.entryId}`}
                  className="flex items-center gap-3 rounded-md px-1 py-2.5 hover:bg-surface"
                >
                  <span className="num w-24 shrink-0 text-xs text-muted-foreground">
                    {formatDate(r.entryDate)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{r.description}</span>
                    <span className="block text-xs text-muted-foreground">
                      <span className="font-mono">{r.entryNumber}</span> ·{' '}
                      {sourceLabel(r.sourceType)}
                    </span>
                  </span>
                  <Money value={r.amount} className="text-sm font-medium" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

function Panel({
  title,
  description,
  link,
  children,
  action,
}: {
  title: string;
  description?: string;
  link?: { to: string; label: string };
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <Card>
      <CardHeader className="items-center">
        <div>
          <CardTitle>{title}</CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </div>
        <div className="flex items-center gap-1">
          {action}
          {link && (
            <Button asChild variant="ghost" size="sm">
              <Link to={link.to}>
                {link.label} <ArrowRight aria-hidden />
              </Link>
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function AgeingBars({ buckets }: { buckets: BucketAmounts }) {
  if (buckets.total === '0.00')
    return <p className="py-6 text-center text-sm text-muted-foreground">Nothing outstanding.</p>;
  return (
    <>
      <BarList
        items={AGEING_BUCKETS.map((b) => ({ label: AGEING_LABELS[b], value: buckets[b] }))}
      />
      <p className="mt-3 flex justify-between border-t pt-2.5 text-sm font-semibold">
        <span>Total outstanding</span>
        <Money value={buckets.total} dashZero={false} />
      </p>
    </>
  );
}

interface TooltipPayload {
  name?: string;
  value?: number;
  color?: string;
}
function ChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: TooltipPayload[];
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-md border bg-surface-raised px-3 py-2 text-xs shadow-lg">
      <p className="mb-1 font-semibold">{label}</p>
      {payload.map((p) => (
        <p key={p.name} className="flex items-center gap-2">
          <span className="size-2.5 rounded-sm" style={{ background: p.color }} aria-hidden />
          <span className="text-muted-foreground">{p.name}</span>
          <span className="num ml-auto pl-4 font-medium">{formatINR(String(p.value ?? 0))}</span>
        </p>
      ))}
    </div>
  );
}

function useTableToggle() {
  const [table, setTable] = useState(false);
  const toggle = (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-pressed={table}
      aria-label={table ? 'Show chart' : 'Show as table'}
      onClick={() => setTable((t) => !t)}
    >
      {table ? <BarChart3 /> : <Table2 />}
    </Button>
  );
  return { table, toggle };
}

function MonthTable({
  d,
  cols,
}: {
  d: DashboardDto;
  cols: { key: 'revenue' | 'expenses' | 'cashIn' | 'cashOut'; label: string }[];
}) {
  return (
    <div className="max-h-72 overflow-auto">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-surface-raised text-left text-xs uppercase tracking-wide text-muted-foreground">
          <tr>
            <th scope="col" className="py-2 font-medium">
              Month
            </th>
            {cols.map((c) => (
              <th key={c.key} scope="col" className="py-2 text-right font-medium">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {d.monthly.map((m) => (
            <tr key={m.month} className="border-t">
              <td className="py-1.5">{m.label}</td>
              {cols.map((c) => (
                <td key={c.key} className="py-1.5 text-right">
                  <Money value={m[c.key]} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MonthlyChart({ d }: { d: DashboardDto }) {
  const { table, toggle } = useTableToggle();
  const data = d.monthly.map((m) => ({
    label: m.label,
    Revenue: Number(m.revenue),
    Expenses: Number(m.expenses),
  }));
  return (
    <Panel title="Revenue vs expenses" description="Recognised per month (accrual)" action={toggle}>
      {table ? (
        <MonthTable
          d={d}
          cols={[
            { key: 'revenue', label: 'Revenue' },
            { key: 'expenses', label: 'Expenses' },
          ]}
        />
      ) : (
        <div
          className="h-72"
          role="img"
          aria-label="Monthly revenue and expenses bar chart. Use the table button for exact values."
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={data}
              barGap={2}
              barCategoryGap="25%"
              margin={{ top: 8, right: 4, left: 4, bottom: 0 }}
            >
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis
                dataKey="label"
                tickLine={false}
                axisLine={{ stroke: 'var(--border)' }}
                tick={axisTick}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                tick={axisTick}
                width={56}
                tickFormatter={(v: number) => `₹${compact.format(v)}`}
              />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: 'var(--muted)', opacity: 0.6 }} />
              <Legend iconType="square" iconSize={10} wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="Revenue" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={28} />
              <Bar dataKey="Expenses" fill="var(--chart-2)" radius={[4, 4, 0, 0]} maxBarSize={28} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Panel>
  );
}

function CashTrendChart({ d }: { d: DashboardDto }) {
  const { table, toggle } = useTableToggle();
  const data = d.monthly.map((m) => ({
    label: m.label,
    'Cash in': Number(m.cashIn),
    'Cash out': Number(m.cashOut),
  }));
  return (
    <Panel
      title="Cash flow trend"
      description="Money in and out of bank and cash, per month (transfers excluded)"
      action={toggle}
    >
      {table ? (
        <MonthTable
          d={d}
          cols={[
            { key: 'cashIn', label: 'Cash in' },
            { key: 'cashOut', label: 'Cash out' },
          ]}
        />
      ) : (
        <div
          className="h-72"
          role="img"
          aria-label="Monthly cash in and cash out line chart. Use the table button for exact values."
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis
                dataKey="label"
                tickLine={false}
                axisLine={{ stroke: 'var(--border)' }}
                tick={axisTick}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                tick={axisTick}
                width={56}
                tickFormatter={(v: number) => `₹${compact.format(v)}`}
              />
              <Tooltip
                content={<ChartTooltip />}
                cursor={{ stroke: 'var(--muted-foreground)', strokeDasharray: '3 3' }}
              />
              <Legend iconType="plainline" iconSize={14} wrapperStyle={{ fontSize: 12 }} />
              <Line
                type="monotone"
                dataKey="Cash in"
                stroke="var(--chart-1)"
                strokeWidth={2}
                dot={{ r: 4, strokeWidth: 2, fill: 'var(--surface-raised)' }}
                activeDot={{ r: 5 }}
              />
              <Line
                type="monotone"
                dataKey="Cash out"
                stroke="var(--chart-2)"
                strokeWidth={2}
                dot={{ r: 4, strokeWidth: 2, fill: 'var(--surface-raised)' }}
                activeDot={{ r: 5 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </Panel>
  );
}

// ── System and security ─────────────────────────────────────────────────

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
          <Skeleton className="h-24" />
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Business date</dt>
            <dd className="num text-right font-medium">{formatDate(q.data.businessDate)}</dd>
            <dt className="text-muted-foreground">Financial year</dt>
            <dd className="num text-right font-medium">FY {q.data.financialYear}</dd>
            <dt className="text-muted-foreground">Database</dt>
            <dd className="num text-right font-medium">
              {q.data.database.latencyMs === null
                ? 'Unreachable'
                : `${q.data.database.latencyMs} ms`}
            </dd>
            <dt className="text-muted-foreground">API uptime · version</dt>
            <dd className="num text-right font-medium">
              {formatDuration(q.data.api.uptimeSeconds)} · {q.data.api.version}
            </dd>
          </dl>
        )}
      </CardContent>
    </Card>
  );
}

import {
  AGEING_BUCKETS,
  AGEING_LABELS,
  ASSET_TYPE_LABELS,
  PERMISSIONS,
  type AssetType,
  type BucketAmounts,
  type DashboardDto,
  type ExpiringReportDto,
  type SystemStatus,
} from '@businessos/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  Globe,
  HardDrive,
  Landmark,
  Lock,
  ReceiptText,
  Server,
  ShieldCheck,
  Table2,
  TrendingDown,
  TrendingUp,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { createContext, useContext, useState, type ReactNode } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  PolarAngleAxis,
  RadialBar,
  RadialBarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Link, useSearchParams } from 'react-router';
import { hasPermission, useCurrentUser } from '@/app/auth';
import {
  PeriodPicker,
  PERIOD_PRESETS,
  presetRange,
  type PeriodPreset,
} from '@/components/finance/period-picker';
import { Money } from '@/components/finance/money';
import { ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { api, toQueryString } from '@/lib/api';
import { formatDate, formatDuration, formatINR } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Tile } from '@/components/tile';
import { sourceLabel } from '@/features/finance/journal-status';
import { ExpiryBadge } from '@/features/infrastructure/common';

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

const longDate = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

export function DashboardPage() {
  const user = useCurrentUser();
  const firstName = user.name.split(' ')[0] ?? user.name;
  const canSeeFinance = hasPermission(user, PERMISSIONS.REPORTS_READ);
  const title = `${greeting()}, ${firstName}`;
  return (
    <div className="flex flex-col gap-5">
      {canSeeFinance ? <FinancialDashboard title={title} /> : <Heading title={title} />}
      <section aria-label="System and security" className="grid gap-5 lg:grid-cols-2">
        <SecurityCard />
        {hasPermission(user, PERMISSIONS.SYSTEM_STATUS_READ) && <SystemCard />}
      </section>
    </div>
  );
}

function Heading({ title, actions }: { title: string; actions?: ReactNode }) {
  return (
    <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{longDate.format(new Date())}</p>
      </div>
      {actions}
    </header>
  );
}

// ── Building blocks ─────────────────────────────────────────────────────────

/** Percentage change between the last two months of the series (null when not meaningful). */
function monthChange(values: number[]): number | null {
  if (values.length < 2) return null;
  const prev = values[values.length - 2] ?? 0;
  const curr = values[values.length - 1] ?? 0;
  if (prev === 0) return null;
  return ((curr - prev) / Math.abs(prev)) * 100;
}

/** Change chip: arrow + sign + text, colour reinforces but never carries the meaning alone. */
function ChangeChip({
  change,
  goodWhenUp = true,
  onDark = false,
}: {
  change: number | null;
  goodWhenUp?: boolean | undefined;
  onDark?: boolean;
}) {
  if (change === null) return null;
  const up = change >= 0;
  const good = up === goodWhenUp;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span
      className={cn(
        'num inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold',
        onDark
          ? good
            ? 'bg-white text-success'
            : 'bg-white text-danger'
          : good
            ? 'bg-success-soft text-success'
            : 'bg-danger-soft text-danger',
      )}
      title="Change from the previous month"
    >
      <Icon className="size-3" aria-hidden />
      {up ? '+' : ''}
      {change.toFixed(1)}%<span className="sr-only"> from the previous month</span>
    </span>
  );
}

function StatCard({
  label,
  value,
  caption,
  icon: Icon,
  change,
  goodWhenUp,
  hero = false,
}: {
  label: string;
  value: string;
  caption: ReactNode;
  icon: LucideIcon;
  change?: number | null;
  goodWhenUp?: boolean | undefined;
  hero?: boolean;
}) {
  return (
    <div
      className={cn(
        'flex min-h-[168px] flex-col justify-between rounded-2xl p-5',
        hero
          ? 'bg-[linear-gradient(135deg,var(--primary)_0%,#174f9e_55%,var(--navy)_120%)] text-white shadow-[0_12px_32px_-12px_rgb(27_111_209/0.55)]'
          : 'border border-border/70 bg-surface-raised shadow-[0_1px_2px_rgb(15_23_42/0.04),0_8px_24px_-12px_rgb(15_23_42/0.10)]',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <span
          className={cn(
            'grid size-11 place-items-center rounded-xl',
            hero ? 'bg-white text-primary' : 'bg-primary-soft text-primary',
          )}
          aria-hidden
        >
          <Icon className="size-5" />
        </span>
        <ChangeChip change={change ?? null} goodWhenUp={goodWhenUp} onDark={hero} />
      </div>
      <div className="mt-4">
        <p className={cn('text-sm font-medium', hero ? 'text-white/85' : 'text-muted-foreground')}>
          {label}
        </p>
        <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <p className="num text-[26px] font-bold leading-tight tracking-tight">
            {formatINR(value)}
          </p>
          <p className={cn('text-xs', hero ? 'text-white/75' : 'text-muted-foreground')}>
            {caption}
          </p>
        </div>
      </div>
    </div>
  );
}

function MiniStat({
  label,
  value,
  icon: Icon,
  hint,
}: {
  label: string;
  value: string;
  icon: LucideIcon;
  hint?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl bg-surface px-3.5 py-3">
      <span
        className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-raised text-primary shadow-xs"
        aria-hidden
      >
        <Icon className="size-4" />
      </span>
      <div className="min-w-0">
        <p className="truncate text-xs text-muted-foreground">{label}</p>
        <p className="num text-sm font-semibold">{formatINR(value)}</p>
        {hint && <p className="truncate text-[11px]">{hint}</p>}
      </div>
    </div>
  );
}

const compact = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 });
const axisTick = { fill: 'var(--muted-foreground)', fontSize: 12 };
const SLATE = '#cbd5e1';

interface TooltipPayload {
  name?: string;
  value?: number;
  color?: string;
}
/** Dark tooltip, as in the reference. */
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
    <div className="relative ml-2 rounded-xl bg-navy px-3.5 py-2.5 text-xs text-white shadow-xl">
      <span
        className="absolute -left-1.5 top-1/2 size-3 -translate-y-1/2 rotate-45 rounded-[2px] bg-navy"
        aria-hidden
      />
      <p className="mb-1.5 font-semibold text-white/80">{label}</p>
      {payload.map((p) => (
        <p key={p.name} className="flex items-center gap-2 py-0.5">
          <span className="size-2.5 rounded-full" style={{ background: p.color }} aria-hidden />
          <span className="num font-semibold">{formatINR(String(p.value ?? 0))}</span>
          <span className="text-white/70">{p.name}</span>
        </p>
      ))}
    </div>
  );
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <span className="size-2.5 rounded-full" style={{ background: color }} aria-hidden />
      {label}
    </span>
  );
}

// Per-card period selector ("This year" pill in the reference), synced with the page period.
const PeriodContext = createContext<{
  preset: PeriodPreset;
  setPreset: (p: Exclude<PeriodPreset, 'custom'>) => void;
} | null>(null);
const SELECT_LABELS: Record<Exclude<PeriodPreset, 'custom'>, string> = {
  today: 'Today',
  week: 'This week',
  month: 'This month',
  quarter: 'This quarter',
  fy: 'This year',
};

function PeriodSelect() {
  const ctx = useContext(PeriodContext);
  if (!ctx) return null;
  return (
    <span className="relative inline-flex">
      <select
        aria-label="Period for this card and the page"
        value={ctx.preset}
        onChange={(e) => ctx.setPreset(e.target.value as Exclude<PeriodPreset, 'custom'>)}
        className="h-8 cursor-pointer appearance-none rounded-full border border-border bg-surface-raised py-0 pl-3 pr-8 text-xs font-medium text-foreground transition-colors duration-200 hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {ctx.preset === 'custom' && (
          <option value="custom" disabled>
            Custom
          </option>
        )}
        {(Object.keys(SELECT_LABELS) as Exclude<PeriodPreset, 'custom'>[]).map((p) => (
          <option key={p} value={p}>
            {SELECT_LABELS[p]}
          </option>
        ))}
      </select>
      <ChevronDown
        className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
        aria-hidden
      />
    </span>
  );
}

function useTableToggle() {
  const [table, setTable] = useState(false);
  const toggle = (
    <Button
      variant="ghost"
      size="icon-sm"
      className="cursor-pointer"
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

// ── Financial dashboard ─────────────────────────────────────────────────────

function FinancialDashboard({ title }: { title: string }) {
  const user = useCurrentUser();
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
      <Heading
        title={title}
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
      <p className="-mt-3 text-xs text-muted-foreground">
        Figures from posted ledger entries, {formatDate(range.from)} – {formatDate(range.to)}.
      </p>
      {q.isPending ? (
        <div className="grid gap-5 xl:grid-cols-3">
          <div className="grid gap-5 sm:grid-cols-2 xl:col-span-2">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-[168px] rounded-2xl" />
            ))}
          </div>
          <Skeleton className="h-[356px] rounded-2xl" />
          <Skeleton className="h-96 rounded-2xl xl:col-span-2" />
          <Skeleton className="h-96 rounded-2xl" />
        </div>
      ) : q.isError ? (
        <Tile>
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        </Tile>
      ) : (
        <PeriodContext.Provider
          value={{
            preset,
            setPreset: (p) => setParams({ period: p }, { replace: true }),
          }}
        >
          <div className={q.isPlaceholderData ? 'opacity-60 transition-opacity' : undefined}>
            <DashboardBody d={q.data} showRenewals={hasPermission(user, PERMISSIONS.INFRA_READ)} />
          </div>
        </PeriodContext.Provider>
      )}
    </>
  );
}

function DashboardBody({ d, showRenewals }: { d: DashboardDto; showRenewals: boolean }) {
  const k = d.kpis;
  const series = (key: 'revenue' | 'expenses' | 'cashIn' | 'cashOut') =>
    d.monthly.map((m) => Number(m[key]));
  const profitSeries = d.monthly.map((m) => Number(m.revenue) - Number(m.expenses));
  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-5 xl:grid-cols-3">
        <section aria-label="Key figures" className="grid gap-5 sm:grid-cols-2 xl:col-span-2">
          <StatCard
            hero
            label="Cash & bank balance"
            value={k.cashBalance}
            caption={`As of ${formatDate(d.to)}`}
            icon={Landmark}
            change={monthChange(series('cashIn').map((v, i) => v - (series('cashOut')[i] ?? 0)))}
          />
          <StatCard
            label="Revenue"
            value={k.revenue}
            caption="Recognised in the period"
            icon={TrendingUp}
            change={monthChange(series('revenue'))}
          />
          <StatCard
            label="Expenses"
            value={k.expenses}
            caption="Recognised in the period"
            icon={ReceiptText}
            change={monthChange(series('expenses'))}
            goodWhenUp={false}
          />
          <StatCard
            label={Number(k.netProfit) < 0 ? 'Net loss' : 'Net profit'}
            value={k.netProfit}
            caption="Revenue − expenses"
            icon={Wallet}
            change={monthChange(profitSeries)}
          />
        </section>
        <RevenueMix d={d} />
      </div>

      <section
        aria-label="Cash and balances"
        className="grid gap-3 rounded-2xl border border-border/70 bg-surface-raised p-3 shadow-xs sm:grid-cols-2 xl:grid-cols-4"
      >
        <MiniStat label="Cash received" value={k.cashReceived} icon={ArrowDownLeft} />
        <MiniStat label="Cash paid" value={k.cashPaid} icon={ArrowUpRight} />
        <MiniStat
          label="Receivables"
          value={k.receivables}
          icon={ReceiptText}
          hint={
            k.overdueReceivables === '0.00' ? (
              <span className="text-success">Nothing overdue</span>
            ) : (
              <span className="text-danger">{formatINR(k.overdueReceivables)} overdue</span>
            )
          }
        />
        <MiniStat label="Payables" value={k.payables} icon={Wallet} />
      </section>

      <div className="grid gap-5 xl:grid-cols-3">
        <MonthlyChart d={d} className="xl:col-span-2" />
        {showRenewals ? <UpcomingRenewals /> : <AgeingCard d={d} />}
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <CashTrendChart d={d} className="xl:col-span-2" />
        {showRenewals ? <AgeingCard d={d} /> : <ExpensesCard d={d} />}
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <RecentCard d={d} className="xl:col-span-2" />
        {showRenewals && <ExpensesCard d={d} />}
      </div>
    </div>
  );
}

// ── Revenue mix (concentric rings) ───────────────────────────────────────────

const RING_COLORS = ['var(--primary)', 'var(--navy)', '#ef4444', '#94a3b8'];

function RevenueMix({ d }: { d: DashboardDto }) {
  const lines = [...d.revenueByVertical]
    .filter((v) => Number(v.amount) > 0)
    .sort((a, b) => Number(b.amount) - Number(a.amount));
  const top = lines.slice(0, 3);
  const rest = lines.slice(3).reduce((s, v) => s + Number(v.amount), 0);
  const items = [
    ...top.map((v) => ({ name: v.name, amount: Number(v.amount) })),
    ...(rest > 0 ? [{ name: 'Other', amount: rest }] : []),
  ];
  const total = items.reduce((s, v) => s + v.amount, 0);
  // Outer ring = largest line; recharts draws data[0] innermost, so reverse.
  const rings = items
    .map((v, i) => ({ ...v, share: total ? (v.amount / total) * 100 : 0, fill: RING_COLORS[i] }))
    .reverse();
  return (
    <Tile
      title="Revenue mix"
      description="Recognised revenue by business line"
      action={<PeriodSelect />}
    >
      {items.length === 0 ? (
        <p className="grid flex-1 place-items-center py-10 text-center text-sm text-muted-foreground">
          No revenue recognised in this period.
        </p>
      ) : (
        <>
          <div className="relative flex items-center gap-4">
            <div
              className="size-44 shrink-0"
              role="img"
              aria-label={`Revenue share by business line: ${items
                .map((v) => `${v.name} ${((v.amount / total) * 100).toFixed(0)}%`)
                .join(', ')}`}
            >
              <ResponsiveContainer width="100%" height="100%">
                <RadialBarChart
                  data={rings}
                  innerRadius="30%"
                  outerRadius="100%"
                  startAngle={90}
                  endAngle={-180}
                  barSize={12}
                >
                  <PolarAngleAxis type="number" domain={[0, 100]} tick={false} />
                  <RadialBar
                    dataKey="share"
                    cornerRadius={12}
                    background={{ fill: '#e2e8f0', cornerRadius: 12 }}
                    isAnimationActive={false}
                  />
                </RadialBarChart>
              </ResponsiveContainer>
            </div>
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">Total revenue</p>
              <p className="num text-2xl font-bold leading-tight tracking-tight">
                ₹{compact.format(total)}
              </p>
              <p className="num mt-0.5 break-all text-[11px] text-muted-foreground">
                {formatINR(total.toFixed(2))}
              </p>
            </div>
          </div>
          <ul className="mt-4 space-y-2.5">
            {items.map((v, i) => (
              <li key={v.name} className="flex items-center gap-3 text-sm">
                <span
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ background: RING_COLORS[i] }}
                  aria-hidden
                />
                <span className="min-w-0 flex-1 truncate">{v.name}</span>
                <span className="num font-semibold">{formatINR(v.amount.toFixed(2))}</span>
                <span
                  className="num w-12 rounded-full py-0.5 text-center text-xs font-semibold"
                  style={{
                    background: `color-mix(in srgb, ${RING_COLORS[i] ?? '#94a3b8'} 14%, transparent)`,
                    color: i === 3 ? 'var(--muted-foreground)' : RING_COLORS[i],
                  }}
                >
                  {((v.amount / total) * 100).toFixed(0)}%
                </span>
              </li>
            ))}
          </ul>
          <Link
            to="/finance/profit-loss"
            className="mt-4 inline-flex cursor-pointer items-center gap-1 self-start text-xs font-medium text-primary hover:underline"
          >
            Profit &amp; loss <ArrowRight className="size-3" aria-hidden />
          </Link>
        </>
      )}
    </Tile>
  );
}

// ── Charts ──────────────────────────────────────────────────────────────────

function MonthlyChart({ d, className }: { d: DashboardDto; className?: string }) {
  const { table, toggle } = useTableToggle();
  const data = d.monthly.map((m) => ({
    label: m.label,
    Expenses: Number(m.expenses),
    Revenue: Number(m.revenue),
  }));
  return (
    <Tile
      className={className}
      title="Revenue vs expenses"
      description="Recognised per month (accrual)"
      action={
        <>
          <PeriodSelect />
          {toggle}
        </>
      }
    >
      {table ? (
        <MonthTable
          d={d}
          cols={[
            { key: 'revenue', label: 'Revenue' },
            { key: 'expenses', label: 'Expenses' },
          ]}
        />
      ) : (
        <>
          <div className="mb-2 flex gap-4">
            <LegendDot color={SLATE} label="Expenses" />
            <LegendDot color="var(--primary)" label="Revenue" />
          </div>
          <div
            className="h-72"
            role="img"
            aria-label="Monthly revenue and expenses bar chart. Use the table button for exact values."
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={data}
                barGap={5}
                barCategoryGap="30%"
                margin={{ top: 8, right: 4, left: 0, bottom: 0 }}
              >
                <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="4 4" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axisTick} />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  tick={axisTick}
                  width={52}
                  tickFormatter={(v: number) => `₹${compact.format(v)}`}
                />
                <Tooltip
                  content={<ChartTooltip />}
                  offset={18}
                  cursor={{ fill: 'var(--primary-soft)', opacity: 0.7, radius: 14 }}
                />
                <Bar
                  dataKey="Expenses"
                  fill={SLATE}
                  radius={[999, 999, 999, 999]}
                  maxBarSize={22}
                />
                <Bar
                  dataKey="Revenue"
                  fill="var(--primary)"
                  radius={[999, 999, 999, 999]}
                  maxBarSize={22}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </Tile>
  );
}

function CashTrendChart({ d, className }: { d: DashboardDto; className?: string }) {
  const { table, toggle } = useTableToggle();
  const data = d.monthly.map((m) => ({
    label: m.label,
    'Cash in': Number(m.cashIn),
    'Cash out': Number(m.cashOut),
  }));
  return (
    <Tile
      className={className}
      title="Cash flow"
      description="Money in and out of bank and cash per month (transfers excluded)"
      action={
        <>
          <PeriodSelect />
          {toggle}
        </>
      }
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
        <>
          <div className="mb-2 flex gap-4">
            <LegendDot color="var(--primary)" label="Cash in" />
            <LegendDot color="var(--chart-2)" label="Cash out" />
          </div>
          <div
            className="h-64"
            role="img"
            aria-label="Monthly cash in and cash out area chart. Use the table button for exact values."
          >
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="dash-cash-in" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.28} />
                    <stop offset="100%" stopColor="var(--primary)" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="dash-cash-out" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--chart-2)" stopOpacity={0.22} />
                    <stop offset="100%" stopColor="var(--chart-2)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="4 4" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axisTick} />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  tick={axisTick}
                  width={52}
                  tickFormatter={(v: number) => `₹${compact.format(v)}`}
                />
                <Tooltip
                  content={<ChartTooltip />}
                  offset={18}
                  cursor={{ stroke: 'var(--primary)', strokeWidth: 1.5, strokeDasharray: '4 4' }}
                />
                <Area
                  type="monotone"
                  dataKey="Cash in"
                  stroke="var(--primary)"
                  strokeWidth={2.5}
                  fill="url(#dash-cash-in)"
                  activeDot={{ r: 5, strokeWidth: 2, stroke: 'white' }}
                />
                <Area
                  type="monotone"
                  dataKey="Cash out"
                  stroke="var(--chart-2)"
                  strokeWidth={2.5}
                  fill="url(#dash-cash-out)"
                  activeDot={{ r: 5, strokeWidth: 2, stroke: 'white' }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </Tile>
  );
}

// ── Side cards ──────────────────────────────────────────────────────────────

const ASSET_ICON: Record<AssetType, LucideIcon> = {
  DOMAIN: Globe,
  HOSTING: HardDrive,
  SSL: Lock,
  SERVER: Server,
};

const BUBBLE_SLOTS = [
  { cx: 78, cy: 78, color: 'var(--primary)' },
  { cx: 132, cy: 112, color: '#3b82f6' },
  { cx: 34, cy: 122, color: '#60a5fa' },
  { cx: 128, cy: 38, color: '#93c5fd' },
];

/** Bubble cluster (reference "Customer Growth"): one bubble per asset type, area ∝ count. */
function RenewalBubbles({ items }: { items: { label: string; count: number }[] }) {
  const max = Math.max(...items.map((i) => i.count), 1);
  return (
    <svg
      viewBox="0 0 170 160"
      className="h-40 w-[170px] shrink-0"
      role="img"
      aria-label={`Renewals in the next 90 days: ${items
        .map((i) => `${i.label} ${String(i.count)}`)
        .join(', ')}`}
    >
      {items.map((it, i) => {
        const slot = BUBBLE_SLOTS[i];
        if (!slot) return null;
        const r = 18 + 34 * Math.sqrt(it.count / max);
        return (
          <g key={it.label}>
            <circle
              cx={slot.cx}
              cy={slot.cy}
              r={r}
              fill={slot.color}
              fillOpacity={0.92}
              stroke="white"
              strokeWidth={3}
            />
            <text
              x={slot.cx}
              y={slot.cy}
              textAnchor="middle"
              dominantBaseline="central"
              className="num"
              fill={i === 3 ? 'var(--navy)' : 'white'}
              fontSize={r > 34 ? 16 : 13}
              fontWeight={700}
            >
              {it.count}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function UpcomingRenewals() {
  const q = useQuery({
    queryKey: ['infra', 'expiring', 'dashboard'],
    queryFn: () => api.get<ExpiringReportDto>('/infrastructure/expiring?days=90'),
  });
  const active = (q.data?.assets ?? []).filter((a) => a.status === 'ACTIVE');
  const byType = (['DOMAIN', 'HOSTING', 'SSL', 'SERVER'] as const)
    .map((t) => ({
      type: t,
      label: ASSET_TYPE_LABELS[t],
      count: active.filter((a) => a.type === t).length,
    }))
    .filter((x) => x.count > 0)
    .sort((a, b) => b.count - a.count);
  const total = active.length;
  const next = active.slice(0, 3);
  return (
    <Tile
      title="Renewals"
      description="Due in the next 90 days, by type"
      link={{ to: '/infrastructure/renewals', label: 'All' }}
    >
      {q.isPending ? (
        <Skeleton className="h-56 rounded-xl" />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : total === 0 ? (
        <div className="grid flex-1 place-items-center py-10 text-center">
          <CheckCircle2 className="mx-auto size-8 text-success" aria-hidden />
          <p className="mt-2 text-sm font-medium">Nothing due in the next 90 days</p>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-4">
            <RenewalBubbles items={byType} />
            <ul className="min-w-0 flex-1 space-y-3">
              {byType.map((t, i) => {
                const Icon = ASSET_ICON[t.type];
                return (
                  <li key={t.type}>
                    <div className="flex items-center gap-2 text-sm">
                      <Icon className="size-3.5 text-muted-foreground" aria-hidden />
                      <span className="min-w-0 flex-1 truncate font-medium">{t.label}</span>
                      <span className="num font-semibold">{t.count}</span>
                    </div>
                    <div className="mt-1.5 h-1.5 rounded-full bg-muted" aria-hidden>
                      <div
                        className="h-1.5 rounded-full"
                        style={{
                          width: `${(t.count / total) * 100}%`,
                          background: BUBBLE_SLOTS[i]?.color ?? 'var(--primary)',
                        }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
          <p className="mb-1 mt-5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Most urgent
          </p>
          <ul className="-mx-2 flex flex-col">
            {next.map((a) => {
              const Icon = ASSET_ICON[a.type];
              return (
                <li key={`${a.type}-${a.id}`}>
                  <Link
                    to={
                      a.website
                        ? `/infrastructure/websites/${a.website.id}`
                        : '/infrastructure/renewals'
                    }
                    className="flex cursor-pointer items-center gap-3 rounded-xl px-2 py-2 transition-colors duration-200 hover:bg-surface"
                  >
                    <span
                      className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary"
                      aria-hidden
                    >
                      <Icon className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{a.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {a.client ? `${a.client.name} · ` : ''}
                        {formatDate(a.expiresOn)}
                      </span>
                    </span>
                    <ExpiryBadge daysLeft={a.daysLeft} status={a.status} />
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Tile>
  );
}

const AGEING_COLORS = ['var(--primary)', '#60a5fa', '#f59e0b', '#f97316', '#ef4444'];

function AgeingCard({ d }: { d: DashboardDto }) {
  return (
    <Tile
      title="Receivables ageing"
      description={`Owed by clients, as of ${formatDate(d.to)}`}
      link={{ to: '/finance/receivables', label: 'Details' }}
    >
      <AgeingBars buckets={d.receivablesAgeing} />
    </Tile>
  );
}

function AgeingBars({ buckets }: { buckets: BucketAmounts }) {
  const total = Number(buckets.total);
  if (total === 0)
    return (
      <div className="grid flex-1 place-items-center py-10 text-center">
        <CheckCircle2 className="mx-auto size-8 text-success" aria-hidden />
        <p className="mt-2 text-sm font-medium">Nothing outstanding</p>
      </div>
    );
  return (
    <>
      <p className="num text-2xl font-bold tracking-tight">{formatINR(buckets.total)}</p>
      <p className="text-xs text-muted-foreground">Total outstanding</p>
      <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-muted" aria-hidden>
        {AGEING_BUCKETS.map((b, i) => {
          const share = (Number(buckets[b]) / total) * 100;
          return share > 0 ? (
            <span key={b} style={{ width: `${share}%`, background: AGEING_COLORS[i] }} />
          ) : null;
        })}
      </div>
      <ul className="mt-4 space-y-2">
        {AGEING_BUCKETS.map((b, i) => (
          <li key={b} className="flex items-center gap-3 text-sm">
            <span
              className="size-2.5 shrink-0 rounded-full"
              style={{ background: AGEING_COLORS[i] }}
              aria-hidden
            />
            <span className="flex-1 text-muted-foreground">{AGEING_LABELS[b]}</span>
            <Money value={buckets[b]} className="font-semibold" />
          </li>
        ))}
      </ul>
    </>
  );
}

function ExpensesCard({ d }: { d: DashboardDto }) {
  const items = d.expensesByAccount.filter((v) => Number(v.amount) > 0).slice(0, 6);
  const max = Math.max(...items.map((v) => Number(v.amount)), 0);
  return (
    <Tile
      title="Top expenses"
      description="Largest expense accounts in the period"
      link={{ to: '/finance/profit-loss', label: 'P&L' }}
    >
      {items.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">No expenses recognised.</p>
      ) : (
        <ul className="space-y-3.5">
          {items.map((v) => (
            <li key={v.name}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 truncate">{v.name}</span>
                <Money value={v.amount} className="font-semibold" />
              </div>
              <div className="mt-1.5 h-2 rounded-full bg-muted" aria-hidden>
                <div
                  className="h-2 rounded-full bg-[var(--chart-2)]"
                  style={{ width: `${max ? (Number(v.amount) / max) * 100 : 0}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Tile>
  );
}

function RecentCard({ d, className }: { d: DashboardDto; className?: string }) {
  return (
    <Tile
      className={className}
      title="Recently posted"
      description="Latest ledger entries"
      link={{ to: '/finance/journals', label: 'All journals' }}
    >
      {d.recent.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">Nothing posted yet.</p>
      ) : (
        <ul className="-mx-2 flex flex-col">
          {d.recent.map((r) => (
            <li key={r.entryId}>
              <Link
                to={`/finance/journals/${r.entryId}`}
                className="flex cursor-pointer items-center gap-3 rounded-xl px-2 py-2.5 transition-colors duration-200 hover:bg-surface"
              >
                <span
                  className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground"
                  aria-hidden
                >
                  <ReceiptText className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{r.description}</span>
                  <span className="block text-xs text-muted-foreground">
                    <span className="font-mono">{r.entryNumber}</span> · {sourceLabel(r.sourceType)}{' '}
                    · {formatDate(r.entryDate)}
                  </span>
                </span>
                <Money value={r.amount} className="text-sm font-semibold" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Tile>
  );
}

// ── System and security ─────────────────────────────────────────────────────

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
    <Tile
      title="Account security"
      description="Protects every financial record in BusinessOS."
      action={<ShieldCheck className="size-5 text-primary" aria-hidden />}
    >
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
              <Button asChild size="sm" variant="secondary" className="cursor-pointer">
                <Link to="/settings/security">Set up</Link>
              </Button>
            )
          }
        />
      </ul>
    </Tile>
  );
}

function SystemCard() {
  const q = useQuery({
    queryKey: ['system', 'status'],
    queryFn: () => api.get<SystemStatus>('/system/status'),
    refetchInterval: 60_000,
  });
  return (
    <Tile
      title="System status"
      description="Live from the API server."
      action={
        q.data && (
          <Badge tone={q.data.database.status === 'ok' ? 'success' : 'danger'}>
            {q.data.database.status === 'ok' ? (
              <CheckCircle2 aria-hidden />
            ) : (
              <CircleAlert aria-hidden />
            )}
            {q.data.database.status === 'ok' ? 'Operational' : 'Degraded'}
          </Badge>
        )
      }
    >
      {q.isPending ? (
        <Skeleton className="h-24 rounded-xl" />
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
            {q.data.database.latencyMs === null ? 'Unreachable' : `${q.data.database.latencyMs} ms`}
          </dd>
          <dt className="text-muted-foreground">API uptime · version</dt>
          <dd className="num text-right font-medium">
            {formatDuration(q.data.api.uptimeSeconds)} · {q.data.api.version}
          </dd>
        </dl>
      )}
    </Tile>
  );
}

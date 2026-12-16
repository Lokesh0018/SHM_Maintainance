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
  type WebsitePortfolioResponse,
} from '@businessos/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  CalendarClock,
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
  TriangleAlert,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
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
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { api, toQueryString } from '@/lib/api';
import { formatDate, formatDuration, formatINR } from '@/lib/format';
import { cn } from '@/lib/utils';
import { sourceLabel } from '@/features/finance/journal-status';

// Palette of the reference: one bright blue, one deep blue, soft blue-grey.
const BLUE = 'var(--primary)';
const DEEP = '#1d4f91';
const MIST = '#c9d7ec';

const longDate = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});
const compact = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 });
const rupeesCompact = (v: number) => `${v < 0 ? '−' : ''}₹${compact.format(Math.abs(v))}`;

export function DashboardPage() {
  const user = useCurrentUser();
  const firstName = user.name.split(' ')[0] ?? user.name;
  const canSeeFinance = hasPermission(user, PERMISSIONS.REPORTS_READ);
  return (
    <div>
      {canSeeFinance ? (
        <FinancialDashboard firstName={firstName} />
      ) : (
        <div className="flex flex-col gap-4">
          <Welcome firstName={firstName} />
          <div className="grid gap-4 lg:grid-cols-2">
            <SecurityPanel />
            {hasPermission(user, PERMISSIONS.SYSTEM_STATUS_READ) && <SystemPanel />}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Building blocks ─────────────────────────────────────────────────────────

/** Glassy white card with a large radius, as in the reference. */
function Panel({
  title,
  action,
  className,
  children,
  dark = false,
}: {
  title?: ReactNode;
  action?: ReactNode;
  className?: string | undefined;
  children: ReactNode;
  dark?: boolean;
}) {
  return (
    <section
      className={cn(
        'flex min-w-0 flex-col rounded-[1.75rem] p-5',
        dark
          ? 'bg-[linear-gradient(160deg,#1f4e8f_0%,#163a6c_100%)] text-white shadow-[0_18px_40px_-18px_rgb(22_58_108/0.7)]'
          : 'bg-white/80 shadow-[0_1px_2px_rgb(15_23_42/0.04),0_14px_34px_-18px_rgb(30_64_120/0.30)] ring-1 ring-white backdrop-blur',
        className,
      )}
    >
      {(title ?? action) && (
        <header className="mb-3 flex items-start justify-between gap-3">
          {typeof title === 'string' ? (
            <h2 className="text-lg font-normal tracking-tight">{title}</h2>
          ) : (
            title
          )}
          {action && <div className="flex shrink-0 items-center gap-1.5">{action}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

/** The round arrow button in each card's corner. */
function CornerLink({ to, label }: { to: string; label: string }) {
  return (
    <Link
      to={to}
      aria-label={label}
      className="grid size-9 cursor-pointer place-items-center rounded-full bg-white text-foreground shadow-[0_2px_8px_-2px_rgb(15_23_42/0.18)] ring-1 ring-border/60 transition-colors duration-200 hover:bg-primary hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <ArrowUpRight className="size-4" aria-hidden />
    </Link>
  );
}

function Welcome({ firstName, actions }: { firstName: string; actions?: ReactNode }) {
  return (
    <header className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
      <div className="min-w-0">
        <h1 className="text-4xl font-light tracking-tight text-foreground sm:text-5xl">
          Welcome in, {firstName}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">{longDate.format(new Date())}</p>
      </div>
      {actions}
    </header>
  );
}

// ── Financial dashboard ─────────────────────────────────────────────────────

function FinancialDashboard({ firstName }: { firstName: string }) {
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
  const showRenewals = hasPermission(user, PERMISSIONS.INFRA_READ);

  return (
    <div className="flex flex-col gap-5">
      <Welcome
        firstName={firstName}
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
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <Skeleton className="h-20 rounded-full md:col-span-2 xl:col-span-4" />
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-64 rounded-[1.75rem]" />
          ))}
          <Skeleton className="h-80 rounded-[1.75rem]" />
          <Skeleton className="h-80 rounded-[1.75rem] md:col-span-2" />
        </div>
      ) : q.isError ? (
        <Panel>
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        </Panel>
      ) : (
        <div
          className={cn(
            'flex flex-col gap-4',
            q.isPlaceholderData && 'opacity-60 transition-opacity',
          )}
        >
          <p className="-mt-3 text-xs text-muted-foreground">
            Figures from posted ledger entries, {formatDate(range.from)} – {formatDate(range.to)}.
          </p>
          <div className="flex flex-col gap-6 xl:flex-row xl:items-end xl:justify-between">
            <RevenuePills d={q.data} />
            <Counters showRenewals={showRenewals} />
          </div>
          <DashboardGrid d={q.data} showRenewals={showRenewals} />
        </div>
      )}
    </div>
  );
}

function DashboardGrid({ d, showRenewals }: { d: DashboardDto; showRenewals: boolean }) {
  const user = useCurrentUser();
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      <CashHero d={d} />
      <RevenueBars d={d} />
      <MarginDial d={d} />
      {showRenewals ? (
        <RenewalsPanel className="md:col-span-2 xl:col-span-1 xl:row-span-2" />
      ) : (
        <ExpensesPanel d={d} className="xl:row-span-2" />
      )}
      <MoneyPanel d={d} showExpenses={showRenewals} />
      <TrendPanel d={d} className="md:col-span-2 xl:col-span-2" />
      <RecentPanel d={d} className="md:col-span-2" />
      <SecurityPanel />
      {hasPermission(user, PERMISSIONS.SYSTEM_STATUS_READ) && <SystemPanel />}
    </div>
  );
}

// ── Top band: revenue pills and counters ────────────────────────────────────

/** Revenue share by business line as proportional pills (reference: Interviews / Hired / …). */
function RevenuePills({ d }: { d: DashboardDto }) {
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
  const revenue = Number(d.kpis.revenue);
  const margin = revenue > 0 ? (Number(d.kpis.netProfit) / revenue) * 100 : null;

  return (
    <section aria-labelledby="revenue-mix" className="min-w-0 flex-1">
      <h2
        id="revenue-mix"
        className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground"
      >
        Revenue mix
      </h2>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">No revenue recognised in this period.</p>
      ) : (
        <div className="flex items-end gap-2">
          <ul className="flex min-w-0 flex-1 items-end gap-2" aria-label="Revenue by business line">
            {items.map((v, i) => {
              const share = (v.amount / total) * 100;
              const isOther = v.name === 'Other';
              return (
                <li
                  key={v.name}
                  className="min-w-[72px]"
                  style={{ flexGrow: Math.max(share, 8), flexBasis: 0 }}
                  title={`${v.name}: ${formatINR(v.amount.toFixed(2))}`}
                >
                  <p className="mb-1.5 truncate px-1 text-xs text-muted-foreground">{v.name}</p>
                  <div
                    className={cn(
                      'flex h-11 items-center rounded-full px-4 text-sm font-medium',
                      isOther
                        ? 'bg-[repeating-linear-gradient(135deg,#ffffff_0_6px,#dbe5f3_6px_8px)] text-foreground ring-1 ring-white'
                        : i === 0
                          ? 'bg-primary text-white shadow-[0_8px_18px_-8px_rgb(27_111_209/0.7)]'
                          : 'bg-[#1d4f91] text-white',
                    )}
                  >
                    <span className="num">{share.toFixed(0)}%</span>
                    <span className="sr-only"> of revenue, {formatINR(v.amount.toFixed(2))}</span>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="shrink-0">
            <p className="mb-1.5 px-1 text-xs text-muted-foreground">Margin</p>
            <div className="flex h-11 items-center rounded-full bg-white/70 px-4 text-sm font-medium ring-1 ring-border">
              <span className="num">{margin === null ? '—' : `${margin.toFixed(0)}%`}</span>
              <span className="sr-only"> net profit margin</span>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function Counter({
  icon: Icon,
  label,
  value,
}: {
  icon: LucideIcon;
  label: string;
  value: number | null;
}) {
  return (
    <div className="min-w-[86px]">
      <p className="num text-5xl font-light leading-none tracking-tight">{value ?? '—'}</p>
      <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
        <span
          className="grid size-5 place-items-center rounded-md bg-white/80 text-primary"
          aria-hidden
        >
          <Icon className="size-3" />
        </span>
        {label}
      </p>
    </div>
  );
}

function Counters({ showRenewals }: { showRenewals: boolean }) {
  const user = useCurrentUser();
  const canClients = hasPermission(user, PERMISSIONS.CLIENTS_READ);
  const portfolio = useQuery({
    queryKey: ['infra', 'portfolio'],
    queryFn: () => api.get<WebsitePortfolioResponse>('/infrastructure/portfolio'),
    enabled: showRenewals,
  });
  const clients = useQuery({
    queryKey: ['clients', 'count'],
    queryFn: async () => (await api.list<unknown>('/clients?pageSize=1')).meta?.total ?? null,
    enabled: canClients,
  });
  const expiring = useExpiring(showRenewals);
  return (
    <section aria-label="Totals" className="flex shrink-0 gap-8">
      {showRenewals && (
        <Counter icon={Globe} label="Websites" value={portfolio.data?.summary.websites ?? null} />
      )}
      {canClients && <Counter icon={Users} label="Clients" value={clients.data ?? null} />}
      {showRenewals && (
        <Counter
          icon={CalendarClock}
          label="Due in 90 days"
          value={expiring.data ? expiring.data.length : null}
        />
      )}
    </section>
  );
}

// ── Row 1 cards ─────────────────────────────────────────────────────────────

/** Cash & bank balance hero: balance, the period's cash trend, money in and out. */
function CashHero({ d }: { d: DashboardDto }) {
  const k = d.kpis;
  const net = Number(k.netCashMovement);
  const balance = formatINR(k.cashBalance);
  const dot = balance.lastIndexOf('.');
  const whole = dot > 0 ? balance.slice(0, dot) : balance;
  const fraction = dot > 0 ? balance.slice(dot) : '';

  // Running net cash movement through the period (cash in − cash out, month by month).
  const points = d.monthly.reduce<number[]>(
    (acc, m) => [...acc, (acc.at(-1) ?? 0) + Number(m.cashIn) - Number(m.cashOut)],
    [],
  );
  const min = Math.min(0, ...points);
  const max = Math.max(0, ...points);
  const span = max - min || 1;
  const W = 240;
  const H = 56;
  const xy = points.map((v, i) => [
    points.length > 1 ? (i / (points.length - 1)) * W : W / 2,
    H - 4 - ((v - min) / span) * (H - 8),
  ]);
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x?.toFixed(1)},${y?.toFixed(1)}`).join(' ');
  const last = xy.at(-1);

  return (
    <section className="relative flex min-h-[260px] flex-col overflow-hidden rounded-[1.75rem] bg-[radial-gradient(130%_100%_at_20%_0%,#9fc3f3_0%,#4f8bd8_45%,#1d4f91_100%)] p-5 text-white shadow-[0_18px_40px_-18px_rgb(29_79_145/0.65)]">
      {/* Decorative rings */}
      <span
        className="pointer-events-none absolute -right-16 -top-16 size-56 rounded-full border-[28px] border-white/10"
        aria-hidden
      />
      <span
        className="pointer-events-none absolute -right-4 -top-4 size-24 rounded-full border border-white/20"
        aria-hidden
      />

      <header className="relative flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="grid size-8 shrink-0 place-items-center rounded-full bg-white/20 ring-1 ring-white/40 backdrop-blur"
            aria-hidden
          >
            <Landmark className="size-4" />
          </span>
          <h2 className="truncate whitespace-nowrap text-[15px] font-normal">
            Cash &amp; bank<span className="sr-only"> balance</span>
          </h2>
        </div>
        <Link
          to="/sales"
          aria-label="Open sales"
          className="grid size-9 cursor-pointer place-items-center rounded-full bg-white/15 ring-1 ring-white/40 transition-colors duration-200 hover:bg-white hover:text-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <ArrowUpRight className="size-4" aria-hidden />
        </Link>
      </header>

      <div className="relative mt-4">
        <p className="num flex items-baseline font-light tracking-tight">
          <span className="text-[2.1rem] leading-none">{whole}</span>
          <span className="text-lg text-white/70">{fraction}</span>
        </p>
        <p className="mt-2 flex items-center gap-2 text-xs text-white/85">
          <span
            className={cn(
              'num inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium',
              net < 0 ? 'bg-red-500/80 text-white' : 'bg-white text-deep',
            )}
          >
            {net < 0 ? (
              <TrendingDown className="size-3" aria-hidden />
            ) : (
              <TrendingUp className="size-3" aria-hidden />
            )}
            {net < 0 ? '−' : '+'}
            {rupeesCompact(Math.abs(net))}
          </span>
          net this period
        </p>
        <p className="mt-1 text-[11px] text-white/70">As of {formatDate(d.to)}</p>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="relative mt-3 h-14 w-full"
        role="img"
        aria-label="Running net cash movement through the period"
      >
        <defs>
          <linearGradient id="cash-hero-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="white" stopOpacity={0.35} />
            <stop offset="100%" stopColor="white" stopOpacity={0} />
          </linearGradient>
        </defs>
        {xy.length > 1 && (
          <>
            <path d={`${line} L${W},${H} L0,${H} Z`} fill="url(#cash-hero-fill)" />
            <path
              d={line}
              fill="none"
              stroke="white"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          </>
        )}
        {last && (
          <circle
            cx={last[0]}
            cy={last[1]}
            r={3.5}
            fill="white"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>

      <dl className="relative mt-auto grid grid-cols-2 gap-2 pt-3">
        <div className="rounded-2xl bg-white/15 px-3 py-2 ring-1 ring-white/25 backdrop-blur">
          <dt className="flex items-center gap-1 text-[11px] text-white/80">
            <ArrowDownLeft className="size-3" aria-hidden /> Money in
          </dt>
          <dd className="num truncate text-sm font-medium">
            {rupeesCompact(Number(k.cashReceived))}
          </dd>
        </div>
        <div className="rounded-2xl bg-white/15 px-3 py-2 ring-1 ring-white/25 backdrop-blur">
          <dt className="flex items-center gap-1 text-[11px] text-white/80">
            <ArrowUpRight className="size-3" aria-hidden /> Money out
          </dt>
          <dd className="num truncate text-sm font-medium">{rupeesCompact(Number(k.cashPaid))}</dd>
        </div>
      </dl>
    </section>
  );
}

/** Revenue with thin per-month bars and a callout on the best month (reference "Progress"). */
function RevenueBars({ d }: { d: DashboardDto }) {
  const months = d.monthly.slice(-7);
  const values = months.map((m) => Number(m.revenue));
  const max = Math.max(...values, 0);
  const best = max > 0 ? values.indexOf(max) : -1;
  return (
    <Panel title="Revenue" action={<CornerLink to="/sales" label="Open sales" />}>
      <div className="flex items-end gap-3">
        <p className="num text-4xl font-light tracking-tight">
          {rupeesCompact(Number(d.kpis.revenue))}
        </p>
        <p className="pb-1 text-xs leading-tight text-muted-foreground">
          Recognised
          <br />
          in the period
        </p>
      </div>
      <ul
        className="mt-auto flex h-32 items-end justify-between gap-2 pt-8"
        aria-label="Revenue per month"
      >
        {months.map((m, i) => {
          const v = values[i] ?? 0;
          const h = max > 0 ? Math.max((v / max) * 100, 6) : 6;
          return (
            <li
              key={m.month}
              className="relative flex h-full flex-1 flex-col items-center justify-end"
            >
              {i === best && (
                <span className="num absolute -top-7 whitespace-nowrap rounded-full bg-primary px-2 py-0.5 text-[11px] font-medium text-white shadow">
                  {rupeesCompact(v)}
                </span>
              )}
              <span
                className="w-1.5 rounded-full"
                style={{
                  height: `${h}%`,
                  background: v === 0 ? '#e2e8f0' : i === best ? BLUE : DEEP,
                }}
                title={`${m.label}: ${formatINR(m.revenue)}`}
                aria-hidden
              />
              <span className="mt-2 text-[11px] text-muted-foreground" aria-hidden>
                {m.label.slice(0, 1)}
              </span>
              <span className="sr-only">
                {m.label}: {formatINR(m.revenue)}
              </span>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

/** Profit margin dial with tick marks (reference "Time tracker"). */
function MarginDial({ d }: { d: DashboardDto }) {
  const revenue = Number(d.kpis.revenue);
  const profit = Number(d.kpis.netProfit);
  const margin = revenue > 0 ? (profit / revenue) * 100 : null;
  const pct = margin === null ? 0 : Math.max(0, Math.min(100, margin));
  const r = 62;
  const c = 2 * Math.PI * r;
  return (
    <Panel title="Profit margin" action={<CornerLink to="/purchases" label="Open expenses" />}>
      <div className="relative mx-auto grid size-44 place-items-center">
        <svg viewBox="0 0 160 160" className="absolute inset-0 size-full -rotate-90" aria-hidden>
          {Array.from({ length: 60 }, (_, i) => {
            const a = (i / 60) * 2 * Math.PI;
            return (
              <line
                key={i}
                x1={80 + Math.cos(a) * 76}
                y1={80 + Math.sin(a) * 76}
                x2={80 + Math.cos(a) * (i % 5 === 0 ? 70 : 73)}
                y2={80 + Math.sin(a) * (i % 5 === 0 ? 70 : 73)}
                stroke="#94a3b8"
                strokeWidth={1}
                strokeLinecap="round"
              />
            );
          })}
          <circle cx="80" cy="80" r={r} fill="none" stroke="#e8eef7" strokeWidth="10" />
          <circle
            cx="80"
            cy="80"
            r={r}
            fill="none"
            stroke={BLUE}
            strokeWidth="10"
            strokeLinecap="round"
            strokeDasharray={`${(pct / 100) * c} ${c}`}
          />
        </svg>
        <div className="text-center">
          <p className="num text-3xl font-light tracking-tight">
            {margin === null ? '—' : `${margin.toFixed(1)}%`}
          </p>
          <p className="text-[11px] text-muted-foreground">of revenue kept</p>
        </div>
      </div>
      <div className="mt-4 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{profit < 0 ? 'Net loss' : 'Net profit'}</p>
          <p className="num truncate text-sm font-semibold">{formatINR(d.kpis.netProfit)}</p>
        </div>
        <span
          className="grid size-10 shrink-0 place-items-center rounded-full bg-[#1d4f91] text-white"
          aria-hidden
        >
          <Wallet className="size-4" />
        </span>
      </div>
    </Panel>
  );
}

// ── Renewals (reference "Onboarding" + dark task list) ──────────────────────

const ASSET_ICON: Record<AssetType, LucideIcon> = {
  DOMAIN: Globe,
  HOSTING: HardDrive,
  SSL: Lock,
  SERVER: Server,
};
const SEGMENT_STYLES = [
  'bg-primary text-white',
  'bg-[#1d4f91] text-white',
  'bg-[#9fb3cf] text-white',
  'bg-[#c9d7ec] text-foreground',
];

function useExpiring(enabled = true) {
  return useQuery({
    queryKey: ['infra', 'expiring', 'dashboard'],
    queryFn: async () =>
      (await api.get<ExpiringReportDto>('/infrastructure/expiring?days=90')).assets.filter(
        (a) => a.status === 'ACTIVE',
      ),
    enabled,
  });
}

function RenewalsPanel({ className }: { className?: string }) {
  const q = useExpiring();
  const active = q.data ?? [];
  const byType = (['DOMAIN', 'SSL', 'HOSTING', 'SERVER'] as const)
    .map((t) => ({
      type: t,
      label: ASSET_TYPE_LABELS[t],
      count: active.filter((a) => a.type === t).length,
    }))
    .filter((x) => x.count > 0)
    .sort((a, b) => b.count - a.count);
  const total = active.length;
  const urgent = active.slice(0, 7);
  const overdue = active.filter((a) => a.daysLeft < 0).length;

  return (
    <Panel
      className={className}
      title={
        <div>
          <h2 className="text-lg font-normal tracking-tight">Renewals</h2>
          <p className="text-xs text-muted-foreground">Due in the next 90 days</p>
        </div>
      }
      action={<p className="num text-4xl font-light tracking-tight">{q.data ? total : '—'}</p>}
    >
      {q.isPending ? (
        <Skeleton className="h-72 rounded-2xl" />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : total === 0 ? (
        <div className="grid flex-1 place-items-center py-10 text-center">
          <CheckCircle2 className="mx-auto size-8 text-success" aria-hidden />
          <p className="mt-2 text-sm font-medium">Nothing due in the next 90 days</p>
        </div>
      ) : (
        <>
          <ul className="flex gap-1.5" aria-label="Due renewals by type">
            {byType.map((t, i) => (
              <li key={t.type} className="min-w-[76px]" style={{ flexGrow: t.count, flexBasis: 0 }}>
                <p className="num mb-1 border-l border-border pl-1.5 text-[11px] text-muted-foreground">
                  {t.count}
                </p>
                <div
                  className={cn(
                    'flex h-9 items-center truncate rounded-xl px-3 text-xs font-medium',
                    SEGMENT_STYLES[i],
                  )}
                >
                  {t.label}
                </div>
              </li>
            ))}
          </ul>

          <div className="relative mt-5 flex-1">
            <div
              className="absolute inset-x-3 -top-2 h-6 rounded-t-[1.5rem] bg-[#3b5f93]/60"
              aria-hidden
            />
            <div className="relative flex h-full flex-col rounded-[1.5rem] bg-[linear-gradient(160deg,#1f4e8f_0%,#163a6c_100%)] p-4 text-white shadow-[0_18px_40px_-18px_rgb(22_58_108/0.7)]">
              <div className="mb-3 flex items-baseline justify-between">
                <h3 className="text-base font-normal">Most urgent</h3>
                <p className="num text-2xl font-light">
                  {overdue}/{total}
                  <span className="sr-only"> already expired</span>
                </p>
              </div>
              <ul className="flex flex-col gap-1">
                {urgent.map((a) => {
                  const Icon = ASSET_ICON[a.type];
                  const expired = a.daysLeft < 0;
                  return (
                    <li key={`${a.type}-${a.id}`}>
                      <Link
                        to={a.website ? `/infrastructure/websites/${a.website.id}` : '/websites'}
                        className="flex cursor-pointer items-center gap-2.5 rounded-2xl px-1.5 py-1.5 transition-colors duration-200 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white"
                      >
                        <span
                          className="grid size-8 shrink-0 place-items-center rounded-full bg-white/10 ring-1 ring-white/15"
                          aria-hidden
                        >
                          <Icon className="size-3.5" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm">{a.name}</span>
                          <span className="block truncate text-[11px] text-white/60">
                            {formatDate(a.expiresOn)}
                          </span>
                        </span>
                        {expired ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-red-500/90 px-2 py-0.5 text-[11px] font-medium">
                            <TriangleAlert className="size-3" aria-hidden />
                            {Math.abs(a.daysLeft)}d<span className="sr-only"> ago, expired</span>
                          </span>
                        ) : (
                          <span className="num rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-[#1d4f91]">
                            {a.daysLeft}d<span className="sr-only"> left</span>
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
              <Link
                to="/websites"
                className="mt-auto cursor-pointer pt-3 text-center text-xs font-medium text-white/80 underline-offset-4 hover:text-white hover:underline"
              >
                View all websites
              </Link>
            </div>
          </div>
        </>
      )}
    </Panel>
  );
}

// ── Row 2: money accordion and trend chart ──────────────────────────────────

function AccordionRow({
  label,
  value,
  hint,
  children,
}: {
  label: string;
  value: string;
  hint?: ReactNode;
  children?: ReactNode;
}) {
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-sm">{label}</span>
        {hint && <span className="block text-[11px]">{hint}</span>}
      </span>
      <Money value={value} className="text-sm font-semibold" />
    </>
  );
  if (!children)
    return (
      <li className="flex items-center gap-3 border-b border-border/60 py-3 last:border-0">
        {body}
      </li>
    );
  return (
    <li className="border-b border-border/60 last:border-0">
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-3 py-3 [&::-webkit-details-marker]:hidden">
          {body}
          <ChevronDown
            className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180"
            aria-hidden
          />
        </summary>
        <div className="pb-3">{children}</div>
      </details>
    </li>
  );
}

function BucketList({ buckets }: { buckets: BucketAmounts }) {
  const total = Number(buckets.total);
  if (total === 0) return <p className="text-xs text-muted-foreground">Nothing outstanding.</p>;
  return (
    <ul className="space-y-1.5 rounded-2xl bg-surface/70 p-3">
      {AGEING_BUCKETS.map((b) => (
        <li key={b} className="flex items-center justify-between gap-3 text-xs">
          <span className="text-muted-foreground">{AGEING_LABELS[b]}</span>
          <Money value={buckets[b]} className="font-medium" />
        </li>
      ))}
    </ul>
  );
}

function MoneyPanel({ d, showExpenses }: { d: DashboardDto; showExpenses: boolean }) {
  const k = d.kpis;
  const topExpenses = d.expensesByAccount.filter((v) => Number(v.amount) > 0).slice(0, 5);
  return (
    <Panel title="Money position">
      <ul>
        <AccordionRow label="Cash received" value={k.cashReceived} />
        <AccordionRow label="Cash paid" value={k.cashPaid} />
        <AccordionRow
          label="Receivables"
          value={k.receivables}
          hint={
            k.overdueReceivables === '0.00' ? (
              <span className="text-success">Nothing overdue</span>
            ) : (
              <span className="text-danger">{formatINR(k.overdueReceivables)} overdue</span>
            )
          }
        >
          <BucketList buckets={d.receivablesAgeing} />
          <Link
            to="/sales?tab=receivables"
            className="mt-2 inline-block cursor-pointer text-xs font-medium text-primary hover:underline"
          >
            Receivables details
          </Link>
        </AccordionRow>
        <AccordionRow label="Payables" value={k.payables}>
          <BucketList buckets={d.payablesAgeing} />
        </AccordionRow>
        {showExpenses && (
          <AccordionRow label="Expenses" value={k.expenses}>
            {topExpenses.length === 0 ? (
              <p className="text-xs text-muted-foreground">No expenses recognised.</p>
            ) : (
              <ul className="space-y-1.5 rounded-2xl bg-surface/70 p-3">
                {topExpenses.map((v) => (
                  <li key={v.name} className="flex items-center justify-between gap-3 text-xs">
                    <span className="truncate text-muted-foreground">{v.name}</span>
                    <Money value={v.amount} className="font-medium" />
                  </li>
                ))}
              </ul>
            )}
          </AccordionRow>
        )}
      </ul>
    </Panel>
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
    <div className="rounded-2xl bg-[#163a6c] px-3.5 py-2.5 text-xs text-white shadow-xl">
      <p className="mb-1.5 font-medium text-white/80">{label}</p>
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

const axisTick = { fill: 'var(--muted-foreground)', fontSize: 11 };

type Trend = 'revenue' | 'cash';

function TrendPanel({ d, className }: { d: DashboardDto; className?: string }) {
  const [view, setView] = useState<Trend>('revenue');
  const [table, setTable] = useState(false);
  const cols =
    view === 'revenue'
      ? ([
          { key: 'revenue', label: 'Revenue', color: BLUE },
          { key: 'expenses', label: 'Expenses', color: MIST },
        ] as const)
      : ([
          { key: 'cashIn', label: 'Cash in', color: BLUE },
          { key: 'cashOut', label: 'Cash out', color: DEEP },
        ] as const);
  const data = d.monthly.map((m) => ({
    label: m.label,
    [cols[0].label]: Number(m[cols[0].key]),
    [cols[1].label]: Number(m[cols[1].key]),
  }));

  return (
    <Panel
      className={className}
      title={
        <div role="group" aria-label="Chart" className="flex gap-1 rounded-full bg-surface/80 p-1">
          {(
            [
              ['revenue', 'Revenue vs expenses'],
              ['cash', 'Cash flow'],
            ] as const
          ).map(([v, l]) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => setView(v)}
              className={cn(
                'cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                view === v
                  ? 'bg-white text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {l}
            </button>
          ))}
        </div>
      }
      action={
        <Button
          variant="ghost"
          size="icon-sm"
          className="cursor-pointer rounded-full"
          aria-pressed={table}
          aria-label={table ? 'Show chart' : 'Show as table'}
          onClick={() => setTable((t) => !t)}
        >
          {table ? <BarChart3 /> : <Table2 />}
        </Button>
      }
    >
      <div className="mb-2 flex gap-4">
        {cols.map((c) => (
          <span
            key={c.key}
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"
          >
            <span className="size-2.5 rounded-full" style={{ background: c.color }} aria-hidden />
            {c.label}
          </span>
        ))}
      </div>
      {table ? (
        <div className="max-h-72 overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white text-left text-xs uppercase tracking-wide text-muted-foreground">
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
      ) : (
        <div
          className="h-64"
          role="img"
          aria-label={`Monthly ${cols[0].label.toLowerCase()} and ${cols[1].label.toLowerCase()} chart. Use the table button for exact values.`}
        >
          <ResponsiveContainer width="100%" height="100%">
            {view === 'revenue' ? (
              <BarChart
                data={data}
                barGap={4}
                barCategoryGap="34%"
                margin={{ top: 8, right: 4, left: 0, bottom: 0 }}
              >
                <CartesianGrid vertical={false} stroke="#e3eaf4" strokeDasharray="4 6" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axisTick} />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  tick={axisTick}
                  width={48}
                  tickFormatter={(v: number) => rupeesCompact(v)}
                />
                <Tooltip content={<ChartTooltip />} cursor={{ fill: '#eaf1fb', radius: 12 }} />
                <Bar dataKey="Revenue" fill={BLUE} radius={[999, 999, 999, 999]} maxBarSize={10} />
                <Bar dataKey="Expenses" fill={MIST} radius={[999, 999, 999, 999]} maxBarSize={10} />
              </BarChart>
            ) : (
              <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="dash-in" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.25} />
                    <stop offset="100%" stopColor="var(--primary)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="#e3eaf4" strokeDasharray="4 6" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tick={axisTick} />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  tick={axisTick}
                  width={48}
                  tickFormatter={(v: number) => rupeesCompact(v)}
                />
                <Tooltip
                  content={<ChartTooltip />}
                  cursor={{ stroke: BLUE, strokeWidth: 1.5, strokeDasharray: '4 4' }}
                />
                <Area
                  type="monotone"
                  dataKey="Cash in"
                  stroke={BLUE}
                  strokeWidth={2}
                  fill="url(#dash-in)"
                  activeDot={{ r: 5, strokeWidth: 2, stroke: 'white' }}
                />
                <Area
                  type="monotone"
                  dataKey="Cash out"
                  stroke={DEEP}
                  strokeWidth={2}
                  fill="none"
                  activeDot={{ r: 5, strokeWidth: 2, stroke: 'white' }}
                />
              </AreaChart>
            )}
          </ResponsiveContainer>
        </div>
      )}
    </Panel>
  );
}

function ExpensesPanel({ d, className }: { d: DashboardDto; className?: string }) {
  const items = d.expensesByAccount.filter((v) => Number(v.amount) > 0).slice(0, 6);
  const max = Math.max(...items.map((v) => Number(v.amount)), 0);
  return (
    <Panel
      className={className}
      title="Top expenses"
      action={<CornerLink to="/purchases" label="Open purchases" />}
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
              <div className="mt-1.5 h-2 rounded-full bg-[#e8eef7]" aria-hidden>
                <div
                  className="h-2 rounded-full bg-[#1d4f91]"
                  style={{ width: `${max ? (Number(v.amount) / max) * 100 : 0}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

// ── Row 3: recent, security, system ─────────────────────────────────────────

function RecentPanel({ d, className }: { d: DashboardDto; className?: string }) {
  return (
    <Panel className={className} title="Recently posted">
      {d.recent.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">Nothing posted yet.</p>
      ) : (
        <ul className="-mx-2 flex flex-col">
          {d.recent.slice(0, 6).map((r) => (
            <li key={r.entryId} className="flex items-center gap-3 rounded-2xl px-2 py-2">
              <span
                className="grid size-9 shrink-0 place-items-center rounded-full bg-[#eaf1fb] text-primary"
                aria-hidden
              >
                <ReceiptText className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{r.description}</span>
                <span className="block truncate text-[11px] text-muted-foreground">
                  <span className="font-mono">{r.entryNumber}</span> · {sourceLabel(r.sourceType)} ·{' '}
                  {formatDate(r.entryDate)}
                </span>
              </span>
              <Money value={r.amount} className="text-sm font-semibold" />
            </li>
          ))}
        </ul>
      )}
    </Panel>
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
        <p className="text-sm">{label}</p>
        <p className="text-xs text-muted-foreground">{detail}</p>
      </div>
      {action}
    </li>
  );
}

function SecurityPanel() {
  const user = useCurrentUser();
  return (
    <Panel
      title="Account security"
      action={<ShieldCheck className="size-5 text-primary" aria-hidden />}
    >
      <ul className="divide-y divide-border/60">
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
              <Button asChild size="sm" variant="secondary" className="cursor-pointer rounded-full">
                <Link to="/settings/security">Set up</Link>
              </Button>
            )
          }
        />
      </ul>
    </Panel>
  );
}

function SystemPanel() {
  const q = useQuery({
    queryKey: ['system', 'status'],
    queryFn: () => api.get<SystemStatus>('/system/status'),
    refetchInterval: 60_000,
  });
  const ok = q.data?.database.status === 'ok';
  return (
    <Panel
      title="System status"
      action={
        q.data && (
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium',
              ok ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger',
            )}
          >
            {ok ? (
              <CheckCircle2 className="size-3" aria-hidden />
            ) : (
              <CircleAlert className="size-3" aria-hidden />
            )}
            {ok ? 'Operational' : 'Degraded'}
          </span>
        )
      }
    >
      {q.isPending ? (
        <Skeleton className="h-24 rounded-2xl" />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <dt className="text-muted-foreground">Business date</dt>
          <dd className="num text-right">{formatDate(q.data.businessDate)}</dd>
          <dt className="text-muted-foreground">Financial year</dt>
          <dd className="num text-right">FY {q.data.financialYear}</dd>
          <dt className="text-muted-foreground">Database</dt>
          <dd className="num text-right">
            {q.data.database.latencyMs === null ? 'Unreachable' : `${q.data.database.latencyMs} ms`}
          </dd>
          <dt className="text-muted-foreground">Uptime · version</dt>
          <dd className="num text-right">
            {formatDuration(q.data.api.uptimeSeconds)} · {q.data.api.version}
          </dd>
        </dl>
      )}
    </Panel>
  );
}

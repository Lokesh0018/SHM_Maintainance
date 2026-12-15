import {
  type AssetType,
  type BillingCycle,
  type WebsitePortfolioDto,
  type WebsitePortfolioResponse,
} from '@businessos/shared';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  CalendarClock,
  ExternalLink,
  Globe,
  HardDrive,
  Lock,
  RefreshCw,
  Search,
  Server,
  Settings2,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Money } from '@/components/finance/money';
import { ErrorState } from '@/components/states';
import { Tile } from '@/components/tile';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { formatDate, formatINR } from '@/lib/format';
import { cn } from '@/lib/utils';
import { ExpiryBadge } from '@/features/infrastructure/common';

// ── Derived rows ────────────────────────────────────────────────────────────

const CYCLE_SUFFIX: Record<BillingCycle, string> = {
  MONTHLY: '/ month',
  QUARTERLY: '/ quarter',
  ANNUAL: '/ year',
  BIENNIAL: '/ 2 years',
  ONE_TIME: 'one-time',
  OTHER: '',
};

const TYPE_META: Record<AssetType, { label: string; icon: LucideIcon }> = {
  DOMAIN: { label: 'Domain', icon: Globe },
  HOSTING: { label: 'Hosting', icon: HardDrive },
  SSL: { label: 'SSL', icon: Lock },
  SERVER: { label: 'Server', icon: Server },
};

interface AssetRow {
  key: string;
  type: AssetType;
  name: string;
  detail: string | null;
  price: string | null;
  priceSuffix: string;
  expiresOn: string | null;
  daysLeft: number | null;
  autoRenew: boolean;
  status: 'ACTIVE' | 'CANCELLED';
  website: WebsitePortfolioDto;
}

function assetRows(w: WebsitePortfolioDto): AssetRow[] {
  return [
    ...w.domains.map((d) => ({
      key: `D-${d.id}`,
      type: 'DOMAIN' as const,
      name: d.name,
      detail: d.registrar ? `Registrar: ${d.registrar}` : null,
      price: d.renewalCost,
      priceSuffix: '/ year',
      expiresOn: d.expiresOn,
      daysLeft: d.daysLeft,
      autoRenew: d.autoRenew,
      status: d.status,
      website: w,
    })),
    ...w.hosting.map((h) => ({
      key: `H-${h.id}`,
      type: 'HOSTING' as const,
      name: h.plan ? `${h.provider} · ${h.plan}` : h.provider,
      detail: h.startDate ? `Since ${formatDate(h.startDate)}` : null,
      price: h.cost,
      priceSuffix: CYCLE_SUFFIX[h.billingCycle],
      expiresOn: h.expiresOn,
      daysLeft: h.daysLeft,
      autoRenew: h.autoRenew,
      status: h.status,
      website: w,
    })),
    ...w.ssl.map((c) => ({
      key: `S-${c.id}`,
      type: 'SSL' as const,
      name: c.commonName,
      detail: c.issuer,
      price: null,
      priceSuffix: '',
      expiresOn: c.expiresOn,
      daysLeft: c.daysLeft,
      autoRenew: c.autoRenew,
      status: c.status,
      website: w,
    })),
    ...w.servers.map((v) => ({
      key: `V-${v.id}`,
      type: 'SERVER' as const,
      name: v.name,
      detail: [v.provider, v.plan, v.region].filter(Boolean).join(' · ') || null,
      price: v.cost,
      priceSuffix: CYCLE_SUFFIX[v.billingCycle],
      expiresOn: v.expiresOn,
      daysLeft: v.daysLeft,
      autoRenew: v.autoRenew,
      status: v.status,
      website: w,
    })),
  ];
}

function hostOf(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Subdomains: host names seen on websites and SSL certificates that sit under a registered domain
 * (www. excluded). Maps each registered domain to its subdomains.
 */
function subdomainIndex(sites: WebsitePortfolioDto[]): Map<string, string[]> {
  const domains = sites.flatMap((w) => w.domains.map((d) => d.name.toLowerCase()));
  const hosts = new Set<string>();
  for (const w of sites) {
    const h = hostOf(w.primaryUrl);
    if (h) hosts.add(h);
    for (const c of w.ssl) hosts.add(c.commonName.toLowerCase());
  }
  const index = new Map<string, string[]>();
  for (const d of domains) {
    const subs = [...hosts]
      .filter((h) => h.endsWith(`.${d}`) && h !== `www.${d}`)
      .sort((a, b) => a.localeCompare(b));
    index.set(d, subs);
  }
  return index;
}

const SITE_PAGE = 12;
const ROW_PAGE = 25;

type Filter = 'all' | 'due' | 'expired' | 'manual';
const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'due', label: 'Due in 30 days' },
  { value: 'expired', label: 'Expired' },
  { value: 'manual', label: 'Manual renewal' },
];

function matchesFilter(r: AssetRow, f: Filter): boolean {
  if (r.status !== 'ACTIVE') return f === 'all';
  if (f === 'due') return r.daysLeft !== null && r.daysLeft >= 0 && r.daysLeft <= 30;
  if (f === 'expired') return r.daysLeft !== null && r.daysLeft < 0;
  if (f === 'manual') return !r.autoRenew && r.expiresOn !== null;
  return true;
}

// ── Page ────────────────────────────────────────────────────────────────────

export function WebsitesOverviewPage() {
  const q = useQuery({
    queryKey: ['infra', 'portfolio'],
    queryFn: () => api.get<WebsitePortfolioResponse>('/infrastructure/portfolio'),
  });
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [showAllSites, setShowAllSites] = useState(false);

  const sites = useMemo(() => q.data?.websites ?? [], [q.data]);
  const subs = useMemo(() => subdomainIndex(sites), [sites]);
  const needle = search.trim().toLowerCase();
  const visibleSites = sites.filter((w) => {
    const rows = assetRows(w).filter((r) => matchesFilter(r, filter));
    if (filter !== 'all' && rows.length === 0) return false;
    if (!needle) return true;
    const hay = [
      w.name,
      w.primaryUrl ?? '',
      w.client?.name ?? '',
      ...assetRows(w).map((r) => r.name),
    ]
      .join(' ')
      .toLowerCase();
    return hay.includes(needle);
  });
  const schedule = visibleSites
    .flatMap(assetRows)
    .filter((r) => matchesFilter(r, filter))
    .sort((a, b) => (a.daysLeft ?? 99_999) - (b.daysLeft ?? 99_999));

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Websites</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Every client website with its domains, subdomains, hosting, SSL and servers: plans,
            prices, expiry and renewal.
          </p>
        </div>
        <Button asChild variant="secondary" className="cursor-pointer">
          <Link to="/infrastructure/websites">
            <Settings2 aria-hidden /> Manage websites
          </Link>
        </Button>
      </header>

      {q.isPending ? (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-[132px] rounded-2xl" />
          ))}
          <Skeleton className="h-96 rounded-2xl sm:col-span-2 xl:col-span-4" />
        </div>
      ) : q.isError ? (
        <Tile>
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        </Tile>
      ) : (
        <>
          <Summary data={q.data} subdomainCount={[...subs.values()].flat().length} />

          <div className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-surface-raised p-3 shadow-xs md:flex-row md:items-center md:justify-between">
            <div className="relative md:w-80">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                type="search"
                aria-label="Search websites, clients and domains"
                placeholder="Search websites, clients, domains…"
                className="pl-9"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div role="group" aria-label="Filter" className="flex flex-wrap gap-1">
              {FILTERS.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  aria-pressed={filter === f.value}
                  onClick={() => setFilter(f.value)}
                  className={cn(
                    'cursor-pointer rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                    filter === f.value
                      ? 'bg-navy text-white'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {visibleSites.length === 0 ? (
            <Tile>
              <div className="py-12 text-center">
                <Globe className="mx-auto size-8 text-muted-foreground" aria-hidden />
                <p className="mt-2 font-medium">
                  {sites.length === 0 ? 'No websites yet' : 'Nothing matches'}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {sites.length === 0
                    ? 'Add a website with its domain and hosting under Manage websites.'
                    : 'Try another search or filter.'}
                </p>
              </div>
            </Tile>
          ) : (
            <>
              <section aria-label="Websites" className="grid gap-5 xl:grid-cols-2">
                {(showAllSites ? visibleSites : visibleSites.slice(0, SITE_PAGE)).map((w) => (
                  <WebsiteCard key={w.id} w={w} subs={subs} filter={filter} />
                ))}
              </section>
              {!showAllSites && visibleSites.length > SITE_PAGE && (
                <Button
                  variant="secondary"
                  className="mx-auto cursor-pointer"
                  onClick={() => setShowAllSites(true)}
                >
                  Show all {visibleSites.length} websites
                </Button>
              )}
              <RenewalSchedule rows={schedule} />
            </>
          )}
        </>
      )}
    </div>
  );
}

// ── Summary ─────────────────────────────────────────────────────────────────

function Summary({
  data,
  subdomainCount,
}: {
  data: WebsitePortfolioResponse;
  subdomainCount: number;
}) {
  const s = data.summary;
  return (
    <section aria-label="Summary" className="grid grid-cols-2 gap-3 sm:gap-5 xl:grid-cols-4">
      <div className="col-span-2 flex flex-col justify-between rounded-2xl bg-[linear-gradient(135deg,var(--primary)_0%,#174f9e_55%,var(--navy)_120%)] p-5 xl:col-span-1 text-white shadow-[0_12px_32px_-12px_rgb(27_111_209/0.55)]">
        <span
          className="grid size-11 place-items-center rounded-xl bg-white text-primary"
          aria-hidden
        >
          <Wallet className="size-5" />
        </span>
        <div className="mt-4">
          <p className="text-sm font-medium text-white/85">Yearly running cost</p>
          <p className="num text-[26px] font-bold leading-tight tracking-tight">
            {formatINR(s.annualCost)}
          </p>
          <p className="text-xs text-white/75">Active domains, hosting and servers</p>
        </div>
      </div>
      <SummaryCard
        icon={Globe}
        label="Websites"
        value={String(s.websites)}
        caption={`${String(s.domains)} domains · ${String(subdomainCount)} subdomains`}
      />
      <SummaryCard
        icon={CalendarClock}
        label="Due in 30 days"
        value={String(s.dueIn30Days.count)}
        caption={
          s.dueIn30Days.count === 0
            ? 'Nothing due soon'
            : `${formatINR(s.dueIn30Days.cost)} to renew`
        }
        tone={s.dueIn30Days.count > 0 ? 'warning' : undefined}
      />
      <SummaryCard
        icon={s.expired > 0 ? AlertTriangle : RefreshCw}
        label={s.expired > 0 ? 'Expired' : 'Manual renewals'}
        value={String(s.expired > 0 ? s.expired : s.manualRenewal)}
        caption={
          s.expired > 0
            ? `${String(s.manualRenewal)} set to renew manually`
            : `${String(s.hosting)} hosting · ${String(s.ssl)} SSL · ${String(s.servers)} servers`
        }
        tone={s.expired > 0 ? 'danger' : undefined}
      />
    </section>
  );
}

function SummaryCard({
  icon: Icon,
  label,
  value,
  caption,
  tone,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  caption: string;
  tone?: 'warning' | 'danger' | undefined;
}) {
  return (
    <div className="flex flex-col justify-between rounded-2xl border border-border/70 bg-surface-raised p-4 sm:p-5 shadow-[0_1px_2px_rgb(15_23_42/0.04),0_8px_24px_-12px_rgb(15_23_42/0.10)]">
      <span
        className={cn(
          'grid size-11 place-items-center rounded-xl',
          tone === 'danger'
            ? 'bg-danger-soft text-danger'
            : tone === 'warning'
              ? 'bg-warning-soft text-warning'
              : 'bg-primary-soft text-primary',
        )}
        aria-hidden
      >
        <Icon className="size-5" />
      </span>
      <div className="mt-4">
        <p className="text-sm font-medium text-muted-foreground">{label}</p>
        <p className="num text-[22px] font-bold leading-tight tracking-tight sm:text-[26px]">
          {value}
        </p>
        <p className="text-xs text-muted-foreground">{caption}</p>
      </div>
    </div>
  );
}

// ── Website card ────────────────────────────────────────────────────────────

function WebsiteCard({
  w,
  subs,
  filter,
}: {
  w: WebsitePortfolioDto;
  subs: Map<string, string[]>;
  filter: Filter;
}) {
  const host = hostOf(w.primaryUrl);
  const parent = host
    ? [...subs.entries()].find(([, list]) => list.includes(host))?.[0]
    : undefined;
  const rows = assetRows(w).filter((r) => matchesFilter(r, filter));
  const byType = (t: AssetType) => rows.filter((r) => r.type === t);
  return (
    <article className="flex flex-col rounded-2xl border border-border/70 bg-surface-raised shadow-[0_1px_2px_rgb(15_23_42/0.04),0_8px_24px_-12px_rgb(15_23_42/0.10)]">
      <header className="flex items-start gap-3 border-b border-border/70 p-5">
        <span
          className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary"
          aria-hidden
        >
          <Globe className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold">
            <Link
              to={`/infrastructure/websites/${w.id}`}
              className="cursor-pointer hover:text-primary hover:underline"
            >
              {w.name}
            </Link>
          </h2>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            {w.client && (
              <Link
                to={`/clients/${w.client.id}`}
                className="hover:text-foreground hover:underline"
              >
                {w.client.name}
              </Link>
            )}
            {w.primaryUrl && (
              <a
                href={w.primaryUrl}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex items-center gap-1 text-primary hover:underline"
              >
                {host ?? w.primaryUrl}
                <ExternalLink className="size-3" aria-hidden />
                <span className="sr-only">(opens in a new tab)</span>
              </a>
            )}
            {w.techStack && <span>· {w.techStack}</span>}
          </p>
          {parent && (
            <Badge tone="info" className="mt-2">
              Subdomain of {parent}
            </Badge>
          )}
        </div>
        <div className="shrink-0 text-right">
          <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Per year</p>
          <p className="num text-base font-semibold">
            {w.annualCost === '0.00' ? '—' : formatINR(w.annualCost)}
          </p>
        </div>
      </header>

      <div className="flex flex-col gap-4 p-5">
        {(['DOMAIN', 'HOSTING', 'SERVER', 'SSL'] as const).map((t) => {
          const list = byType(t);
          if (list.length === 0) return null;
          return (
            <AssetGroup key={t} type={t}>
              {list.map((r) => (
                <AssetLine key={r.key} r={r}>
                  {t === 'DOMAIN' && (subs.get(r.name)?.length ?? 0) > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {subs.get(r.name)?.map((s) => (
                        <span
                          key={s}
                          className="rounded-full border border-border bg-surface px-2 py-0.5 font-mono text-[11px] text-muted-foreground"
                        >
                          {s}
                        </span>
                      ))}
                    </div>
                  )}
                </AssetLine>
              ))}
            </AssetGroup>
          );
        })}
        {rows.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No domains, hosting, SSL or servers recorded yet.
          </p>
        )}
      </div>
    </article>
  );
}

function AssetGroup({ type, children }: { type: AssetType; children: ReactNode }) {
  const { label, icon: Icon } = TYPE_META[type];
  return (
    <section aria-label={label}>
      <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        <Icon className="size-3.5" aria-hidden />{' '}
        {label === 'SSL' ? 'SSL certificates' : `${label}s`}
      </h3>
      <ul className="flex flex-col gap-2">{children}</ul>
    </section>
  );
}

function AssetLine({ r, children }: { r: AssetRow; children?: ReactNode }) {
  return (
    <li className="rounded-xl bg-surface px-3.5 py-3">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{r.name}</p>
          <p className="text-xs text-muted-foreground">
            {[r.detail, r.expiresOn ? `Expires ${formatDate(r.expiresOn)}` : 'No expiry']
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <ExpiryBadge daysLeft={r.daysLeft} status={r.status} />
          <span className="flex items-center gap-2 text-xs">
            <RenewalMode auto={r.autoRenew} />
            {r.price ? (
              <span className="num font-semibold">
                {formatINR(r.price)}{' '}
                <span className="font-normal text-muted-foreground">{r.priceSuffix}</span>
              </span>
            ) : (
              <span className="text-muted-foreground">
                {r.type === 'SSL' ? 'Free' : 'No price'}
              </span>
            )}
          </span>
        </div>
      </div>
      {children}
    </li>
  );
}

function RenewalMode({ auto }: { auto: boolean }) {
  return auto ? (
    <span className="inline-flex items-center gap-1 text-success">
      <RefreshCw className="size-3" aria-hidden /> Auto-renew
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-warning">
      <CalendarClock className="size-3" aria-hidden /> Manual
    </span>
  );
}

// ── Renewal schedule ────────────────────────────────────────────────────────

function RenewalSchedule({ rows }: { rows: AssetRow[] }) {
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? rows : rows.slice(0, ROW_PAGE);
  return (
    <Tile
      title="Renewal schedule"
      description="Everything above, soonest expiry first"
      link={{ to: '/infrastructure/renewals', label: 'Renewals & Expiry' }}
    >
      <div className="-mx-5 overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr className="border-y border-border/70 bg-surface">
              <th scope="col" className="px-5 py-2.5 font-medium">
                Item
              </th>
              <th scope="col" className="px-3 py-2.5 font-medium">
                Website · client
              </th>
              <th scope="col" className="px-3 py-2.5 text-right font-medium">
                Price
              </th>
              <th scope="col" className="px-3 py-2.5 font-medium">
                Expires
              </th>
              <th scope="col" className="px-3 py-2.5 font-medium">
                Status
              </th>
              <th scope="col" className="px-5 py-2.5 font-medium">
                Renewal
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const { label, icon: Icon } = TYPE_META[r.type];
              return (
                <tr
                  key={r.key}
                  className="border-b border-border/60 transition-colors hover:bg-surface"
                >
                  <td className="px-5 py-3">
                    <span className="flex items-center gap-2.5">
                      <span
                        className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary"
                        aria-hidden
                      >
                        <Icon className="size-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block max-w-[260px] truncate font-medium">{r.name}</span>
                        <span className="block text-xs text-muted-foreground">{label}</span>
                      </span>
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    <Link
                      to={`/infrastructure/websites/${r.website.id}`}
                      className="block max-w-[220px] truncate hover:text-primary hover:underline"
                    >
                      {r.website.name}
                    </Link>
                    <span className="block text-xs text-muted-foreground">
                      {r.website.client?.name ?? 'No client'}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-right">
                    {r.price ? (
                      <>
                        <Money value={r.price} className="font-semibold" />
                        <span className="block text-xs text-muted-foreground">{r.priceSuffix}</span>
                      </>
                    ) : (
                      <span className="text-muted-foreground">
                        {r.type === 'SSL' ? 'Free' : '—'}
                      </span>
                    )}
                  </td>
                  <td className="num px-3 py-3">{r.expiresOn ? formatDate(r.expiresOn) : '—'}</td>
                  <td className="px-3 py-3">
                    <ExpiryBadge daysLeft={r.daysLeft} status={r.status} />
                  </td>
                  <td className="px-5 py-3 text-xs">
                    <RenewalMode auto={r.autoRenew} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!showAll && rows.length > ROW_PAGE && (
        <Button
          variant="ghost"
          className="mx-auto mt-3 cursor-pointer"
          onClick={() => setShowAll(true)}
        >
          Show all {rows.length} items
        </Button>
      )}
    </Tile>
  );
}

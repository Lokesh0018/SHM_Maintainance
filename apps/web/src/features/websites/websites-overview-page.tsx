import {
  type AssetType,
  type BillingCycle,
  type DomainDto,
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
import { useMemo, useState } from 'react';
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

/** Second-level labels under country domains (example.co.in → registrable part has 3 labels). */
const SECOND_LEVEL = new Set([
  'co',
  'com',
  'net',
  'org',
  'gov',
  'ac',
  'edu',
  'nic',
  'res',
  'gen',
  'firm',
  'ind',
]);

/** Registrable root of a host: founder.sabsn.com → sabsn.com, www.x.co.in → x.co.in. */
export function rootOf(host: string): string {
  const parts = host
    .toLowerCase()
    .replace(/^www\./, '')
    .split('.');
  if (parts.length <= 2) return parts.join('.');
  const tld = parts[parts.length - 1] ?? '';
  const sld = parts[parts.length - 2] ?? '';
  const n = tld.length === 2 && SECOND_LEVEL.has(sld) ? 3 : 2;
  return parts.slice(-n).join('.');
}

function siteHost(w: WebsitePortfolioDto): string {
  return (
    hostOf(w.primaryUrl) ??
    w.domains[0]?.name ??
    w.ssl[0]?.commonName.toLowerCase() ??
    w.name.toLowerCase()
  ).replace(/^www\./, '');
}

/** A registered domain with every website under it (the main site and its subdomains). */
interface Family {
  root: string;
  /** Registered domains in this family (grouped by their own name, not by the site they sit on). */
  domains: DomainDto[];
  /** Every renewable item in the family: its domains plus the sites' hosting, SSL and servers. */
  rows: AssetRow[];
  main: WebsitePortfolioDto | null;
  subs: WebsitePortfolioDto[];
  sites: WebsitePortfolioDto[];
  clients: { id: string; name: string }[];
  /** Yearly cost in paise, summed from the server-computed per-website figures. */
  annualPaise: number;
  soonest: number | null;
}

const paise = (amount: string) => Math.round(Number(amount) * 100);

export function buildFamilies(sites: WebsitePortfolioDto[]): Family[] {
  // A site joins the registered domain it sits under (longest match); otherwise its name-based root.
  const registered = [
    ...new Set(sites.flatMap((w) => w.domains.map((d) => d.name.toLowerCase()))),
  ].sort((a, b) => b.length - a.length);
  const familyOf = (host: string) =>
    registered.find((r) => host === r || host.endsWith(`.${r}`)) ?? rootOf(host);
  const map = new Map<string, WebsitePortfolioDto[]>();
  const domainMap = new Map<string, DomainDto[]>();
  const domainRows = new Map<string, AssetRow[]>();
  for (const w of sites) {
    const root = familyOf(siteHost(w));
    map.set(root, [...(map.get(root) ?? []), w]);
    for (const d of w.domains) {
      const key = familyOf(d.name.toLowerCase());
      domainMap.set(key, [...(domainMap.get(key) ?? []), d]);
      const row = assetRows(w).find((r) => r.key === `D-${d.id}`);
      if (row) domainRows.set(key, [...(domainRows.get(key) ?? []), row]);
      if (!map.has(key)) map.set(key, []);
    }
  }
  const families = [...map.entries()].map(([root, list]): Family => {
    const main = list.find((w) => siteHost(w) === root) ?? null;
    const subs = list
      .filter((w) => w !== main)
      .sort((a, b) => siteHost(a).localeCompare(siteHost(b)));
    const clients = [
      ...new Map(
        list.flatMap((w) => (w.client ? [[w.client.id, w.client] as const] : [])),
      ).values(),
    ];
    const rows = [
      ...(domainRows.get(root) ?? []),
      ...list.flatMap(assetRows).filter((r) => r.type !== 'DOMAIN'),
    ];
    const days = rows
      .filter((r) => r.status === 'ACTIVE' && r.daysLeft !== null)
      .map((r) => r.daysLeft ?? 0);
    return {
      root,
      domains: domainMap.get(root) ?? [],
      rows,
      main,
      subs,
      sites: main ? [main, ...subs] : subs,
      clients,
      annualPaise: list.reduce((sum, w) => sum + paise(w.annualCost), 0),
      soonest: days.length ? Math.min(...days) : null,
    };
  });
  return families.sort(
    (a, b) => (a.soonest ?? 99_999) - (b.soonest ?? 99_999) || a.root.localeCompare(b.root),
  );
}

const FAMILY_PAGE = 10;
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
  const [showAll, setShowAll] = useState(false);

  const sites = useMemo(() => q.data?.websites ?? [], [q.data]);
  const families = useMemo(() => buildFamilies(sites), [sites]);
  const needle = search.trim().toLowerCase();
  const visible = families.filter((f) => {
    const rows = f.rows;
    if (filter !== 'all' && !rows.some((r) => matchesFilter(r, filter))) return false;
    if (!needle) return true;
    const hay = [
      f.root,
      ...f.clients.map((c) => c.name),
      ...f.sites.flatMap((w) => [w.name, siteHost(w)]),
      ...rows.map((r) => r.name),
    ]
      .join(' ')
      .toLowerCase();
    return hay.includes(needle);
  });
  const schedule = visible
    .flatMap((f) => f.rows)
    .filter((r) => matchesFilter(r, filter))
    .sort((a, b) => (a.daysLeft ?? 99_999) - (b.daysLeft ?? 99_999));
  const subdomainCount = families.reduce((n, f) => n + f.subs.length, 0);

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
          <Summary data={q.data} families={families.length} subdomainCount={subdomainCount} />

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

          {visible.length === 0 ? (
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
              <section
                aria-label="Domains and their websites"
                className="columns-1 gap-5 xl:columns-2 [&>*]:mb-5"
              >
                {(showAll ? visible : visible.slice(0, FAMILY_PAGE)).map((f) => (
                  <FamilyCard key={f.root} f={f} />
                ))}
              </section>
              {!showAll && visible.length > FAMILY_PAGE && (
                <Button
                  variant="secondary"
                  className="mx-auto -mt-2 cursor-pointer"
                  onClick={() => setShowAll(true)}
                >
                  Show all {visible.length} domains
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
  families,
  subdomainCount,
}: {
  data: WebsitePortfolioResponse;
  families: number;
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
        label="Domains"
        value={String(families)}
        caption={`${String(s.websites)} websites · ${String(subdomainCount)} subdomains`}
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

// ── Domain family card ─────────────────────────────────────────────────────

function FamilyCard({ f }: { f: Family }) {
  const domains = f.domains;
  const hosting = f.sites.flatMap((w) => w.hosting);
  const servers = f.sites.flatMap((w) => w.servers);
  return (
    <article className="break-inside-avoid overflow-hidden rounded-2xl border border-border/70 bg-surface-raised shadow-[0_1px_2px_rgb(15_23_42/0.04),0_8px_24px_-12px_rgb(15_23_42/0.10)]">
      <header className="flex items-start gap-3 bg-[linear-gradient(180deg,var(--primary-soft),transparent)] p-5">
        <span
          className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary text-white shadow-sm"
          aria-hidden
        >
          <Globe className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg font-semibold tracking-tight">
            <a
              href={`https://${f.root}/`}
              target="_blank"
              rel="noreferrer noopener"
              className="cursor-pointer hover:text-primary hover:underline"
            >
              {f.root}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </h2>
          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            {f.clients.slice(0, 3).map((c) => (
              <Link
                key={c.id}
                to={`/clients/${c.id}`}
                className="rounded-full border border-border bg-surface-raised px-2 py-0.5 font-medium text-foreground hover:border-primary hover:text-primary"
              >
                {c.name}
              </Link>
            ))}
            {f.clients.length > 3 && (
              <span className="rounded-full bg-muted px-2 py-0.5 font-medium">
                +{f.clients.length - 3} more
              </span>
            )}
            <span>
              {f.sites.length === 0
                ? 'Domain only'
                : `${String(f.sites.length)} ${f.sites.length === 1 ? 'site' : 'sites'}`}
              {f.subs.length > 0 &&
                ` · ${String(f.subs.length)} ${f.subs.length === 1 ? 'subdomain' : 'subdomains'}`}
            </span>
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Per year</p>
          <p className="num text-base font-semibold">
            {f.annualPaise === 0 ? '—' : formatINR((f.annualPaise / 100).toFixed(2))}
          </p>
        </div>
      </header>

      <div className="flex flex-col gap-2 px-5">
        {domains.length === 0 ? (
          <ServiceStrip icon={Globe} title="Domain registration" detail="Not recorded yet" muted />
        ) : (
          domains.map((d) => (
            <ServiceStrip
              key={d.id}
              icon={Globe}
              title={d.name}
              detail={[
                d.registrar ? `Registrar: ${d.registrar}` : null,
                `Expires ${formatDate(d.expiresOn ?? '')}`,
              ]
                .filter(Boolean)
                .join(' · ')}
              price={d.renewalCost}
              suffix="/ year"
              daysLeft={d.daysLeft}
              status={d.status}
              auto={d.autoRenew}
            />
          ))
        )}
        {hosting.map((h) => (
          <ServiceStrip
            key={h.id}
            icon={HardDrive}
            title={h.plan ? `${h.provider} · ${h.plan}` : h.provider}
            detail={`Hosting · expires ${formatDate(h.expiresOn ?? '')}`}
            price={h.cost}
            suffix={CYCLE_SUFFIX[h.billingCycle]}
            daysLeft={h.daysLeft}
            status={h.status}
            auto={h.autoRenew}
          />
        ))}
        {servers.map((v) => (
          <ServiceStrip
            key={v.id}
            icon={Server}
            title={v.name}
            detail={[v.provider, v.plan, v.region].filter(Boolean).join(' · ')}
            price={v.cost}
            suffix={CYCLE_SUFFIX[v.billingCycle]}
            daysLeft={v.daysLeft}
            status={v.status}
            auto={v.autoRenew}
          />
        ))}
      </div>

      {f.sites.length === 0 ? (
        <p className="px-5 pb-5 pt-4 text-sm text-muted-foreground">
          No website on this domain yet.
        </p>
      ) : (
        <section aria-label={`Sites under ${f.root}`} className="p-5 pt-4">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Sites
          </h3>
          <ul className="flex flex-col">
            {f.main ? (
              <SiteRow w={f.main} root={f.root} />
            ) : (
              <li className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-muted-foreground">
                <Globe className="size-4" aria-hidden /> {f.root}
                <span className="text-xs">(no main site recorded)</span>
              </li>
            )}
            {f.subs.length > 0 && (
              <li>
                <ul className="ml-5 border-l-2 border-border/80 pl-3">
                  {f.subs.map((w) => (
                    <SiteRow key={w.id} w={w} root={f.root} sub />
                  ))}
                </ul>
              </li>
            )}
          </ul>
        </section>
      )}
    </article>
  );
}

function ServiceStrip({
  icon: Icon,
  title,
  detail,
  price,
  suffix,
  daysLeft,
  status,
  auto,
  muted = false,
}: {
  icon: LucideIcon;
  title: string;
  detail: string;
  price?: string | null;
  suffix?: string;
  daysLeft?: number | null;
  status?: 'ACTIVE' | 'CANCELLED';
  auto?: boolean;
  muted?: boolean;
}) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl px-3.5 py-3',
        muted ? 'border border-dashed border-border' : 'bg-surface',
      )}
    >
      <span
        className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface-raised text-primary shadow-xs"
        aria-hidden
      >
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className={cn('truncate text-sm font-medium', muted && 'text-muted-foreground')}>
          {title}
        </p>
        <p className="truncate text-xs text-muted-foreground">{detail}</p>
      </div>
      {!muted && (
        <div className="flex shrink-0 flex-col items-end gap-1">
          <ExpiryBadge daysLeft={daysLeft ?? null} status={status ?? 'ACTIVE'} />
          <span className="flex items-center gap-2 text-xs">
            {auto !== undefined && <RenewalMode auto={auto} />}
            {price ? (
              <span className="num font-semibold">
                {formatINR(price)}{' '}
                <span className="font-normal text-muted-foreground">{suffix}</span>
              </span>
            ) : (
              <span className="text-muted-foreground">No price</span>
            )}
          </span>
        </div>
      )}
    </div>
  );
}

function SiteRow({
  w,
  root,
  sub = false,
}: {
  w: WebsitePortfolioDto;
  root: string;
  sub?: boolean;
}) {
  const host = siteHost(w);
  const label = sub ? host.slice(0, -(root.length + 1)) : null;
  const cert = [...w.ssl]
    .filter((c) => c.status === 'ACTIVE')
    .sort((a, b) => (a.daysLeft ?? 99_999) - (b.daysLeft ?? 99_999))[0];
  return (
    <li className="relative">
      {sub && <span className="absolute -left-3 top-1/2 h-0.5 w-3 bg-border/80" aria-hidden />}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl px-3 py-2.5 transition-colors duration-200 hover:bg-surface">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-sm">
            <span className="truncate font-mono font-medium">
              {sub ? (
                <>
                  <span className="text-primary">{label}</span>
                  <span className="text-muted-foreground">.{root}</span>
                </>
              ) : (
                host
              )}
            </span>
            {w.environment !== 'PRODUCTION' && (
              <Badge tone="info">{w.environment === 'STAGING' ? 'Staging' : 'Dev'}</Badge>
            )}
            {!sub && <Badge>Main site</Badge>}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            <Link
              to={`/infrastructure/websites/${w.id}`}
              className="hover:text-foreground hover:underline"
            >
              {w.name}
            </Link>
            {w.techStack ? ` · ${w.techStack}` : ''}
            {w.client && sub ? ` · ${w.client.name}` : ''}
          </p>
        </div>
        <span className="flex items-center gap-2">
          {cert ? (
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <Lock className="size-3" aria-hidden />
              <span className="sr-only">SSL</span>
              <ExpiryBadge daysLeft={cert.daysLeft} status={cert.status} />
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">No SSL recorded</span>
          )}
          {w.primaryUrl && (
            <a
              href={w.primaryUrl}
              target="_blank"
              rel="noreferrer noopener"
              aria-label={`Open ${host} in a new tab`}
              className="grid size-8 cursor-pointer place-items-center rounded-lg text-muted-foreground transition-colors duration-200 hover:bg-primary-soft hover:text-primary"
            >
              <ExternalLink className="size-4" aria-hidden />
            </a>
          )}
        </span>
      </div>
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

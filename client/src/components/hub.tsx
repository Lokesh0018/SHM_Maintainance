import type { DashboardDto } from '@businessos/shared';
import { useQuery } from '@tanstack/react-query';
import type { LucideIcon } from 'lucide-react';
import { Suspense, type ComponentType, type LazyExoticComponent, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { presetRange } from '@/components/finance/period-picker';
import { EmbeddedHeaderContext } from '@/components/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { api, toQueryString } from '@/lib/api';
import { formatINR } from '@/lib/format';
import { cn } from '@/lib/utils';

export interface HubTab {
  value: string;
  label: string;
  icon: LucideIcon;
  Component: LazyExoticComponent<ComponentType>;
  /** Extra search params set when the tab is chosen (e.g. a list filter the hosted page reads). */
  params?: Record<string, string>;
}

/**
 * A section page (Sales, Purchases, Packages, Training, Digital marketing): title, summary cards,
 * then the section's screens as tabs. Hosted screens render their headers as compact toolbars.
 */
export function Hub({
  title,
  description,
  actions,
  summary,
  tabs,
}: {
  title: string;
  description: string;
  actions?: ReactNode;
  summary?: ReactNode;
  tabs: HubTab[];
}) {
  const [params, setParams] = useSearchParams();
  const first = tabs[0];
  const active = tabs.find((t) => t.value === params.get('tab')) ?? first;
  if (!first || !active) return null;
  const Active = active.Component;
  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-4xl font-light tracking-tight sm:text-5xl">{title}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{description}</p>
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </header>

      {summary}

      <div className="glass rounded-[1.75rem]">
        {tabs.length > 1 && (
          <div
            role="tablist"
            aria-label={title}
            className="no-scrollbar mx-4 mt-4 flex w-fit max-w-[calc(100%-2rem)] gap-1 overflow-x-auto rounded-full bg-surface p-1 sm:mx-5 sm:mt-5"
          >
            {tabs.map((t) => {
              const on = t.value === active.value;
              const Icon = t.icon;
              return (
                <button
                  key={t.value}
                  role="tab"
                  type="button"
                  aria-selected={on}
                  aria-controls="hub-panel"
                  onClick={() => setParams({ tab: t.value, ...t.params }, { replace: true })}
                  className={cn(
                    'inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                    on
                      ? 'bg-deep text-white shadow-[0_8px_18px_-10px_rgb(29_79_145/0.8)]'
                      : 'text-muted-foreground hover:bg-white hover:text-foreground',
                  )}
                >
                  <Icon className="size-4" aria-hidden />
                  {t.label}
                </button>
              );
            })}
          </div>
        )}
        <div id="hub-panel" role={tabs.length > 1 ? 'tabpanel' : undefined} className="p-4 sm:p-5">
          <EmbeddedHeaderContext.Provider value>
            <Suspense fallback={<Skeleton className="h-72 rounded-3xl" />}>
              <Active key={active.value} />
            </Suspense>
          </EmbeddedHeaderContext.Provider>
        </div>
      </div>
    </div>
  );
}

/** Summary row: 2 columns on phones (hero spans both), 4 on wide screens. */
export function HubSummary({ children }: { children: ReactNode }) {
  return (
    <section aria-label="Summary" className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
      {children}
    </section>
  );
}

export function HubStat({
  icon: Icon,
  label,
  value,
  caption,
  hero = false,
  tone,
}: {
  icon: LucideIcon;
  label: string;
  /** Already formatted; null while loading. */
  value: string | null;
  caption?: ReactNode;
  hero?: boolean;
  tone?: 'danger' | 'warning' | 'success' | undefined;
}) {
  return (
    <div
      className={cn(
        'relative flex min-h-[176px] flex-col justify-between overflow-hidden rounded-[1.75rem] p-5',
        hero
          ? 'col-span-2 bg-[radial-gradient(120%_90%_at_25%_0%,#a8c9f3_0%,#5f97df_42%,#1d4f91_100%)] text-white shadow-[0_18px_40px_-18px_rgb(29_79_145/0.65)] xl:col-span-1'
          : 'glass',
      )}
    >
      <span
        className={cn(
          'grid size-10 place-items-center rounded-full',
          hero
            ? 'bg-white/25 text-white ring-1 ring-white/50 backdrop-blur'
            : tone === 'danger'
              ? 'bg-danger-soft text-danger'
              : tone === 'warning'
                ? 'bg-warning-soft text-warning'
                : tone === 'success'
                  ? 'bg-success-soft text-success'
                  : 'bg-primary-soft text-primary',
        )}
        aria-hidden
      >
        <Icon className="size-5" />
      </span>
      <div className="mt-4">
        <p className={cn('text-sm', hero ? 'text-white/85' : 'text-muted-foreground')}>{label}</p>
        {value === null ? (
          <Skeleton className={cn('mt-1 h-8 w-32 rounded-full', hero && 'bg-white/20')} />
        ) : (
          <p
            className={cn(
              'num mt-0.5 font-light leading-tight tracking-tight',
              hero ? 'text-3xl' : 'text-2xl sm:text-3xl',
            )}
          >
            {value}
          </p>
        )}
        {caption && (
          <p className={cn('text-xs', hero ? 'text-white/75' : 'text-muted-foreground')}>
            {caption}
          </p>
        )}
      </div>
    </div>
  );
}

/** This financial year's dashboard figures (server-computed), shared by the section summaries. */
export function useYearFigures() {
  const range = presetRange('fy');
  return useQuery({
    queryKey: ['dashboard', range.from, range.to],
    queryFn: () => api.get<DashboardDto>(`/dashboard/overview${toQueryString({ ...range })}`),
  });
}

/** Revenue recognised this financial year for a business line (matched by name), formatted. */
export function lineRevenue(d: DashboardDto | undefined, match: RegExp): string | null {
  if (!d) return null;
  const line = d.revenueByVertical.find((v) => match.test(v.name));
  return formatINR(line?.amount ?? '0.00');
}

export const paise = (v: string) => Math.round(Number(v) * 100);
export const rupees = (p: number) => formatINR((p / 100).toFixed(2));

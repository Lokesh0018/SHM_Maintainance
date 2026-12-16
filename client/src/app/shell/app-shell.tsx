import { CalendarDays, ChevronRight, House, Menu, Settings } from 'lucide-react';
import { Suspense, useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useMatches } from 'react-router';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { useCurrentUser } from '../auth';
import { Brand, SidebarNav } from './sidebar-nav';
import { NotificationBell } from './notification-bell';
import { UserMenu } from './user-menu';

export interface RouteHandle {
  crumb?: string;
}

const COLLAPSE_KEY = 'bos.sidebar.collapsed';

function useBreadcrumbs() {
  const matches = useMatches();
  return matches
    .filter((m) => (m.handle as RouteHandle | undefined)?.crumb)
    .map((m) => ({ label: (m.handle as RouteHandle).crumb ?? '', to: m.pathname }));
}

function PageSkeleton() {
  return (
    <div className="space-y-4" role="status" aria-label="Loading page">
      <Skeleton className="h-7 w-48" />
      <Skeleton className="h-4 w-80" />
      <div className="grid gap-4 md:grid-cols-2">
        <Skeleton className="h-40" />
        <Skeleton className="h-40" />
      </div>
    </div>
  );
}

const todayLabel = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});

function TodayChip() {
  return (
    <p className="hidden shrink-0 items-center gap-2 rounded-full bg-white/70 px-3.5 py-2 text-xs font-medium text-muted-foreground ring-1 ring-border/60 xl:flex">
      <CalendarDays className="size-3.5 text-primary" aria-hidden />
      {todayLabel.format(new Date())}
    </p>
  );
}

/** Home button, then the trail as text; the current page is a deep-blue pill. */
function Breadcrumbs({ crumbs }: { crumbs: { label: string; to: string }[] }) {
  const trail = crumbs.filter((c) => c.to !== '/');
  const onHome = trail.length === 0;
  return (
    <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
      <ol className="flex min-w-0 items-center gap-1.5 text-sm">
        <li className="shrink-0">
          <Link
            to="/"
            aria-label="Dashboard"
            aria-current={onHome ? 'page' : undefined}
            className={cn(
              'flex h-10 cursor-pointer items-center gap-2 rounded-full transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
              onHome
                ? 'bg-deep px-4 font-medium text-white shadow-[0_8px_18px_-10px_rgb(29_79_145/0.8)]'
                : 'w-10 justify-center bg-white text-muted-foreground shadow-[0_1px_3px_rgb(15_23_42/0.08)] ring-1 ring-border/60 hover:text-primary',
            )}
          >
            <House className="size-[18px]" aria-hidden />
            {onHome && <span>Dashboard</span>}
          </Link>
        </li>
        {trail.map((c, i) => {
          const last = i === trail.length - 1;
          return (
            <li
              key={c.to}
              className={cn('flex min-w-0 items-center gap-1.5', !last && 'hidden sm:flex')}
            >
              <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/70" aria-hidden />
              {last ? (
                <span
                  aria-current="page"
                  className="truncate rounded-full bg-deep px-4 py-2 font-medium text-white shadow-[0_8px_18px_-10px_rgb(29_79_145/0.8)]"
                >
                  {c.label}
                </span>
              ) : (
                <Link
                  to={c.to}
                  className="truncate rounded-full px-2.5 py-2 text-muted-foreground transition-colors duration-200 hover:bg-white hover:text-foreground"
                >
                  {c.label}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export function AppShell() {
  const user = useCurrentUser();
  const crumbs = useBreadcrumbs();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSE_KEY) === '1');
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0');
  }, [collapsed]);

  const title = crumbs.at(-1)?.label ?? 'BusinessOS';
  useEffect(() => {
    document.title = `${title} · BusinessOS`;
  }, [title]);

  return (
    <div className="flex min-h-dvh">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-surface-raised focus:px-3 focus:py-2 focus:shadow"
      >
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside
        className={cn(
          'sticky top-0 hidden h-dvh shrink-0 p-4 pr-0 transition-[width] duration-200 lg:block print:!hidden',
          collapsed ? 'w-[92px]' : 'w-[272px]',
        )}
      >
        <div className="glass flex h-full flex-col rounded-[2rem]">
          <Brand
            collapsed={collapsed}
            onExpand={() => setCollapsed(false)}
            onCollapse={() => setCollapsed(true)}
          />
          <div className="no-scrollbar mt-1 flex-1 overflow-y-auto pb-4">
            <SidebarNav user={user} collapsed={collapsed} />
          </div>
        </div>
      </aside>

      {/* Mobile drawer */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent>
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <SheetDescription className="sr-only">Main navigation for BusinessOS</SheetDescription>
          <Brand collapsed={false} />
          <div className="no-scrollbar mt-2 flex-1 overflow-y-auto pb-3">
            <SidebarNav user={user} collapsed={false} onNavigate={() => setMobileOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 px-3 pt-3 sm:px-4 sm:pt-4 lg:px-8 print:hidden">
          <div className="glass flex h-14 items-center gap-2 rounded-full pl-2 pr-2 sm:gap-3">
            <button
              type="button"
              className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-full bg-white text-foreground shadow-[0_1px_3px_rgb(15_23_42/0.08)] ring-1 ring-border/60 transition-colors duration-200 hover:bg-primary hover:text-white lg:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
            >
              <Menu className="size-4" aria-hidden />
            </button>
            <Breadcrumbs crumbs={crumbs} />
            <TodayChip />
            <Link
              to="/settings"
              aria-label="Settings"
              className="hidden size-10 shrink-0 cursor-pointer place-items-center rounded-full bg-white text-muted-foreground shadow-[0_1px_3px_rgb(15_23_42/0.08)] ring-1 ring-border/60 transition-colors duration-200 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:grid"
            >
              <Settings className="size-[18px]" aria-hidden />
            </Link>
            <NotificationBell />
            <UserMenu />
          </div>
        </header>

        <main
          id="main"
          className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 lg:px-8 lg:pb-8 lg:pt-7 print:max-w-none print:p-0"
          tabIndex={-1}
        >
          <Suspense key={location.pathname} fallback={<PageSkeleton />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}

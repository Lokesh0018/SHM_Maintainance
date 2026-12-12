import { ChevronRight, Menu, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { Suspense, useEffect, useState } from 'react';
import { Link, Outlet, useLocation, useMatches } from 'react-router';
import { Button } from '@/components/ui/button';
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
          'sticky top-0 hidden h-dvh shrink-0 flex-col bg-navy transition-[width] duration-200 lg:flex',
          collapsed ? 'w-[68px]' : 'w-60',
        )}
      >
        <Brand collapsed={collapsed} />
        <div className="mt-2 flex-1 overflow-y-auto">
          <SidebarNav user={user} collapsed={collapsed} />
        </div>
        <div className={cn('border-t border-white/10 p-3', collapsed && 'flex justify-center')}>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="flex h-8 items-center gap-2 rounded-md px-2 text-xs text-white/60 hover:bg-white/6 hover:text-white"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
          >
            {collapsed ? (
              <PanelLeftOpen className="size-4" />
            ) : (
              <PanelLeftClose className="size-4" />
            )}
            {!collapsed && 'Collapse'}
          </button>
        </div>
      </aside>

      {/* Mobile drawer */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent>
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <SheetDescription className="sr-only">Main navigation for BusinessOS</SheetDescription>
          <Brand collapsed={false} />
          <div className="mt-2 flex-1 overflow-y-auto">
            <SidebarNav user={user} collapsed={false} onNavigate={() => setMobileOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-surface-raised/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-surface-raised/80 lg:px-6">
          <Button
            variant="ghost"
            size="icon-sm"
            className="lg:hidden"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
          >
            <Menu />
          </Button>
          <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
            <ol className="flex items-center gap-1.5 text-sm">
              {crumbs.map((c, i) => {
                const last = i === crumbs.length - 1;
                return (
                  <li key={c.to} className="flex min-w-0 items-center gap-1.5">
                    {i > 0 && (
                      <ChevronRight
                        className="size-3.5 shrink-0 text-muted-foreground"
                        aria-hidden
                      />
                    )}
                    {last ? (
                      <span aria-current="page" className="truncate font-medium text-foreground">
                        {c.label}
                      </span>
                    ) : (
                      <Link
                        to={c.to}
                        className="truncate text-muted-foreground hover:text-foreground"
                      >
                        {c.label}
                      </Link>
                    )}
                  </li>
                );
              })}
            </ol>
          </nav>
          <NotificationBell />
          <UserMenu />
        </header>

        <main
          id="main"
          className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 lg:px-8 lg:py-8"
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

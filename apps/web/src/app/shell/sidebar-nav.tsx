import { X } from 'lucide-react';
import { NavLink } from 'react-router';
import type { SessionUser } from '@businessos/shared';
import { Tooltip } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { hasPermission } from '../auth';
import { NAV_SECTIONS } from '../nav';

export function SidebarNav({
  user,
  collapsed,
  onNavigate,
}: {
  user: SessionUser;
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  return (
    <nav aria-label="Main" className="flex flex-col gap-5 px-3">
      {NAV_SECTIONS.map((section, i) => {
        const items = section.items.filter(
          (item) => !item.permission || hasPermission(user, item.permission),
        );
        if (items.length === 0) return null;
        return (
          <div key={section.label ?? i} className="flex flex-col gap-0.5">
            {section.label &&
              (collapsed ? (
                <div className="mx-2 mb-1 h-px bg-border" aria-hidden />
              ) : (
                <p className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80">
                  {section.label}
                </p>
              ))}
            {items.map((item) => (
              <Tooltip key={item.to} content={item.label} disabled={!collapsed}>
                <NavLink
                  to={item.to}
                  end={item.end ?? false}
                  onClick={onNavigate}
                  aria-label={collapsed ? item.label : undefined}
                  className={({ isActive }) =>
                    cn(
                      'group flex h-10 items-center gap-3 rounded-xl px-3 text-[13.5px] font-medium transition-colors duration-200',
                      collapsed && 'justify-center px-0',
                      isActive
                        ? 'bg-primary text-white shadow-[0_8px_20px_-8px_rgb(27_111_209/0.7)]'
                        : 'text-muted-foreground hover:bg-surface hover:text-foreground',
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <item.icon
                        className={cn(
                          'size-[18px] shrink-0',
                          isActive
                            ? 'text-white'
                            : 'text-muted-foreground group-hover:text-primary',
                        )}
                        aria-hidden
                      />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </>
                  )}
                </NavLink>
              </Tooltip>
            ))}
          </div>
        );
      })}
    </nav>
  );
}

/**
 * Sidebar header. With `onExpand`/`onCollapse` it doubles as the sidebar toggle:
 * when collapsed the logo expands the sidebar; when expanded an X collapses it.
 */
export function Brand({
  collapsed,
  onExpand,
  onCollapse,
}: {
  collapsed: boolean;
  onExpand?: () => void;
  onCollapse?: () => void;
}) {
  const logo = (
    <img
      src="/brand/shm-mark.webp"
      alt={onExpand && collapsed ? '' : 'SHM Technologies'}
      className="size-9 shrink-0 rounded-xl bg-white p-0.5 shadow-xs ring-1 ring-border"
    />
  );
  return (
    <div className={cn('flex h-16 items-center gap-2.5 px-4', collapsed && 'justify-center px-0')}>
      {collapsed && onExpand ? (
        <button
          type="button"
          onClick={onExpand}
          className="rounded-full transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          aria-label="Expand sidebar"
          aria-expanded={false}
        >
          {logo}
        </button>
      ) : (
        logo
      )}
      {!collapsed && (
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-sm font-semibold text-foreground">BusinessOS</p>
          <p className="truncate text-[11px] text-muted-foreground">SHM Technologies</p>
        </div>
      )}
      {!collapsed && onCollapse && (
        <button
          type="button"
          onClick={onCollapse}
          className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
          aria-label="Collapse sidebar"
          aria-expanded
        >
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}

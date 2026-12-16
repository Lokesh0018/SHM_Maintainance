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
                <div className="mx-4 mb-1 h-px bg-border" aria-hidden />
              ) : (
                <p className="mb-1.5 px-4 text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
                  {section.label}
                </p>
              ))}
            {items.map((item) => (
              <Tooltip key={item.to} content={item.label} disabled={!collapsed}>
                {/* The tooltip trigger merges props into its child; a wrapper keeps NavLink's
                    active-state className function intact when the sidebar is collapsed. */}
                <div className={cn(collapsed && 'flex justify-center')}>
                  <NavLink
                    to={item.to}
                    end={item.end ?? false}
                    onClick={onNavigate}
                    aria-label={collapsed ? item.label : undefined}
                    className={({ isActive }) =>
                      cn(
                        'group flex h-11 items-center gap-3 rounded-full px-4 text-[13.5px] font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                        collapsed && 'size-11 justify-center px-0',
                        isActive
                          ? 'bg-deep text-white shadow-[0_10px_22px_-10px_rgb(29_79_145/0.8)]'
                          : 'text-muted-foreground hover:bg-white hover:text-foreground hover:shadow-[0_1px_3px_rgb(15_23_42/0.06)]',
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
                </div>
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
      className="size-10 shrink-0 rounded-full bg-white p-1 shadow-[0_2px_8px_-2px_rgb(15_23_42/0.15)] ring-1 ring-border/60"
    />
  );
  return (
    <div
      className={cn('flex h-[72px] items-center gap-3 px-5', collapsed && 'justify-center px-0')}
    >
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
          <p className="truncate text-base font-normal tracking-tight text-foreground">
            BusinessOS
          </p>
          <p className="truncate text-[11px] text-muted-foreground">SHM Technologies</p>
        </div>
      )}
      {!collapsed && onCollapse && (
        <button
          type="button"
          onClick={onCollapse}
          className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors duration-200 hover:bg-white hover:text-foreground"
          aria-label="Collapse sidebar"
          aria-expanded
        >
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}

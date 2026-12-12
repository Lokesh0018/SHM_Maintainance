import { PERMISSIONS, type Permission } from '@businessos/shared';
import { LayoutDashboard, ScrollText, Settings, type LucideIcon } from 'lucide-react';

export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  permission?: Permission;
  /** Match only the exact path (for "/"). */
  end?: boolean;
}

export interface NavSection {
  label: string | null;
  items: NavItem[];
}

/**
 * Only modules that actually work are listed. Each phase adds its modules here
 * (docs/BUSINESSOS_MASTER_PLAN.md §6, deviation X5: no placeholder navigation).
 */
export const NAV_SECTIONS: NavSection[] = [
  { label: null, items: [{ label: 'Overview', to: '/', icon: LayoutDashboard, end: true }] },
  {
    label: 'Administration',
    items: [
      {
        label: 'Audit Logs',
        to: '/audit-logs',
        icon: ScrollText,
        permission: PERMISSIONS.AUDIT_READ,
      },
      { label: 'Settings', to: '/settings', icon: Settings, permission: PERMISSIONS.SETTINGS_READ },
    ],
  },
];

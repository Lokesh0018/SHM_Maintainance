import { PERMISSIONS, type Permission } from '@businessos/shared';
import {
  GraduationCap,
  HandCoins,
  LayoutDashboard,
  Megaphone,
  Package,
  ReceiptText,
  Server,
  ShoppingBag,
  Globe,
  Settings,
  Users,
  type LucideIcon,
} from 'lucide-react';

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
 * The owner's scope (2026-12-16): dashboard, websites, clients, sales (income and receipts),
 * expenses & purchases, website/app packages, digital marketing and training revenue. Everything
 * else was removed from the application.
 */
export const NAV_SECTIONS: NavSection[] = [
  {
    label: null,
    items: [{ label: 'Dashboard', to: '/', icon: LayoutDashboard, end: true }],
  },
  {
    label: 'Websites',
    items: [
      { label: 'Websites', to: '/websites', icon: Globe, permission: PERMISSIONS.INFRA_READ },
      {
        label: 'Manage websites',
        to: '/infrastructure/websites',
        icon: Server,
        permission: PERMISSIONS.INFRA_READ,
      },
    ],
  },
  {
    label: 'Business',
    items: [
      { label: 'Clients', to: '/clients', icon: Users, permission: PERMISSIONS.CLIENTS_READ },
      { label: 'Sales', to: '/sales', icon: HandCoins, permission: PERMISSIONS.PAYMENTS_READ },
      {
        label: 'Vouchers',
        to: '/vouchers',
        icon: ReceiptText,
        permission: PERMISSIONS.PAYMENTS_READ,
      },
      { label: 'Packages', to: '/packages', icon: Package, permission: PERMISSIONS.AMC_READ },
      {
        label: 'Digital Marketing',
        to: '/marketing',
        icon: Megaphone,
        permission: PERMISSIONS.MARKETING_READ,
      },
      {
        label: 'Training',
        to: '/training',
        icon: GraduationCap,
        permission: PERMISSIONS.TRAINING_READ,
      },
      {
        label: 'Expenses & Purchases',
        to: '/purchases',
        icon: ShoppingBag,
        permission: PERMISSIONS.PURCHASES_READ,
      },
    ],
  },
  {
    label: null,
    items: [
      { label: 'Settings', to: '/settings', icon: Settings, permission: PERMISSIONS.SETTINGS_READ },
    ],
  },
];

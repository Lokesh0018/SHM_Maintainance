import { PERMISSIONS, type Permission } from '@businessos/shared';
import {
  ArrowLeftRight,
  BookOpen,
  BookOpenText,
  CalendarRange,
  FileInput,
  FileText,
  Globe,
  CalendarClock,
  Wrench,
  Bell,
  CalendarRange as CalendarForecast,
  Activity,
  BarChart3,
  Landmark as BalanceIcon,
  Repeat2,
  Cog,
  AppWindow,
  ClipboardCheck,
  FileSpreadsheet,
  ShoppingCart,
  Target,
  UserRound,
  Building2,
  Factory,
  GraduationCap,
  Megaphone,
  ClipboardList,
  FileSignature,
  Repeat,
  HandCoins,
  Hourglass,
  Landmark,
  LayoutDashboard,
  ListTree,
  Receipt,
  Scale,
  ScrollText,
  Settings,
  TrendingUp,
  Truck,
  Users,
  Wallet,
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
 * Only modules that actually work are listed. Each phase adds its modules here
 * (docs/BUSINESSOS_MASTER_PLAN.md §6, deviation X5: no placeholder navigation).
 */
export const NAV_SECTIONS: NavSection[] = [
  { label: null, items: [{ label: 'Dashboard', to: '/', icon: LayoutDashboard, end: true }] },
  {
    label: 'Sales',
    items: [
      { label: 'Clients', to: '/clients', icon: Users, permission: PERMISSIONS.CLIENTS_READ },
      { label: 'Pipeline', to: '/sales/pipeline', icon: Target, permission: PERMISSIONS.CRM_READ },
      {
        label: 'Quotations',
        to: '/sales/quotations',
        icon: FileSpreadsheet,
        permission: PERMISSIONS.CRM_READ,
      },
      {
        label: 'Sales Orders',
        to: '/sales/orders',
        icon: ShoppingCart,
        permission: PERMISSIONS.CRM_READ,
      },
      {
        label: 'Invoices',
        to: '/finance/invoices',
        icon: FileText,
        permission: PERMISSIONS.SALES_READ,
      },
      {
        label: 'Receivables',
        to: '/finance/receivables',
        icon: Hourglass,
        permission: PERMISSIONS.REPORTS_READ,
      },
    ],
  },
  {
    label: 'Purchases',
    items: [
      { label: 'Vendors', to: '/vendors', icon: Truck, permission: PERMISSIONS.VENDORS_READ },
      {
        label: 'Purchase Orders',
        to: '/finance/purchase-orders',
        icon: ClipboardCheck,
        permission: PERMISSIONS.PURCHASES_READ,
      },
      {
        label: 'Bills',
        to: '/finance/bills',
        icon: FileInput,
        permission: PERMISSIONS.PURCHASES_READ,
      },
      {
        label: 'Payables',
        to: '/finance/payables',
        icon: Receipt,
        permission: PERMISSIONS.REPORTS_READ,
      },
    ],
  },
  {
    label: 'People & Tools',
    items: [
      {
        label: 'Employees',
        to: '/people/employees',
        icon: UserRound,
        permission: PERMISSIONS.HR_READ,
      },
      { label: 'Payroll', to: '/people/payroll', icon: Wallet, permission: PERMISSIONS.HR_READ },
      {
        label: 'Software',
        to: '/software',
        icon: AppWindow,
        permission: PERMISSIONS.SOFTWARE_READ,
      },
    ],
  },
  {
    label: 'Websites & Infrastructure',
    items: [
      {
        label: 'Websites',
        to: '/infrastructure/websites',
        icon: Globe,
        permission: PERMISSIONS.INFRA_READ,
      },
      {
        label: 'Renewals & Expiry',
        to: '/infrastructure/renewals',
        icon: CalendarClock,
        permission: PERMISSIONS.INFRA_READ,
      },
      {
        label: 'Maintenance Logs',
        to: '/infrastructure/maintenance',
        icon: Wrench,
        permission: PERMISSIONS.INFRA_READ,
      },
    ],
  },
  {
    label: 'AMC & Subscriptions',
    items: [
      {
        label: 'Contracts',
        to: '/amc/contracts',
        icon: FileSignature,
        permission: PERMISSIONS.AMC_READ,
      },
      {
        label: 'Maintenance Plans',
        to: '/amc/plans',
        icon: ClipboardList,
        permission: PERMISSIONS.AMC_READ,
      },
    ],
  },
  {
    label: 'Projects & Services',
    items: [
      { label: 'Projects', to: '/projects', icon: Factory, permission: PERMISSIONS.PROJECTS_READ },
      {
        label: 'Digital Marketing',
        to: '/marketing/contracts',
        icon: Megaphone,
        permission: PERMISSIONS.MARKETING_READ,
      },
      {
        label: 'Training Batches',
        to: '/training/batches',
        icon: GraduationCap,
        permission: PERMISSIONS.TRAINING_READ,
      },
      {
        label: 'Institutions & Courses',
        to: '/training/catalog',
        icon: Building2,
        permission: PERMISSIONS.TRAINING_READ,
      },
    ],
  },
  {
    label: 'Banking',
    items: [
      {
        label: 'Payments',
        to: '/finance/payments',
        icon: HandCoins,
        permission: PERMISSIONS.PAYMENTS_READ,
      },
      {
        label: 'Bank & Cash',
        to: '/finance/bank-accounts',
        icon: Landmark,
        permission: PERMISSIONS.BANKING_READ,
      },
      {
        label: 'Transfers',
        to: '/finance/transfers',
        icon: ArrowLeftRight,
        permission: PERMISSIONS.BANKING_READ,
      },
      {
        label: 'Razorpay',
        to: '/finance/razorpay',
        icon: Repeat,
        permission: PERMISSIONS.GATEWAY_READ,
      },
    ],
  },
  {
    label: 'Reports',
    items: [
      {
        label: 'Profit & Loss',
        to: '/finance/profit-loss',
        icon: TrendingUp,
        permission: PERMISSIONS.REPORTS_READ,
      },
      {
        label: 'Cash Receipts & Payments',
        to: '/finance/cash',
        icon: Wallet,
        permission: PERMISSIONS.REPORTS_READ,
      },
      {
        label: 'Balance Sheet',
        to: '/finance/balance-sheet',
        icon: BalanceIcon,
        permission: PERMISSIONS.REPORTS_READ,
      },
      {
        label: 'Cash Flow',
        to: '/finance/cash-flow',
        icon: Activity,
        permission: PERMISSIONS.REPORTS_READ,
      },
      {
        label: 'Recurring Revenue',
        to: '/finance/recurring-revenue',
        icon: Repeat2,
        permission: PERMISSIONS.REPORTS_READ,
      },
      {
        label: 'Renewal Forecast',
        to: '/finance/renewal-forecast',
        icon: CalendarForecast,
        permission: PERMISSIONS.REPORTS_READ,
      },
      {
        label: 'Salary Summary',
        to: '/finance/salary-summary',
        icon: BarChart3,
        permission: PERMISSIONS.HR_READ,
      },
      {
        label: 'Trial Balance',
        to: '/finance/trial-balance',
        icon: Scale,
        permission: PERMISSIONS.LEDGER_READ,
      },
      {
        label: 'General Ledger',
        to: '/finance/general-ledger',
        icon: BookOpen,
        permission: PERMISSIONS.LEDGER_READ,
      },
    ],
  },
  {
    label: 'Accounting',
    items: [
      {
        label: 'Chart of Accounts',
        to: '/finance/accounts',
        icon: ListTree,
        permission: PERMISSIONS.LEDGER_READ,
      },
      {
        label: 'Journal Entries',
        to: '/finance/journals',
        icon: BookOpenText,
        permission: PERMISSIONS.LEDGER_READ,
      },
      {
        label: 'Periods',
        to: '/finance/periods',
        icon: CalendarRange,
        permission: PERMISSIONS.LEDGER_READ,
      },
    ],
  },
  {
    label: 'Administration',
    items: [
      {
        label: 'Notifications',
        to: '/notifications',
        icon: Bell,
        permission: PERMISSIONS.NOTIFICATIONS_READ,
      },
      {
        label: 'Background Jobs',
        to: '/system/jobs',
        icon: Cog,
        permission: PERMISSIONS.SYSTEM_STATUS_READ,
      },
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

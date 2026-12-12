/**
 * Permission catalogue. Server-side enforcement uses these keys on every protected route.
 * New modules add their permissions here; the seed grants all of them to SUPER_ADMIN.
 */
export const PERMISSIONS = {
  SETTINGS_READ: 'settings:read',
  SETTINGS_WRITE: 'settings:write',
  AUDIT_READ: 'audit:read',
  USERS_MANAGE: 'users:manage',
  SYSTEM_STATUS_READ: 'system:status:read',
  LEDGER_READ: 'ledger:read',
  LEDGER_ACCOUNTS_MANAGE: 'ledger:accounts:manage',
  JOURNALS_WRITE: 'ledger:journals:write',
  JOURNALS_POST: 'ledger:journals:post',
  JOURNALS_REVERSE: 'ledger:journals:reverse',
  PERIODS_MANAGE: 'ledger:periods:manage',
  CLIENTS_READ: 'clients:read',
  CLIENTS_WRITE: 'clients:write',
  VENDORS_READ: 'vendors:read',
  VENDORS_WRITE: 'vendors:write',
  SALES_READ: 'sales:read',
  SALES_WRITE: 'sales:write',
  SALES_POST: 'sales:post',
  PURCHASES_READ: 'purchases:read',
  PURCHASES_WRITE: 'purchases:write',
  PURCHASES_POST: 'purchases:post',
  PAYMENTS_READ: 'payments:read',
  PAYMENTS_WRITE: 'payments:write',
  BANKING_READ: 'banking:read',
  BANKING_WRITE: 'banking:write',
  REPORTS_READ: 'reports:read',
  INFRA_READ: 'infra:read',
  INFRA_WRITE: 'infra:write',
  INFRA_SECRETS_REVEAL: 'infra:secrets:reveal',
  NOTIFICATIONS_READ: 'notifications:read',
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];
export const ALL_PERMISSIONS: readonly Permission[] = Object.values(PERMISSIONS);

export const PERMISSION_DESCRIPTIONS: Record<Permission, string> = {
  'settings:read': 'View company and system settings',
  'settings:write': 'Change company and system settings',
  'audit:read': 'View the audit log',
  'users:manage': 'Manage users, roles and sessions',
  'system:status:read': 'View system status and health',
  'ledger:read': 'View the chart of accounts, journals, general ledger and trial balance',
  'ledger:accounts:manage': 'Create and edit ledger accounts',
  'ledger:journals:write': 'Create and edit draft journal entries',
  'ledger:journals:post': 'Post journal entries to the ledger',
  'ledger:journals:reverse': 'Reverse posted journal entries',
  'ledger:periods:manage': 'Close and reopen accounting periods',
  'clients:read': 'View clients',
  'clients:write': 'Create, edit and archive clients',
  'vendors:read': 'View vendors',
  'vendors:write': 'Create, edit and archive vendors',
  'sales:read': 'View invoices',
  'sales:write': 'Create and edit draft invoices',
  'sales:post': 'Issue and cancel invoices',
  'purchases:read': 'View vendor bills',
  'purchases:write': 'Create and edit draft vendor bills',
  'purchases:post': 'Record and cancel vendor bills',
  'payments:read': 'View receipts and payments',
  'payments:write': 'Record, allocate and void receipts and payments',
  'banking:read': 'View bank and cash accounts, transfers and reconciliation',
  'banking:write': 'Manage bank accounts, transfers and statement lines',
  'reports:read': 'View financial reports and the dashboard',
  'infra:read': 'View websites, domains, hosting, SSL, servers and maintenance logs',
  'infra:write': 'Manage websites and infrastructure records, renewals and reminder settings',
  'infra:secrets:reveal': 'Reveal stored server credentials (every reveal is audited)',
  'notifications:read': 'View and dismiss notifications',
};

export const SUPER_ADMIN_ROLE = 'SUPER_ADMIN';

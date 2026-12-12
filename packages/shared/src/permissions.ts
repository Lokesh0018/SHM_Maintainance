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
};

export const SUPER_ADMIN_ROLE = 'SUPER_ADMIN';

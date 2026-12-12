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
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];
export const ALL_PERMISSIONS: readonly Permission[] = Object.values(PERMISSIONS);

export const PERMISSION_DESCRIPTIONS: Record<Permission, string> = {
  'settings:read': 'View company and system settings',
  'settings:write': 'Change company and system settings',
  'audit:read': 'View the audit log',
  'users:manage': 'Manage users, roles and sessions',
  'system:status:read': 'View system status and health',
};

export const SUPER_ADMIN_ROLE = 'SUPER_ADMIN';

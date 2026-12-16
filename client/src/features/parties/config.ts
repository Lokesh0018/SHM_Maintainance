import {
  PERMISSIONS,
  clientInputSchema,
  vendorInputSchema,
  type Permission,
} from '@businessos/shared';

export interface PartyConfig {
  kind: 'client' | 'vendor';
  singular: string;
  plural: string;
  apiPath: '/clients' | '/vendors';
  route: '/clients' | '/vendors';
  readPermission: Permission;
  writePermission: Permission;
  schema: typeof clientInputSchema | typeof vendorInputSchema;
  /** Documents listed on the party's page (vendor bills). Clients have none: invoice pages were
   *  removed at the owner's request (2026-12-15). */
  documents: { label: string; apiPath: '/bills'; route: string; newLabel: string } | null;
  outstandingLabel: string;
}

export const CLIENT_CONFIG: PartyConfig = {
  kind: 'client',
  singular: 'Client',
  plural: 'Clients',
  apiPath: '/clients',
  route: '/clients',
  readPermission: PERMISSIONS.CLIENTS_READ,
  writePermission: PERMISSIONS.CLIENTS_WRITE,
  schema: clientInputSchema,
  documents: null,
  outstandingLabel: 'Receivable',
};

export const VENDOR_CONFIG: PartyConfig = {
  kind: 'vendor',
  singular: 'Vendor',
  plural: 'Vendors',
  apiPath: '/vendors',
  route: '/vendors',
  readPermission: PERMISSIONS.VENDORS_READ,
  writePermission: PERMISSIONS.VENDORS_WRITE,
  schema: vendorInputSchema,
  documents: { label: 'Bills', apiPath: '/bills', route: '/finance/bills', newLabel: 'New bill' },
  outstandingLabel: 'Payable',
};

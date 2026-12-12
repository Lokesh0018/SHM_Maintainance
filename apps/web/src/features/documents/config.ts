import { PERMISSIONS, type Permission } from '@businessos/shared';

export interface DocConfig {
  kind: 'invoice' | 'bill';
  singular: string;
  plural: string;
  apiPath: '/invoices' | '/bills';
  route: '/finance/invoices' | '/finance/bills';
  partyApi: '/clients' | '/vendors';
  partyLabel: string;
  partyRoute: '/clients' | '/vendors';
  dateLabel: string;
  postAction: 'issue' | 'post';
  postLabel: string;
  readPermission: Permission;
  writePermission: Permission;
  postPermission: Permission;
  openStatuses: string[];
  paymentDirection: 'RECEIPT' | 'DISBURSEMENT';
}

export const INVOICE_CONFIG: DocConfig = {
  kind: 'invoice',
  singular: 'Invoice',
  plural: 'Invoices',
  apiPath: '/invoices',
  route: '/finance/invoices',
  partyApi: '/clients',
  partyLabel: 'Client',
  partyRoute: '/clients',
  dateLabel: 'Issue date',
  postAction: 'issue',
  postLabel: 'Issue invoice',
  readPermission: PERMISSIONS.SALES_READ,
  writePermission: PERMISSIONS.SALES_WRITE,
  postPermission: PERMISSIONS.SALES_POST,
  openStatuses: ['ISSUED', 'PARTIALLY_PAID'],
  paymentDirection: 'RECEIPT',
};

export const BILL_CONFIG: DocConfig = {
  kind: 'bill',
  singular: 'Bill',
  plural: 'Vendor bills',
  apiPath: '/bills',
  route: '/finance/bills',
  partyApi: '/vendors',
  partyLabel: 'Vendor',
  partyRoute: '/vendors',
  dateLabel: 'Bill date',
  postAction: 'post',
  postLabel: 'Record bill',
  readPermission: PERMISSIONS.PURCHASES_READ,
  writePermission: PERMISSIONS.PURCHASES_WRITE,
  postPermission: PERMISSIONS.PURCHASES_POST,
  openStatuses: ['OPEN', 'PARTIALLY_PAID'],
  paymentDirection: 'DISBURSEMENT',
};

/** Normalised fields shared by invoice and bill DTOs, for generic screens. */
export interface DocView {
  id: string;
  number: string | null;
  reference?: string;
  date: string;
  dueDate: string;
  status: string;
  party: { id: string; name: string };
  total: string;
  outstanding: string;
}

export function toDocView(d: Record<string, unknown>): DocView {
  const party = (d.client ?? d.vendor) as { id: string; name: string };
  return {
    id: d.id as string,
    number: (d.invoiceNumber ?? d.billNumber ?? null) as string | null,
    ...(typeof d.vendorBillNumber === 'string' ? { reference: d.vendorBillNumber } : {}),
    date: (d.issueDate ?? d.billDate) as string,
    dueDate: d.dueDate as string,
    status: d.status as string,
    party,
    total: d.total as string,
    outstanding: d.outstanding as string,
  };
}

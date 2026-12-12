import {
  BILLING_CYCLES,
  MAINTENANCE_CATEGORIES,
  WEBSITE_ENVIRONMENTS,
  domainInputSchema,
  hostingInputSchema,
  serverInputSchema,
  sslInputSchema,
  type AssetType,
} from '@businessos/shared';
import { AlertTriangle, CalendarClock, CheckCircle2, Clock, Ban } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

const title = (v: string) => v.charAt(0) + v.slice(1).toLowerCase().replace(/_/g, ' ');
export const ENV_OPTIONS = WEBSITE_ENVIRONMENTS.map((v) => ({ value: v, label: title(v) }));
export const CYCLE_OPTIONS = BILLING_CYCLES.map((v) => ({ value: v, label: title(v) }));
export const CATEGORY_OPTIONS = MAINTENANCE_CATEGORIES.map((v) => ({ value: v, label: title(v) }));
export const STATUS_OPTIONS = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'CANCELLED', label: 'Cancelled / transferred out' },
];

/** Expiry status with icon + text (never colour alone). */
export function ExpiryBadge({ daysLeft, status }: { daysLeft: number | null; status?: string }) {
  if (status === 'CANCELLED')
    return (
      <Badge>
        <Ban aria-hidden /> Cancelled
      </Badge>
    );
  if (daysLeft === null)
    return (
      <Badge>
        <CalendarClock aria-hidden /> No expiry
      </Badge>
    );
  if (daysLeft < 0)
    return (
      <Badge tone="danger">
        <AlertTriangle aria-hidden /> Expired {Math.abs(daysLeft)}d ago
      </Badge>
    );
  if (daysLeft === 0)
    return (
      <Badge tone="danger">
        <AlertTriangle aria-hidden /> Expires today
      </Badge>
    );
  if (daysLeft <= 7)
    return (
      <Badge tone="danger">
        <Clock aria-hidden /> {daysLeft}d left
      </Badge>
    );
  if (daysLeft <= 30)
    return (
      <Badge tone="warning">
        <Clock aria-hidden /> {daysLeft}d left
      </Badge>
    );
  return (
    <Badge tone="success">
      <CheckCircle2 aria-hidden /> {daysLeft}d left
    </Badge>
  );
}

export type FieldKind =
  'text' | 'date' | 'money' | 'select' | 'checkbox' | 'textarea' | 'domainSelect';
export interface FieldDef {
  name: string;
  label: string;
  kind: FieldKind;
  required?: boolean;
  hint?: string;
  options?: { value: string; label: string }[];
  wide?: boolean;
}

const common: FieldDef[] = [
  { name: 'autoRenew', label: 'Renews automatically', kind: 'checkbox' },
  { name: 'status', label: 'Status', kind: 'select', options: STATUS_OPTIONS, required: true },
  { name: 'notes', label: 'Notes', kind: 'textarea', wide: true },
];

export const ASSET_FORMS: Record<
  AssetType,
  {
    path: string;
    schema:
      | typeof domainInputSchema
      | typeof hostingInputSchema
      | typeof sslInputSchema
      | typeof serverInputSchema;
    fields: FieldDef[];
    defaults: Record<string, unknown>;
  }
> = {
  DOMAIN: {
    path: 'domains',
    schema: domainInputSchema,
    fields: [
      {
        name: 'name',
        label: 'Domain',
        kind: 'text',
        required: true,
        hint: 'e.g. shmtechnologies.in (no https://)',
      },
      { name: 'registrar', label: 'Registrar', kind: 'text' },
      { name: 'dnsProvider', label: 'DNS provider', kind: 'text' },
      { name: 'registeredOn', label: 'Registered on', kind: 'date' },
      { name: 'expiresOn', label: 'Expires on', kind: 'date', required: true },
      {
        name: 'renewalCost',
        label: 'Renewal cost (₹)',
        kind: 'money',
        hint: 'Reference only; record the actual payment as a vendor bill.',
      },
      ...common,
    ],
    defaults: {
      name: '',
      registrar: '',
      dnsProvider: '',
      registeredOn: '',
      expiresOn: '',
      renewalCost: '',
      autoRenew: false,
      status: 'ACTIVE',
      notes: '',
    },
  },
  HOSTING: {
    path: 'hosting',
    schema: hostingInputSchema,
    fields: [
      { name: 'provider', label: 'Provider', kind: 'text', required: true },
      { name: 'plan', label: 'Plan', kind: 'text' },
      { name: 'startDate', label: 'Start date', kind: 'date' },
      { name: 'expiresOn', label: 'Renewal / expiry date', kind: 'date', required: true },
      { name: 'cost', label: 'Cost (₹)', kind: 'money', hint: 'Reference only.' },
      {
        name: 'billingCycle',
        label: 'Billing cycle',
        kind: 'select',
        options: CYCLE_OPTIONS,
        required: true,
      },
      ...common,
    ],
    defaults: {
      provider: '',
      plan: '',
      startDate: '',
      expiresOn: '',
      cost: '',
      billingCycle: 'ANNUAL',
      autoRenew: false,
      status: 'ACTIVE',
      notes: '',
    },
  },
  SSL: {
    path: 'ssl-certificates',
    schema: sslInputSchema,
    fields: [
      {
        name: 'commonName',
        label: 'Common name',
        kind: 'text',
        required: true,
        hint: 'e.g. www.example.com or *.example.com',
      },
      { name: 'domainId', label: 'Domain', kind: 'domainSelect' },
      { name: 'issuer', label: 'Issuer', kind: 'text' },
      { name: 'validFrom', label: 'Valid from', kind: 'date' },
      { name: 'expiresOn', label: 'Valid to', kind: 'date', required: true },
      ...common,
    ],
    defaults: {
      commonName: '',
      domainId: '',
      issuer: '',
      validFrom: '',
      expiresOn: '',
      autoRenew: false,
      status: 'ACTIVE',
      notes: '',
    },
  },
  SERVER: {
    path: 'servers',
    schema: serverInputSchema,
    fields: [
      { name: 'name', label: 'Name', kind: 'text', required: true },
      { name: 'provider', label: 'Provider', kind: 'text', required: true },
      {
        name: 'environment',
        label: 'Environment',
        kind: 'select',
        options: ENV_OPTIONS,
        required: true,
      },
      { name: 'hostIdentifier', label: 'Hostname or IP', kind: 'text' },
      { name: 'region', label: 'Region', kind: 'text' },
      { name: 'plan', label: 'Plan', kind: 'text' },
      { name: 'expiresOn', label: 'Renewal date', kind: 'date' },
      { name: 'cost', label: 'Cost (₹)', kind: 'money', hint: 'Reference only.' },
      {
        name: 'billingCycle',
        label: 'Billing cycle',
        kind: 'select',
        options: CYCLE_OPTIONS,
        required: true,
      },
      ...common,
    ],
    defaults: {
      name: '',
      provider: '',
      environment: 'PRODUCTION',
      hostIdentifier: '',
      region: '',
      plan: '',
      expiresOn: '',
      cost: '',
      billingCycle: 'MONTHLY',
      autoRenew: false,
      status: 'ACTIVE',
      notes: '',
    },
  },
};

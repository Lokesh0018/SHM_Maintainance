import { z } from 'zod';
import { paginationQuerySchema } from './api.js';
import { isoDateSchema } from './dates.js';

export const WEBSITE_ENVIRONMENTS = ['PRODUCTION', 'STAGING', 'DEVELOPMENT'] as const;
export type WebsiteEnvironment = (typeof WEBSITE_ENVIRONMENTS)[number];
export const WEBSITE_STATUSES = ['ACTIVE', 'MAINTENANCE', 'PAUSED', 'ARCHIVED'] as const;
export type WebsiteStatus = (typeof WEBSITE_STATUSES)[number];
export const ASSET_STATUSES = ['ACTIVE', 'CANCELLED'] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number];
export const BILLING_CYCLES = [
  'MONTHLY',
  'QUARTERLY',
  'ANNUAL',
  'BIENNIAL',
  'ONE_TIME',
  'OTHER',
] as const;
export type BillingCycle = (typeof BILLING_CYCLES)[number];
export const ASSET_TYPES = ['DOMAIN', 'HOSTING', 'SSL', 'SERVER'] as const;
export type AssetType = (typeof ASSET_TYPES)[number];
export const ASSET_TYPE_LABELS: Record<AssetType, string> = {
  DOMAIN: 'Domain',
  HOSTING: 'Hosting',
  SSL: 'SSL certificate',
  SERVER: 'Server',
};
export const MAINTENANCE_CATEGORIES = [
  'UPDATE',
  'BACKUP',
  'SECURITY',
  'CONTENT',
  'PERFORMANCE',
  'INCIDENT',
  'OTHER',
] as const;
export type MaintenanceCategory = (typeof MAINTENANCE_CATEGORIES)[number];

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullable();
const required = (max: number, label: string) =>
  z
    .string()
    .trim()
    .min(1, { error: `${label} is required` })
    .max(max);
const optionalDate = z
  .string()
  .trim()
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .pipe(isoDateSchema.nullable());
const optionalMoney = z
  .string()
  .trim()
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .refine((v) => v === null || /^\d{1,13}(\.\d{1,2})?$/.test(v), {
    error: 'Enter an amount like 1250.50',
  });
const optionalUuid = z
  .string()
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .pipe(z.uuid().nullable());

/** Lower-case hostname such as shmtechnologies.in or sub.example.co.uk. */
export const DOMAIN_PATTERN =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export const websiteInputSchema = z.object({
  clientId: optionalUuid,
  name: required(160, 'Name'),
  primaryUrl: z
    .string()
    .trim()
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .refine((v) => v === null || /^https?:\/\/[^\s]+$/i.test(v), {
      error: 'Enter a full URL, e.g. https://example.com',
    }),
  techStack: text(200),
  environment: z.enum(WEBSITE_ENVIRONMENTS),
  status: z.enum(WEBSITE_STATUSES),
  notes: text(4000),
});
export type WebsiteInput = z.input<typeof websiteInputSchema>;

const assetCommon = {
  websiteId: z.uuid({ error: 'Choose a website' }),
  autoRenew: z.boolean(),
  status: z.enum(ASSET_STATUSES),
  notes: text(2000),
};

export const domainInputSchema = z
  .object({
    ...assetCommon,
    name: z
      .string()
      .trim()
      .toLowerCase()
      .refine((v) => DOMAIN_PATTERN.test(v), {
        error: 'Enter a domain like example.com (no https://)',
      }),
    registrar: text(120),
    dnsProvider: text(120),
    registeredOn: optionalDate,
    expiresOn: isoDateSchema,
    renewalCost: optionalMoney,
  })
  .refine((v) => v.registeredOn === null || v.registeredOn <= v.expiresOn, {
    error: 'Expiry must be after registration',
    path: ['expiresOn'],
  });
export type DomainInput = z.input<typeof domainInputSchema>;

export const hostingInputSchema = z
  .object({
    ...assetCommon,
    provider: required(120, 'Provider'),
    plan: text(120),
    startDate: optionalDate,
    expiresOn: isoDateSchema,
    cost: optionalMoney,
    billingCycle: z.enum(BILLING_CYCLES),
  })
  .refine((v) => v.startDate === null || v.startDate <= v.expiresOn, {
    error: 'Renewal date must be after the start date',
    path: ['expiresOn'],
  });
export type HostingInput = z.input<typeof hostingInputSchema>;

export const sslInputSchema = z
  .object({
    ...assetCommon,
    domainId: optionalUuid,
    commonName: required(253, 'Common name'),
    issuer: text(120),
    validFrom: optionalDate,
    expiresOn: isoDateSchema,
  })
  .refine((v) => v.validFrom === null || v.validFrom <= v.expiresOn, {
    error: 'Valid-to must be after valid-from',
    path: ['expiresOn'],
  });
export type SslInput = z.input<typeof sslInputSchema>;

export const serverInputSchema = z.object({
  ...assetCommon,
  name: required(120, 'Name'),
  provider: required(120, 'Provider'),
  environment: z.enum(WEBSITE_ENVIRONMENTS),
  hostIdentifier: text(253),
  region: text(80),
  plan: text(120),
  expiresOn: optionalDate,
  cost: optionalMoney,
  billingCycle: z.enum(BILLING_CYCLES),
});
export type ServerInput = z.input<typeof serverInputSchema>;

export const renewSchema = z
  .object({
    renewedOn: isoDateSchema,
    newExpiry: isoDateSchema,
    cost: optionalMoney,
    notes: text(500),
  })
  .refine((v) => v.newExpiry > v.renewedOn, {
    error: 'The new expiry must be after the renewal date',
    path: ['newExpiry'],
  });
export type RenewInput = z.input<typeof renewSchema>;

/**
 * Credentials: prefer a pointer to an external password manager. A secret, if given, is stored
 * AES-256-GCM encrypted and is never returned by list or detail endpoints.
 */
export const credentialInputSchema = z
  .object({
    label: required(120, 'Label'),
    username: text(120),
    vaultReference: text(300),
    secret: z
      .string()
      .max(4000)
      .transform((v) => (v === '' ? null : v))
      .nullable(),
  })
  .refine((v) => v.vaultReference !== null || v.secret !== null, {
    error: 'Give a password-manager reference or a secret',
    path: ['vaultReference'],
  });
export type CredentialInput = z.input<typeof credentialInputSchema>;

export const maintenanceLogInputSchema = z.object({
  websiteId: z.uuid({ error: 'Choose a website' }),
  performedOn: isoDateSchema,
  category: z.enum(MAINTENANCE_CATEGORIES),
  summary: required(200, 'Summary'),
  details: text(4000),
  durationMinutes: z.coerce.number().int().min(0).max(100_000).nullable(),
  performedBy: text(120),
});
export type MaintenanceLogInput = z.input<typeof maintenanceLogInputSchema>;

export const reminderSettingsSchema = z.object({
  days: z
    .array(z.number().int().min(1).max(365))
    .min(1, { error: 'Add at least one reminder' })
    .max(8)
    .refine((d) => new Set(d).size === d.length, {
      error: 'Each reminder window must be different',
    }),
});
export type ReminderSettings = z.infer<typeof reminderSettingsSchema>;
export const DEFAULT_REMINDER_DAYS = [30, 15, 7, 3];

export const websiteListQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(WEBSITE_STATUSES).optional(),
  clientId: z.uuid().optional(),
});
export type WebsiteListQuery = z.infer<typeof websiteListQuerySchema>;

export const expiringQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(730).default(90),
  type: z.enum(ASSET_TYPES).optional(),
  includeCancelled: z.enum(['true', 'false']).optional(),
});

export const maintenanceListQuerySchema = paginationQuerySchema.extend({
  websiteId: z.uuid().optional(),
  category: z.enum(MAINTENANCE_CATEGORIES).optional(),
});

// ── DTOs ────────────────────────────────────────────────────────────────

export interface WebsiteSummaryDto {
  id: string;
  name: string;
  primaryUrl: string | null;
  environment: WebsiteEnvironment;
  status: WebsiteStatus;
  techStack: string | null;
  client: { id: string; name: string } | null;
  counts: { domains: number; hosting: number; ssl: number; servers: number };
  /** Soonest active expiry across the website's assets. */
  nextExpiry: { type: AssetType; name: string; expiresOn: string; daysLeft: number } | null;
  updatedAt: string;
}

interface AssetBase {
  id: string;
  websiteId: string | null;
  status: AssetStatus;
  autoRenew: boolean;
  expiresOn: string | null;
  daysLeft: number | null;
  notes: string | null;
  updatedAt: string;
}

export interface DomainDto extends AssetBase {
  name: string;
  registrar: string | null;
  dnsProvider: string | null;
  registeredOn: string | null;
  renewalCost: string | null;
}
export interface HostingDto extends AssetBase {
  provider: string;
  plan: string | null;
  startDate: string | null;
  cost: string | null;
  billingCycle: BillingCycle;
}
export interface SslDto extends AssetBase {
  commonName: string;
  issuer: string | null;
  validFrom: string | null;
  domainId: string | null;
}
export interface CredentialSummaryDto {
  id: string;
  label: string;
  username: string | null;
  vaultReference: string | null;
  hasStoredSecret: boolean;
  createdAt: string;
}
export interface ServerDto extends AssetBase {
  name: string;
  provider: string;
  environment: WebsiteEnvironment;
  hostIdentifier: string | null;
  region: string | null;
  plan: string | null;
  cost: string | null;
  billingCycle: BillingCycle;
  credentials: CredentialSummaryDto[];
}

export interface RenewalEventDto {
  id: string;
  assetType: AssetType;
  assetId: string;
  assetName: string;
  previousExpiry: string | null;
  newExpiry: string;
  renewedOn: string;
  cost: string | null;
  notes: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface MaintenanceLogDto {
  id: string;
  websiteId: string;
  websiteName: string;
  performedOn: string;
  category: MaintenanceCategory;
  summary: string;
  details: string | null;
  durationMinutes: number | null;
  performedBy: string | null;
  createdAt: string;
}

export interface WebsiteDto extends Omit<WebsiteSummaryDto, 'counts'> {
  notes: string | null;
  domains: DomainDto[];
  hosting: HostingDto[];
  ssl: SslDto[];
  servers: ServerDto[];
  renewals: RenewalEventDto[];
  createdAt: string;
}

/** One website with every asset, for the Websites overview page. Server credentials are not included. */
export interface WebsitePortfolioDto extends Omit<WebsiteSummaryDto, 'counts' | 'updatedAt'> {
  domains: DomainDto[];
  hosting: HostingDto[];
  ssl: SslDto[];
  servers: Omit<ServerDto, 'credentials'>[];
  /** Yearly running cost of this website's active assets (same rules as the summary). */
  annualCost: string;
}

/** Totals for the Websites overview page, computed on the server (active assets only). */
export interface WebsitePortfolioSummaryDto {
  websites: number;
  domains: number;
  hosting: number;
  ssl: number;
  servers: number;
  /** Yearly running cost: monthly x12, quarterly x4, biennial /2; one-time and other excluded. */
  annualCost: string;
  dueIn30Days: { count: number; cost: string };
  expired: number;
  manualRenewal: number;
}

export interface WebsitePortfolioResponse {
  websites: WebsitePortfolioDto[];
  summary: WebsitePortfolioSummaryDto;
}

export interface ExpiringAssetDto {
  type: AssetType;
  id: string;
  name: string;
  detail: string | null;
  expiresOn: string;
  daysLeft: number;
  autoRenew: boolean;
  status: AssetStatus;
  cost: string | null;
  website: { id: string; name: string } | null;
  client: { id: string; name: string } | null;
}

export interface ExpiringReportDto {
  asOf: string;
  days: number;
  counts: { expired: number; within7: number; within30: number; within90: number };
  assets: ExpiringAssetDto[];
}

/** Whole days from `fromIso` to `toIso` (business dates, no time zone). */
export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round(
    (Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000,
  );
}

export type ReminderStage = { kind: 'window'; days: number } | { kind: 'expired' } | null;

/**
 * The reminder stage for an asset `daysLeft` days from expiry: the smallest configured window that
 * still contains it (e.g. windows 30/15/7/3 and 10 days left → the 15-day window). One notification
 * is raised per (asset, expiry date, stage), so each window fires once; if runs were missed, only the
 * most urgent current window fires, never a burst of older ones.
 */
export function reminderStage(daysLeft: number, windows: readonly number[]): ReminderStage {
  if (daysLeft < 0) return { kind: 'expired' };
  const applicable = windows.filter((w) => daysLeft <= w);
  if (applicable.length === 0) return null;
  return { kind: 'window', days: Math.min(...applicable) };
}

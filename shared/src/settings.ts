import { z } from 'zod';

/** GSTIN structure: 2-digit state code, PAN (10), entity code, 'Z', checksum. */
export const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullable();

export const companySettingsSchema = z.object({
  legalName: z.string().trim().min(1, { error: 'Legal name is required' }).max(200),
  displayName: z.string().trim().min(1, { error: 'Display name is required' }).max(100),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .refine((v) => v === null || GSTIN_PATTERN.test(v), {
      error: 'Enter a valid 15-character GSTIN',
    }),
  pan: z
    .string()
    .trim()
    .toUpperCase()
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .refine((v) => v === null || /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(v), { error: 'Enter a valid PAN' }),
  email: z
    .string()
    .trim()
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .refine((v) => v === null || z.email().safeParse(v).success, { error: 'Enter a valid email' }),
  phone: optionalText(30),
  addressLine1: optionalText(200),
  addressLine2: optionalText(200),
  city: optionalText(100),
  state: optionalText(100),
  stateCode: z
    .string()
    .trim()
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .refine((v) => v === null || /^\d{2}$/.test(v), { error: 'State code is 2 digits' }),
  postalCode: z
    .string()
    .trim()
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .refine((v) => v === null || /^\d{6}$/.test(v), { error: 'PIN code is 6 digits' }),
});
export type CompanySettingsInput = z.input<typeof companySettingsSchema>;
export type CompanySettingsUpdate = z.output<typeof companySettingsSchema>;

export interface CompanySettings extends CompanySettingsUpdate {
  baseCurrency: 'INR';
  timezone: string;
  financialYearStartMonth: number;
  updatedAt: string;
}

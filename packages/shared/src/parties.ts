import { z } from 'zod';
import { paginationQuerySchema } from './api.js';
import { GSTIN_PATTERN } from './settings.js';

export const CLIENT_TYPES = ['BUSINESS', 'INDIVIDUAL', 'INSTITUTION', 'GOVERNMENT'] as const;
export type ClientType = (typeof CLIENT_TYPES)[number];
export const PARTY_STATUSES = ['ACTIVE', 'ARCHIVED'] as const;
export type PartyStatus = (typeof PARTY_STATUSES)[number];

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullable();

const optionalPattern = (pattern: RegExp, message: string, upper = false) =>
  z
    .string()
    .trim()
    .transform((v) => (upper ? v.toUpperCase() : v))
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .refine((v) => v === null || pattern.test(v), { error: message });

/** Shared shape of clients and vendors (both are trading parties). */
const partyBase = {
  name: z.string().trim().min(1, { error: 'Name is required' }).max(160),
  contactName: optional(120),
  email: optionalPattern(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Enter a valid email'),
  phone: optional(30),
  gstin: optionalPattern(GSTIN_PATTERN, 'Enter a valid 15-character GSTIN', true),
  pan: optionalPattern(/^[A-Z]{5}[0-9]{4}[A-Z]$/, 'Enter a valid PAN', true),
  addressLine1: optional(200),
  addressLine2: optional(200),
  city: optional(100),
  state: optional(100),
  stateCode: optionalPattern(/^\d{2}$/, 'State code is 2 digits'),
  postalCode: optionalPattern(/^\d{6}$/, 'PIN code is 6 digits'),
  notes: optional(2000),
};

export const clientInputSchema = z.object({ ...partyBase, clientType: z.enum(CLIENT_TYPES) });
export type ClientInput = z.input<typeof clientInputSchema>;
export const vendorInputSchema = z.object(partyBase);
export type VendorInput = z.input<typeof vendorInputSchema>;

export const partyListQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(100).optional(),
  status: z.enum(PARTY_STATUSES).optional(),
});
export type PartyListQuery = z.infer<typeof partyListQuerySchema>;

export interface PartyDto {
  id: string;
  name: string;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  gstin: string | null;
  pan: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  stateCode: string | null;
  postalCode: string | null;
  notes: string | null;
  status: PartyStatus;
  createdAt: string;
  updatedAt: string;
  /** Open documents minus unapplied advances, from the sub-ledger. */
  outstanding: string;
  /** Unallocated receipts/payments (advances) held for this party. */
  advance: string;
}

export interface ClientDto extends PartyDto {
  clientType: ClientType;
}
export type VendorDto = PartyDto;

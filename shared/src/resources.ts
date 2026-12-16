import { z } from 'zod';
import { paginationQuerySchema } from './api.js';
import { isoDateSchema } from './dates.js';
import { billLineSchema, type TaxType } from './documents.js';

/**
 * Purchase orders. A purchase order is a commitment to a vendor and never posts; expenses come only
 * from recorded vendor bills (ACCOUNTING_RULES.md §4.6).
 */

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullable();
const optionalDate = z
  .string()
  .trim()
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .pipe(isoDateSchema.nullable());

export interface PurchaseOrderLineDto {
  id: string;
  lineNo: number;
  description: string;
  quantity: string;
  unitPrice: string;
  discount: string;
  taxType: TaxType;
  taxRate: string;
  taxable: string;
  tax: string;
  total: string;
  accountId: string;
  accountName: string;
}

// ───────────────────────────── Purchase orders ─────────────────────────────

export const PURCHASE_ORDER_STATUSES = ['DRAFT', 'ISSUED', 'CLOSED', 'CANCELLED'] as const;
export const purchaseOrderInputSchema = z.object({
  vendorId: z.uuid({ error: 'Choose a vendor' }),
  orderDate: isoDateSchema,
  expectedDate: optionalDate,
  notes: text(2000),
  lines: z.array(billLineSchema).min(1, { error: 'Add at least one line' }).max(100),
});
export type PurchaseOrderInput = z.input<typeof purchaseOrderInputSchema>;

export interface PurchaseOrderSummaryDto {
  id: string;
  orderNumber: string;
  vendor: { id: string; name: string };
  orderDate: string;
  expectedDate: string | null;
  status: (typeof PURCHASE_ORDER_STATUSES)[number];
  /** Commitment only: not an expense until a bill is recorded. */
  total: string;
  taxableTotal: string;
  billed: string;
  billedTaxable: string;
  paid: string;
  remainingToBill: string;
}

export interface PurchaseOrderDto extends PurchaseOrderSummaryDto {
  notes: string | null;
  lines: PurchaseOrderLineDto[];
  bills: { id: string; number: string | null; status: string; total: string; paid: string }[];
}

export const documentStatusQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(100).optional(),
  status: z.string().trim().max(20).optional(),
});

import { z } from 'zod';
import { paginationQuerySchema } from './api.js';
import { isoDateSchema } from './dates.js';
import { Decimal, toMoneyString } from './money.js';

/**
 * Invoice and vendor bill line calculation. Shared by the API (authoritative) and the UI (preview),
 * so the numbers can never diverge. All arithmetic is decimal; each line is rounded half-up to
 * paise; CGST+SGST split the line tax so the two halves always sum to the line tax.
 */
export const TAX_TYPES = ['NONE', 'IGST', 'CGST_SGST'] as const;
export type TaxType = (typeof TAX_TYPES)[number];

export interface CalcLineInput {
  quantity: string;
  unitPrice: string;
  discount: string;
  taxType: TaxType;
  taxRate: string;
}

export interface CalcLine {
  gross: string;
  discount: string;
  taxable: string;
  cgst: string;
  sgst: string;
  igst: string;
  tax: string;
  total: string;
}

export interface CalcTotals {
  subtotal: string;
  discountTotal: string;
  taxableTotal: string;
  cgstTotal: string;
  sgstTotal: string;
  igstTotal: string;
  taxTotal: string;
  total: string;
}

const r2 = (d: Decimal) => d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

export function calculateLine(input: CalcLineInput): CalcLine {
  const gross = r2(new Decimal(input.quantity).times(new Decimal(input.unitPrice)));
  const discount = r2(new Decimal(input.discount));
  if (discount.isNegative() || discount.gt(gross))
    throw new RangeError('Discount must be between 0 and the line amount');
  const taxable = gross.minus(discount);
  const rate = input.taxType === 'NONE' ? new Decimal(0) : new Decimal(input.taxRate);
  if (rate.isNegative() || rate.gt(100)) throw new RangeError('Tax rate must be between 0 and 100');
  const tax = r2(taxable.times(rate).dividedBy(100));
  let cgst = new Decimal(0);
  let sgst = new Decimal(0);
  let igst = new Decimal(0);
  if (input.taxType === 'IGST') igst = tax;
  if (input.taxType === 'CGST_SGST') {
    cgst = r2(tax.dividedBy(2));
    sgst = tax.minus(cgst);
  }
  return {
    gross: toMoneyString(gross),
    discount: toMoneyString(discount),
    taxable: toMoneyString(taxable),
    cgst: toMoneyString(cgst),
    sgst: toMoneyString(sgst),
    igst: toMoneyString(igst),
    tax: toMoneyString(tax),
    total: toMoneyString(taxable.plus(tax)),
  };
}

export function sumLines(lines: readonly CalcLine[]): CalcTotals {
  const sum = (k: keyof CalcLine) =>
    toMoneyString(lines.reduce((acc, l) => acc.plus(l[k]), new Decimal(0)));
  return {
    subtotal: sum('gross'),
    discountTotal: sum('discount'),
    taxableTotal: sum('taxable'),
    cgstTotal: sum('cgst'),
    sgstTotal: sum('sgst'),
    igstTotal: sum('igst'),
    taxTotal: sum('tax'),
    total: sum('total'),
  };
}

const quantity = z
  .string()
  .trim()
  .regex(/^\d{1,9}(\.\d{1,3})?$/, { error: 'Up to 3 decimals' })
  .refine((v) => Number(v) > 0, { error: 'Must be more than 0' });
const amount = z
  .string()
  .trim()
  .regex(/^\d{1,13}(\.\d{1,2})?$/, { error: 'Enter an amount like 1250.50' });
const rate = z
  .string()
  .trim()
  .regex(/^\d{1,3}(\.\d{1,4})?$/, { error: 'Enter a rate like 18' })
  .refine((v) => Number(v) <= 100, { error: 'At most 100%' });

const docLineBase = {
  description: z.string().trim().min(1, { error: 'Describe the item' }).max(500),
  quantity,
  unitPrice: amount,
  discount: amount,
  taxType: z.enum(TAX_TYPES),
  taxRate: rate,
};

const notes = z
  .string()
  .trim()
  .max(2000)
  .transform((v) => (v === '' ? null : v))
  .nullable();

const dueAfterIssue = (v: { issueDate?: string; billDate?: string; dueDate: string }) =>
  v.dueDate >= (v.issueDate ?? v.billDate ?? '');

// ───────────────────────────── Invoices ─────────────────────────────

export const INVOICE_STATUSES = ['DRAFT', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'VOID'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const invoiceLineSchema = z.object({
  ...docLineBase,
  verticalId: z.uuid({ error: 'Choose a business line' }),
});
export type InvoiceLineInput = z.input<typeof invoiceLineSchema>;

export const invoiceDraftSchema = z
  .object({
    clientId: z.uuid({ error: 'Choose a client' }),
    issueDate: isoDateSchema,
    dueDate: isoDateSchema,
    notes,
    terms: notes,
    lines: z.array(invoiceLineSchema).min(1, { error: 'Add at least one line' }).max(100),
  })
  .refine(dueAfterIssue, { error: 'Due date cannot be before the issue date', path: ['dueDate'] });
export type InvoiceDraftInput = z.input<typeof invoiceDraftSchema>;

export const documentListQuerySchema = paginationQuerySchema.extend({
  q: z.string().trim().max(100).optional(),
  status: z.string().trim().max(20).optional(),
  partyId: z.uuid().optional(),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
  /** Only documents with an outstanding balance. */
  open: z.enum(['true', 'false']).optional(),
});
export type DocumentListQuery = z.infer<typeof documentListQuerySchema>;

export interface DocumentLineDto extends CalcLine {
  id: string;
  lineNo: number;
  description: string;
  quantity: string;
  unitPrice: string;
  taxType: TaxType;
  taxRate: string;
}

export interface InvoiceLineDto extends DocumentLineDto {
  verticalId: string;
  verticalName: string;
}

interface DocumentBase extends CalcTotals {
  id: string;
  dueDate: string;
  amountPaid: string;
  outstanding: string;
  notes: string | null;
  journalEntryId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InvoiceSummaryDto extends DocumentBase {
  invoiceNumber: string | null;
  status: InvoiceStatus;
  issueDate: string;
  client: { id: string; name: string };
}

export interface InvoiceDto extends InvoiceSummaryDto {
  terms: string | null;
  lines: InvoiceLineDto[];
  allocations: AllocationDto[];
}

// ───────────────────────────── Vendor bills ─────────────────────────────

export const BILL_STATUSES = ['DRAFT', 'OPEN', 'PARTIALLY_PAID', 'PAID', 'VOID'] as const;
export type BillStatus = (typeof BILL_STATUSES)[number];

export const billLineSchema = z.object({
  ...docLineBase,
  accountId: z.uuid({ error: 'Choose an expense or asset account' }),
});
export type BillLineInput = z.input<typeof billLineSchema>;

export const billDraftSchema = z
  .object({
    vendorId: z.uuid({ error: 'Choose a vendor' }),
    vendorBillNumber: z.string().trim().min(1, { error: "Enter the vendor's bill number" }).max(50),
    billDate: isoDateSchema,
    dueDate: isoDateSchema,
    notes,
    lines: z.array(billLineSchema).min(1, { error: 'Add at least one line' }).max(100),
  })
  .refine(dueAfterIssue, { error: 'Due date cannot be before the bill date', path: ['dueDate'] });
export type BillDraftInput = z.input<typeof billDraftSchema>;

export interface BillLineDto extends DocumentLineDto {
  accountId: string;
  accountCode: string;
  accountName: string;
}

export interface BillSummaryDto extends DocumentBase {
  billNumber: string | null;
  vendorBillNumber: string;
  status: BillStatus;
  billDate: string;
  vendor: { id: string; name: string };
}

export interface BillDto extends BillSummaryDto {
  lines: BillLineDto[];
  allocations: AllocationDto[];
}

// ───────────────────────────── Payments ─────────────────────────────

export const PAYMENT_DIRECTIONS = ['RECEIPT', 'DISBURSEMENT'] as const;
export type PaymentDirection = (typeof PAYMENT_DIRECTIONS)[number];
export const PAYMENT_METHODS = ['BANK_TRANSFER', 'UPI', 'CASH', 'CHEQUE', 'CARD', 'OTHER'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_STATUSES = ['POSTED', 'VOID'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

const positiveAmount = amount.refine((v) => Number(v) > 0, { error: 'Must be more than 0' });

export const allocationInputSchema = z.object({ documentId: z.uuid(), amount: positiveAmount });
export type AllocationInput = z.input<typeof allocationInputSchema>;

export const paymentInputSchema = z.object({
  direction: z.enum(PAYMENT_DIRECTIONS),
  partyId: z.uuid({ error: 'Choose a client or vendor' }),
  paymentDate: isoDateSchema,
  amount: positiveAmount,
  bankAccountId: z.uuid({ error: 'Choose the bank or cash account' }),
  method: z.enum(PAYMENT_METHODS),
  reference: z
    .string()
    .trim()
    .max(100)
    .transform((v) => (v === '' ? null : v))
    .nullable(),
  notes,
  allocations: z.array(allocationInputSchema).max(100),
});
export type PaymentInput = z.input<typeof paymentInputSchema>;

export const applyAdvanceSchema = z.object({
  allocationDate: isoDateSchema,
  allocations: z.array(allocationInputSchema).min(1).max(100),
});
export const voidSchema = z.object({
  reason: z.string().trim().min(3, { error: 'Give a reason' }).max(255),
  date: isoDateSchema,
});

export interface AllocationDto {
  id: string;
  paymentId: string;
  paymentNumber: string;
  documentId: string;
  documentNumber: string | null;
  allocationDate: string;
  amount: string;
  voided: boolean;
}

export interface PaymentSummaryDto {
  id: string;
  paymentNumber: string;
  direction: PaymentDirection;
  status: PaymentStatus;
  paymentDate: string;
  amount: string;
  allocated: string;
  unallocated: string;
  method: PaymentMethod;
  reference: string | null;
  party: { id: string; name: string; type: 'CLIENT' | 'VENDOR' };
  bankAccount: { id: string; name: string };
  createdAt: string;
}

export interface PaymentDto extends PaymentSummaryDto {
  notes: string | null;
  journalEntryId: string;
  allocations: AllocationDto[];
}

export const paymentListQuerySchema = paginationQuerySchema.extend({
  direction: z.enum(PAYMENT_DIRECTIONS).optional(),
  partyId: z.uuid().optional(),
  q: z.string().trim().max(100).optional(),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
});
export type PaymentListQuery = z.infer<typeof paymentListQuerySchema>;

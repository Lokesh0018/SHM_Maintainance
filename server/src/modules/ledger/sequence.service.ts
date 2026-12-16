import { financialYearOf } from '@businessos/shared';
import type { Tx } from '../../lib/db.js';

/**
 * Allocates the next number for a document type in the financial year of `isoDate`.
 * The upsert takes a row lock held until commit, so numbers are unique and gap-free:
 * a rolled-back transaction releases its number.
 */
export async function nextDocumentNumber(
  tx: Tx,
  docType: string,
  isoDate: string,
): Promise<{ value: number; fyShort: string }> {
  const fy = financialYearOf(isoDate);
  await tx.$executeRaw`
    INSERT INTO number_sequences (doc_type, fiscal_year, next_value, updated_at)
    VALUES (${docType}, ${fy.label}, 2, NOW(3))
    ON DUPLICATE KEY UPDATE next_value = next_value + 1, updated_at = NOW(3)`;
  const rows = await tx.$queryRaw<{ value: bigint | number }[]>`
    SELECT next_value - 1 AS value FROM number_sequences
    WHERE doc_type = ${docType} AND fiscal_year = ${fy.label}`;
  const value = Number(rows[0]?.value);
  if (!Number.isInteger(value) || value < 1)
    throw new Error(`Sequence allocation failed for ${docType}`);
  return { value, fyShort: fy.shortLabel };
}

export function formatJournalNumber(value: number, fyShort: string): string {
  return `JV/${fyShort}/${String(value).padStart(6, '0')}`;
}

/** Document numbers such as INV/26-27/00001 (≤ 16 characters, the GST invoice-number limit). */
export function formatDocNumber(prefix: string, value: number, fyShort: string): string {
  return `${prefix}/${fyShort}/${String(value).padStart(5, '0')}`;
}

export async function nextFormattedNumber(
  tx: Tx,
  docType: string,
  prefix: string,
  isoDate: string,
): Promise<string> {
  const { value, fyShort } = await nextDocumentNumber(tx, docType, isoDate);
  return formatDocNumber(prefix, value, fyShort);
}

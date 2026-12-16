import { describe, expect, it } from 'vitest';
import { calculateLine, sumLines } from './documents.js';

const line = (o: Partial<Parameters<typeof calculateLine>[0]> = {}) =>
  calculateLine({
    quantity: '1',
    unitPrice: '0',
    discount: '0',
    taxType: 'NONE',
    taxRate: '0',
    ...o,
  });

describe('document line calculation', () => {
  it('computes untaxed lines', () => {
    expect(line({ quantity: '3', unitPrice: '333.33' })).toMatchObject({
      gross: '999.99',
      taxable: '999.99',
      tax: '0.00',
      total: '999.99',
    });
  });

  it('applies discounts before tax', () => {
    const l = line({
      quantity: '2',
      unitPrice: '5000',
      discount: '1000',
      taxType: 'IGST',
      taxRate: '18',
    });
    expect(l).toMatchObject({
      gross: '10000.00',
      taxable: '9000.00',
      igst: '1620.00',
      tax: '1620.00',
      total: '10620.00',
    });
  });

  it('splits CGST/SGST so the halves always sum to the line tax', () => {
    // 18% of 1000.05 = 180.009 → 180.01; halves 90.01 + 90.00
    const l = line({ unitPrice: '1000.05', taxType: 'CGST_SGST', taxRate: '18' });
    expect(l.tax).toBe('180.01');
    expect([l.cgst, l.sgst]).toEqual(['90.01', '90.00']);
    expect(l.total).toBe('1180.06');
  });

  it('rounds quantity × price half-up per line', () => {
    expect(line({ quantity: '1.5', unitPrice: '0.33' }).gross).toBe('0.50'); // 0.495
  });

  it('rejects discounts above the line amount and bad tax rates', () => {
    expect(() => line({ unitPrice: '100', discount: '100.01' })).toThrow(RangeError);
    expect(() => line({ unitPrice: '100', taxType: 'IGST', taxRate: '101' })).toThrow(RangeError);
  });

  it('ignores the tax rate when tax type is NONE', () => {
    expect(line({ unitPrice: '100', taxRate: '18' }).tax).toBe('0.00');
  });

  it('sums lines exactly', () => {
    const totals = sumLines([
      line({ unitPrice: '0.10' }),
      line({ unitPrice: '0.20' }),
      line({ unitPrice: '100', taxType: 'CGST_SGST', taxRate: '18' }),
    ]);
    expect(totals).toMatchObject({
      subtotal: '100.30',
      taxTotal: '18.00',
      cgstTotal: '9.00',
      sgstTotal: '9.00',
      total: '118.30',
    });
  });
});

import { describe, expect, it } from 'vitest';
import {
  amountInWordsINR,
  integerInWordsIndian,
  normaliseWhatsAppNumber,
  voucherInputSchema,
} from './vouchers.js';

describe('amountInWordsINR', () => {
  it.each([
    ['1.00', 'Rupees One Only'],
    ['15000', 'Rupees Fifteen Thousand Only'],
    ['1250.50', 'Rupees One Thousand Two Hundred Fifty and Fifty Paise Only'],
    ['100000', 'Rupees One Lakh Only'],
    [
      '2345678.05',
      'Rupees Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight and Five Paise Only',
    ],
    ['10000000', 'Rupees One Crore Only'],
    ['0.75', 'Seventy Five Paise Only'],
    [
      '9999999999999.99',
      'Rupees Nine Lakh Ninety Nine Thousand Nine Hundred Ninety Nine Crore Ninety Nine Lakh Ninety Nine Thousand Nine Hundred Ninety Nine and Ninety Nine Paise Only',
    ],
  ])('%s', (amount, words) => {
    expect(amountInWordsINR(amount)).toBe(words);
  });

  it('returns empty text for invalid input', () => {
    expect(amountInWordsINR('abc')).toBe('');
    expect(amountInWordsINR('-5')).toBe('');
  });

  it('handles the teens and round tens', () => {
    expect(integerInWordsIndian(11n)).toBe('Eleven');
    expect(integerInWordsIndian(90n)).toBe('Ninety');
    expect(integerInWordsIndian(101n)).toBe('One Hundred One');
  });
});

describe('normaliseWhatsAppNumber', () => {
  it.each([
    ['98765 43210', '919876543210'],
    ['+91 98765-43210', '919876543210'],
    ['098765 43210', '919876543210'],
    ['0091 9876543210', '919876543210'],
    ['+44 7700 900123', '447700900123'],
  ])('%s', (raw, expected) => {
    expect(normaliseWhatsAppNumber(raw)).toBe(expected);
  });

  it('rejects numbers that are too short', () => {
    expect(normaliseWhatsAppNumber('12345')).toBeNull();
  });
});

describe('voucherInputSchema', () => {
  const base = {
    voucherDate: '2026-12-19',
    amount: '15000',
    paidTo: 'Ravi Kumar',
    onAccountOf: 'Website maintenance',
    preparedBy: 'Admin',
  };

  it('normalises amount and phone', () => {
    const v = voucherInputSchema.parse({ ...base, whatsappNumber: '98765 43210' });
    expect(v.amount).toBe('15000.00');
    expect(v.whatsappNumber).toBe('919876543210');
    expect(v.receivedBy).toBeNull();
    expect(v.clientId).toBeNull();
  });

  it('rejects a zero amount and a bad phone', () => {
    expect(voucherInputSchema.safeParse({ ...base, amount: '0' }).success).toBe(false);
    expect(voucherInputSchema.safeParse({ ...base, whatsappNumber: '123' }).success).toBe(false);
  });
});

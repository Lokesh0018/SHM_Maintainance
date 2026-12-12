import { generateSync } from 'otplib';
import { describe, expect, it } from 'vitest';
import {
  newRecoveryCodes,
  newTotpSecret,
  normalizeRecoveryCode,
  totpUri,
  verifyTotp,
} from './mfa.js';

describe('TOTP', () => {
  it('accepts a current code and rejects its replay', () => {
    const secret = newTotpSecret();
    const code = generateSync({ strategy: 'totp', secret });
    const step = verifyTotp(secret, code, null);
    expect(step).not.toBeNull();
    expect(verifyTotp(secret, code, step)).toBeNull();
  });

  it('rejects wrong codes', () => {
    const secret = newTotpSecret();
    const code = generateSync({ strategy: 'totp', secret });
    const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, '0');
    expect(verifyTotp(secret, wrong, null)).toBeNull();
  });

  it('builds an otpauth URI', () => {
    expect(totpUri('BusinessOS', 'admin@example.com', 'JBSWY3DPEHPK3PXP')).toMatch(
      /^otpauth:\/\/totp\//,
    );
  });
});

describe('recovery codes', () => {
  it('generates ten unique, well-formed codes', () => {
    const codes = newRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/);
  });
  it('normalizes user input', () => {
    expect(normalizeRecoveryCode(' abcde-12345 ')).toBe('ABCDE12345');
  });
});

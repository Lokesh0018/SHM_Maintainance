import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decryptString, encryptString, safeEqual, sha256Hex } from './crypto.js';

const k1 = { version: 1, key: randomBytes(32).toString('base64') };
const k2 = { version: 2, key: randomBytes(32).toString('base64') };

describe('AES-256-GCM', () => {
  it('round-trips and uses a fresh IV each time', () => {
    const a = encryptString('JBSWY3DPEHPK3PXP', k1);
    const b = encryptString('JBSWY3DPEHPK3PXP', k1);
    expect(a).not.toBe(b);
    expect(decryptString(a, [k1])).toBe('JBSWY3DPEHPK3PXP');
  });

  it('detects tampering', () => {
    const parts = encryptString('secret', k1).split('.');
    const data = Buffer.from(parts[3] ?? '', 'base64url');
    data[0] = (data[0] ?? 0) ^ 0xff;
    parts[3] = data.toString('base64url');
    expect(() => decryptString(parts.join('.'), [k1])).toThrow();
  });

  it('supports key rotation by version', () => {
    const old = encryptString('value', k1);
    expect(decryptString(old, [k2, k1])).toBe('value');
    expect(() => decryptString(old, [k2])).toThrow(/version 1/);
  });
});

describe('helpers', () => {
  it('hashes deterministically', () => {
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
  it('compares safely', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
});

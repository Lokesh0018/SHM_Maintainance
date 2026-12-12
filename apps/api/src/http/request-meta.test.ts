import { describe, expect, it } from 'vitest';
import { normalizeIp } from './request-meta.js';

describe('normalizeIp', () => {
  it('unwraps IPv4-mapped IPv6 addresses', () => {
    expect(normalizeIp('::ffff:127.0.0.1')).toBe('127.0.0.1');
  });
  it('keeps real IPv6 and IPv4 addresses', () => {
    expect(normalizeIp('2001:db8::1')).toBe('2001:db8::1');
    expect(normalizeIp('10.0.0.5')).toBe('10.0.0.5');
    expect(normalizeIp(undefined)).toBeNull();
  });
});

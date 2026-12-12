import { describe, expect, it } from 'vitest';
import { safeNext } from './guards';

describe('safeNext', () => {
  it('keeps in-app paths', () => {
    expect(safeNext('/settings/security')).toBe('/settings/security');
    expect(safeNext('/audit-logs?page=2')).toBe('/audit-logs?page=2');
  });
  it('rejects external and protocol-relative targets', () => {
    expect(safeNext('https://evil.example')).toBe('/');
    expect(safeNext('//evil.example')).toBe('/');
    expect(safeNext('/\\evil.example')).toBe('/');
    expect(safeNext(null)).toBe('/');
  });
});

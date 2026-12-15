import { describe, expect, it } from 'vitest';
import { certificateCovers } from '../../src/modules/infrastructure/ssl-refresh.job.js';

describe('certificateCovers', () => {
  it('matches exact names case-insensitively', () => {
    expect(certificateCovers('Sabsn.com', ['sabsn.com', 'www.sabsn.com'])).toBe(true);
    expect(certificateCovers('founder.sabsn.com', ['sabsn.com'])).toBe(false);
  });
  it('matches a wildcard for exactly one label', () => {
    expect(certificateCovers('billing.sabsn.com', ['*.sabsn.com'])).toBe(true);
    expect(certificateCovers('a.b.sabsn.com', ['*.sabsn.com'])).toBe(false);
    expect(certificateCovers('sabsn.com', ['*.sabsn.com'])).toBe(false);
  });
});

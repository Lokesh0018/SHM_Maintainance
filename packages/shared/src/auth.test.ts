import { describe, expect, it } from 'vitest';
import { checkPasswordPolicy, loginRequestSchema } from './auth.js';

describe('password policy', () => {
  it('requires a minimum length', () => {
    expect(checkPasswordPolicy('k7#qz')).toContain('Use at least 6 characters.');
    expect(checkPasswordPolicy('k7#qzw')).toHaveLength(0);
    expect(checkPasswordPolicy('a-long-enough-passphrase')).toHaveLength(0);
  });

  it('has no rule other than length (owner decision, 2026-12-15)', () => {
    expect(checkPasswordPolicy('Admin@123')).toHaveLength(0);
    expect(checkPasswordPolicy('password')).toHaveLength(0);
    expect(checkPasswordPolicy('aaaaaa')).toHaveLength(0);
  });

  it('caps the length at 128 characters', () => {
    expect(checkPasswordPolicy('x'.repeat(129))).toContain('Use at most 128 characters.');
  });
});

describe('login schema', () => {
  it('normalizes email', () => {
    expect(loginRequestSchema.parse({ email: ' Admin@Example.COM ', password: 'x' }).email).toBe(
      'admin@example.com',
    );
  });
});

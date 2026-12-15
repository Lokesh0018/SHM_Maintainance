import { describe, expect, it } from 'vitest';
import { checkPasswordPolicy, loginRequestSchema } from './auth.js';

describe('password policy', () => {
  it('requires a minimum length', () => {
    expect(checkPasswordPolicy('k7#qz')).toContain('Use at least 6 characters.');
    expect(checkPasswordPolicy('k7#qzw')).toHaveLength(0);
    expect(checkPasswordPolicy('a-long-enough-passphrase')).toHaveLength(0);
  });

  it('rejects common and repeated passwords', () => {
    expect(checkPasswordPolicy('Password1234')).toContain('This password is too common.');
    expect(checkPasswordPolicy('aaaaaaaaaaaaaa')).toContain('Do not repeat a single character.');
  });

  it('allows passwords that contain the email name (owner decision, 2026-12-15)', () => {
    expect(checkPasswordPolicy('Admin@123')).toHaveLength(0);
  });
});

describe('login schema', () => {
  it('normalizes email', () => {
    expect(loginRequestSchema.parse({ email: ' Admin@Example.COM ', password: 'x' }).email).toBe(
      'admin@example.com',
    );
  });
});

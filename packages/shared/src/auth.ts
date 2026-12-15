import { z } from 'zod';
import type { Permission } from './permissions.js';

// Owner decision (2026-12-15): 6, down from 12. Two-factor sign-in is strongly recommended.
export const PASSWORD_MIN_LENGTH = 6;
export const PASSWORD_MAX_LENGTH = 128;

/** Small deny-list of very common passwords; length rules carry most of the weight (NIST 800-63B). */
const COMMON_PASSWORDS = new Set([
  'password1234',
  'password12345',
  'passwordpassword',
  '123456789012',
  'qwertyuiop12',
  'qwerty123456',
  'administrator',
  'admin@123456',
  'iloveyou1234',
  'welcome12345',
  'letmein12345',
  'changeme1234',
  'businessos123',
]);

export interface PasswordCheckContext {
  email?: string;
}

/** Returns a list of human-readable problems; empty means acceptable. */
export function checkPasswordPolicy(password: string, ctx: PasswordCheckContext = {}): string[] {
  const problems: string[] = [];
  if (password.length < PASSWORD_MIN_LENGTH) {
    problems.push(`Use at least ${PASSWORD_MIN_LENGTH} characters.`);
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    problems.push(`Use at most ${PASSWORD_MAX_LENGTH} characters.`);
  }
  const lower = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) problems.push('This password is too common.');
  if (/^(.)\1+$/.test(password)) problems.push('Do not repeat a single character.');
  const local = ctx.email?.split('@')[0]?.toLowerCase();
  if (local && local.length >= 4 && lower.includes(local)) {
    problems.push('Do not include your email name in the password.');
  }
  return problems;
}

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email({ error: 'Enter a valid email address' }));

export const loginRequestSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, { error: 'Enter your password' }).max(PASSWORD_MAX_LENGTH),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const totpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, { error: 'Enter the 6-digit code' });

export const recoveryCodeSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9]{5}-?[A-Za-z0-9]{5}$/, { error: 'Enter a recovery code like ABCDE-12345' });

export const mfaVerifyRequestSchema = z.union([
  z.object({ code: totpCodeSchema }),
  z.object({ recoveryCode: recoveryCodeSchema }),
]);
export type MfaVerifyRequest = z.infer<typeof mfaVerifyRequestSchema>;

export const changePasswordRequestSchema = z
  .object({
    currentPassword: z
      .string()
      .min(1, { error: 'Enter your current password' })
      .max(PASSWORD_MAX_LENGTH),
    newPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH),
  })
  .refine((v) => v.currentPassword !== v.newPassword, {
    error: 'The new password must be different',
    path: ['newPassword'],
  });
export type ChangePasswordRequest = z.infer<typeof changePasswordRequestSchema>;

export const mfaEnableRequestSchema = z.object({ code: totpCodeSchema });
export const mfaDisableRequestSchema = z.object({
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
  code: totpCodeSchema,
});

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  roles: string[];
  permissions: Permission[];
  mustChangePassword: boolean;
  mfaEnabled: boolean;
}

export type AuthState =
  | { status: 'authenticated'; user: SessionUser; csrfToken: string }
  | { status: 'mfa_required'; csrfToken: string };

export interface LoginResponse {
  state: AuthState;
}

export interface MfaSetupResponse {
  otpauthUri: string;
  qrCodeDataUrl: string;
  secret: string;
}

export interface MfaEnableResponse {
  recoveryCodes: string[];
}

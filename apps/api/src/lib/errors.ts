import type { ErrorCode } from '@businessos/shared';

/** An expected, client-facing error. Anything else is reported as a 500 without details. */
export class AppError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly details: unknown;

  constructor(status: number, code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const Errors = {
  validation: (details: unknown, message = 'The request is invalid.') =>
    new AppError(400, 'VALIDATION_FAILED', message, details),
  unauthenticated: (message = 'Sign in to continue.') =>
    new AppError(401, 'UNAUTHENTICATED', message),
  invalidCredentials: () => new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.'),
  mfaRequired: () =>
    new AppError(401, 'MFA_REQUIRED', 'Enter the code from your authenticator app.'),
  passwordChangeRequired: () =>
    new AppError(403, 'PASSWORD_CHANGE_REQUIRED', 'You must change your password to continue.'),
  forbidden: (message = 'You do not have permission to do this.') =>
    new AppError(403, 'FORBIDDEN', message),
  csrf: () => new AppError(403, 'CSRF_FAILED', 'Security check failed. Reload the page and retry.'),
  notFound: (what = 'Resource') => new AppError(404, 'NOT_FOUND', `${what} not found.`),
  conflict: (message: string, details?: unknown) => new AppError(409, 'CONFLICT', message, details),
  businessRule: (message: string, details?: unknown) =>
    new AppError(422, 'BUSINESS_RULE', message, details),
  locked: () =>
    new AppError(
      429,
      'ACCOUNT_LOCKED',
      'Too many failed attempts. Wait a few minutes before trying again.',
    ),
  rateLimited: () => new AppError(429, 'RATE_LIMITED', 'Too many requests. Slow down and retry.'),
};

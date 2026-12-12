import {
  checkPasswordPolicy,
  type AuthState,
  type ChangePasswordRequest,
  type LoginRequest,
  type MfaEnableResponse,
  type MfaSetupResponse,
  type MfaVerifyRequest,
} from '@businessos/shared';
import QRCode from 'qrcode';
import type { AppDeps } from '../../deps.js';
import { decryptString, encryptString, type EncryptionKey } from '../../lib/crypto.js';
import { Errors } from '../../lib/errors.js';
import {
  getDummyHash,
  hashPassword,
  passwordNeedsRehash,
  verifyPassword,
} from '../../lib/password.js';
import type { RequestMeta } from '../../http/route.js';
import type { AuthContext } from '../../types/express.js';
import { recordAudit } from '../audit/audit.service.js';
import {
  newRecoveryCodes,
  newTotpSecret,
  normalizeRecoveryCode,
  totpUri,
  verifyTotp,
} from './mfa.js';
import {
  createSession,
  csrfTokenFor,
  deleteAllSessionsForUser,
  deleteSession,
  loadSessionUser,
  type CreatedSession,
} from './session.service.js';

export interface AuthOutcome {
  /** A new session whose cookie the route must set (session rotation). */
  session: CreatedSession;
  state: AuthState;
}

function primaryKey(deps: AppDeps): EncryptionKey {
  return { version: deps.env.DATA_ENCRYPTION_KEY_VERSION, key: deps.env.DATA_ENCRYPTION_KEY };
}

/** Keys accepted for decryption (the primary key; older versions are added here during rotation). */
function encryptionKeys(deps: AppDeps): EncryptionKey[] {
  return [primaryKey(deps)];
}

async function recordAttempt(
  deps: AppDeps,
  email: string,
  meta: RequestMeta,
  success: boolean,
  reason: string,
): Promise<void> {
  await deps.db.loginAttempt.create({ data: { email, ip: meta.ip, success, reason } });
}

/**
 * Account lockout: too many failures for this email since the lockout window began
 * (or since the last successful sign-in, whichever is later).
 */
async function isLockedOut(deps: AppDeps, email: string): Promise<boolean> {
  const windowStart = new Date(Date.now() - deps.env.LOGIN_LOCKOUT_MINUTES * 60_000);
  const lastSuccess = await deps.db.loginAttempt.findFirst({
    where: { email, success: true, createdAt: { gte: windowStart } },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });
  const failures = await deps.db.loginAttempt.count({
    where: {
      email,
      success: false,
      createdAt: { gte: lastSuccess?.createdAt ?? windowStart },
    },
  });
  return failures >= deps.env.LOGIN_MAX_FAILURES;
}

async function authenticatedState(
  deps: AppDeps,
  sessionId: string,
  userId: string,
): Promise<AuthState> {
  const user = await loadSessionUser(deps.db, userId);
  if (!user) throw Errors.unauthenticated();
  return { status: 'authenticated', user, csrfToken: csrfTokenFor(deps.env, sessionId) };
}

export async function login(
  deps: AppDeps,
  input: LoginRequest,
  meta: RequestMeta,
  previousSessionId: string | undefined,
): Promise<AuthOutcome> {
  const { db, env } = deps;
  const email = input.email;

  if (await isLockedOut(deps, email)) {
    await recordAttempt(deps, email, meta, false, 'LOCKED');
    throw Errors.locked();
  }

  const user = await db.user.findUnique({
    where: { email },
    include: { totp: { select: { enabledAt: true } } },
  });

  if (!user?.isActive) {
    // Same work as a real check so response time does not reveal whether the account exists.
    await verifyPassword(await getDummyHash(), input.password);
    await recordAttempt(deps, email, meta, false, user ? 'INACTIVE' : 'UNKNOWN_USER');
    throw Errors.invalidCredentials();
  }

  if (!(await verifyPassword(user.passwordHash, input.password))) {
    await recordAttempt(deps, email, meta, false, 'BAD_PASSWORD');
    await recordAudit(
      db,
      { actorUserId: user.id, action: 'auth.login_failed', entityType: 'user', entityId: user.id },
      meta,
    );
    throw Errors.invalidCredentials();
  }

  const mfaPending = Boolean(user.totp?.enabledAt);

  const session = await db.$transaction(async (tx) => {
    if (passwordNeedsRehash(user.passwordHash)) {
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash: await hashPassword(input.password) },
      });
    }
    // Session rotation: never keep a pre-login session.
    if (previousSessionId) await deleteSession(tx, previousSessionId);
    const created = await createSession(tx, env, { userId: user.id, mfaPending, meta });
    if (!mfaPending) {
      await tx.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    }
    await recordAudit(
      tx,
      {
        actorUserId: user.id,
        action: mfaPending ? 'auth.password_verified_mfa_pending' : 'auth.login',
        entityType: 'user',
        entityId: user.id,
      },
      meta,
    );
    return created;
  });

  if (mfaPending) {
    // The password was correct; the attempt is recorded once the second factor succeeds or fails.
    return { session, state: { status: 'mfa_required', csrfToken: csrfTokenFor(env, session.id) } };
  }

  await recordAttempt(deps, email, meta, true, 'OK');
  return { session, state: await authenticatedState(deps, session.id, user.id) };
}

export async function verifyMfa(
  deps: AppDeps,
  auth: AuthContext,
  input: MfaVerifyRequest,
  meta: RequestMeta,
): Promise<AuthOutcome> {
  const { db, env } = deps;
  if (!auth.mfaPending) throw Errors.businessRule('Two-factor verification is not pending.');
  const email = auth.user.email;

  if (await isLockedOut(deps, email)) {
    await recordAttempt(deps, email, meta, false, 'LOCKED');
    await deleteSession(db, auth.sessionId);
    throw Errors.locked();
  }

  const totp = await db.userTotp.findUnique({ where: { userId: auth.user.id } });
  if (!totp?.enabledAt) throw Errors.businessRule('Two-factor authentication is not enabled.');

  let acceptedStep: number | null = null;
  let remainingRecoveryHashes: string[] | null = null;

  if ('code' in input) {
    const secret = decryptString(totp.secretEncrypted, encryptionKeys(deps));
    const last = totp.lastUsedTimeStep === null ? null : Number(totp.lastUsedTimeStep);
    acceptedStep = verifyTotp(secret, input.code, last);
    if (acceptedStep === null) {
      await recordAttempt(deps, email, meta, false, 'BAD_MFA_CODE');
      throw Errors.validation(
        [{ path: 'code', message: 'That code is not valid.' }],
        'That code is not valid.',
      );
    }
  } else {
    const hashes = parseHashList(totp.recoveryCodeHashes);
    const normalized = normalizeRecoveryCode(input.recoveryCode);
    let matchIndex = -1;
    for (let i = 0; i < hashes.length; i++) {
      const hash = hashes[i];
      if (hash !== undefined && (await verifyPassword(hash, normalized))) {
        matchIndex = i;
        break;
      }
    }
    if (matchIndex < 0) {
      await recordAttempt(deps, email, meta, false, 'BAD_RECOVERY_CODE');
      throw Errors.validation(
        [{ path: 'recoveryCode', message: 'That recovery code is not valid.' }],
        'That recovery code is not valid.',
      );
    }
    remainingRecoveryHashes = hashes.filter((_, i) => i !== matchIndex);
  }

  const session = await db.$transaction(async (tx) => {
    await tx.userTotp.update({
      where: { userId: auth.user.id },
      data: {
        ...(acceptedStep !== null ? { lastUsedTimeStep: BigInt(acceptedStep) } : {}),
        ...(remainingRecoveryHashes !== null
          ? { recoveryCodeHashes: remainingRecoveryHashes }
          : {}),
      },
    });
    await deleteSession(tx, auth.sessionId);
    const created = await createSession(tx, env, { userId: auth.user.id, mfaPending: false, meta });
    await tx.user.update({ where: { id: auth.user.id }, data: { lastLoginAt: new Date() } });
    await recordAudit(
      tx,
      {
        actorUserId: auth.user.id,
        action: remainingRecoveryHashes !== null ? 'auth.login_recovery_code' : 'auth.login',
        entityType: 'user',
        entityId: auth.user.id,
        ...(remainingRecoveryHashes !== null
          ? { metadata: { recoveryCodesRemaining: remainingRecoveryHashes.length } }
          : {}),
      },
      meta,
    );
    return created;
  });

  await recordAttempt(deps, email, meta, true, 'OK');
  return { session, state: await authenticatedState(deps, session.id, auth.user.id) };
}

function parseHashList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

export function currentState(deps: AppDeps, auth: AuthContext): AuthState {
  if (auth.mfaPending) {
    return { status: 'mfa_required', csrfToken: csrfTokenFor(deps.env, auth.sessionId) };
  }
  return {
    status: 'authenticated',
    user: auth.user,
    csrfToken: csrfTokenFor(deps.env, auth.sessionId),
  };
}

export async function logout(deps: AppDeps, auth: AuthContext, meta: RequestMeta): Promise<void> {
  await deps.db.$transaction(async (tx) => {
    await deleteSession(tx, auth.sessionId);
    await recordAudit(
      tx,
      {
        actorUserId: auth.user.id,
        action: 'auth.logout',
        entityType: 'user',
        entityId: auth.user.id,
      },
      meta,
    );
  });
}

export async function changePassword(
  deps: AppDeps,
  auth: AuthContext,
  input: ChangePasswordRequest,
  meta: RequestMeta,
): Promise<AuthOutcome> {
  const { db, env } = deps;
  const user = await db.user.findUniqueOrThrow({ where: { id: auth.user.id } });

  if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
    await recordAudit(
      db,
      {
        actorUserId: user.id,
        action: 'auth.password_change_failed',
        entityType: 'user',
        entityId: user.id,
      },
      meta,
    );
    throw Errors.validation(
      [{ path: 'currentPassword', message: 'Your current password is incorrect.' }],
      'Your current password is incorrect.',
    );
  }

  const problems = checkPasswordPolicy(input.newPassword, { email: user.email });
  if (problems.length > 0) {
    throw Errors.validation(
      problems.map((message) => ({ path: 'newPassword', message })),
      'The new password does not meet the password policy.',
    );
  }

  const newHash = await hashPassword(input.newPassword);
  const session = await db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: { passwordHash: newHash, mustChangePassword: false, passwordChangedAt: new Date() },
    });
    // Revoke every session (including other devices), then issue a fresh one for this browser.
    await deleteAllSessionsForUser(tx, user.id);
    const created = await createSession(tx, env, { userId: user.id, mfaPending: false, meta });
    await recordAudit(
      tx,
      {
        actorUserId: user.id,
        action: 'auth.password_changed',
        entityType: 'user',
        entityId: user.id,
      },
      meta,
    );
    return created;
  });

  return { session, state: await authenticatedState(deps, session.id, user.id) };
}

export async function setupMfa(
  deps: AppDeps,
  auth: AuthContext,
  meta: RequestMeta,
): Promise<MfaSetupResponse> {
  const { db, env } = deps;
  const existing = await db.userTotp.findUnique({ where: { userId: auth.user.id } });
  if (existing?.enabledAt) throw Errors.conflict('Two-factor authentication is already enabled.');

  const secret = newTotpSecret();
  const secretEncrypted = encryptString(secret, primaryKey(deps));
  await db.$transaction(async (tx) => {
    await tx.userTotp.upsert({
      where: { userId: auth.user.id },
      create: { userId: auth.user.id, secretEncrypted },
      update: { secretEncrypted, enabledAt: null, lastUsedTimeStep: null, recoveryCodeHashes: [] },
    });
    await recordAudit(
      tx,
      {
        actorUserId: auth.user.id,
        action: 'auth.mfa_setup_started',
        entityType: 'user',
        entityId: auth.user.id,
      },
      meta,
    );
  });

  const otpauthUri = totpUri(env.MFA_ISSUER, auth.user.email, secret);
  const qrCodeDataUrl = await QRCode.toDataURL(otpauthUri, {
    errorCorrectionLevel: 'M',
    margin: 1,
    width: 220,
  });
  return { otpauthUri, qrCodeDataUrl, secret };
}

export async function enableMfa(
  deps: AppDeps,
  auth: AuthContext,
  code: string,
  meta: RequestMeta,
): Promise<AuthOutcome & { result: MfaEnableResponse }> {
  const { db, env } = deps;
  const totp = await db.userTotp.findUnique({ where: { userId: auth.user.id } });
  if (!totp) throw Errors.businessRule('Start two-factor setup first.');
  if (totp.enabledAt) throw Errors.conflict('Two-factor authentication is already enabled.');

  const secret = decryptString(totp.secretEncrypted, encryptionKeys(deps));
  const step = verifyTotp(secret, code, null);
  if (step === null) {
    throw Errors.validation(
      [{ path: 'code', message: 'That code is not valid.' }],
      'That code is not valid.',
    );
  }

  const recoveryCodes = newRecoveryCodes();
  const hashes = await Promise.all(
    recoveryCodes.map((c) => hashPassword(normalizeRecoveryCode(c))),
  );

  const session = await db.$transaction(async (tx) => {
    await tx.userTotp.update({
      where: { userId: auth.user.id },
      data: { enabledAt: new Date(), lastUsedTimeStep: BigInt(step), recoveryCodeHashes: hashes },
    });
    // Rotate the session on a security-level change.
    await deleteSession(tx, auth.sessionId);
    const created = await createSession(tx, env, { userId: auth.user.id, mfaPending: false, meta });
    await recordAudit(
      tx,
      {
        actorUserId: auth.user.id,
        action: 'auth.mfa_enabled',
        entityType: 'user',
        entityId: auth.user.id,
      },
      meta,
    );
    return created;
  });

  return {
    session,
    state: await authenticatedState(deps, session.id, auth.user.id),
    result: { recoveryCodes },
  };
}

export async function disableMfa(
  deps: AppDeps,
  auth: AuthContext,
  input: { password: string; code: string },
  meta: RequestMeta,
): Promise<AuthState> {
  const { db } = deps;
  const user = await db.user.findUniqueOrThrow({
    where: { id: auth.user.id },
    include: { totp: true },
  });
  if (!user.totp?.enabledAt) throw Errors.businessRule('Two-factor authentication is not enabled.');

  const passwordOk = await verifyPassword(user.passwordHash, input.password);
  const secret = decryptString(user.totp.secretEncrypted, encryptionKeys(deps));
  const last = user.totp.lastUsedTimeStep === null ? null : Number(user.totp.lastUsedTimeStep);
  const step = verifyTotp(secret, input.code, last);
  if (!passwordOk || step === null) {
    throw Errors.validation([], 'The password or code is incorrect.');
  }

  await db.$transaction(async (tx) => {
    await tx.userTotp.delete({ where: { userId: user.id } });
    await recordAudit(
      tx,
      { actorUserId: user.id, action: 'auth.mfa_disabled', entityType: 'user', entityId: user.id },
      meta,
    );
  });
  return authenticatedState(deps, auth.sessionId, user.id);
}

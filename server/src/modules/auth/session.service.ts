import { ALL_PERMISSIONS, type Permission, type SessionUser } from '@businessos/shared';
import type { CookieOptions, Response } from 'express';
import type { Env } from '../../config/env.js';
import type { AppDeps } from '../../deps.js';
import type { Db, Tx } from '../../lib/db.js';
import { hmacBase64Url, randomToken, sha256Hex } from '../../lib/crypto.js';
import type { RequestMeta } from '../../http/route.js';
import type { AuthContext } from '../../types/express.js';

/** A session waiting for its second factor lives at most this long. */
export const MFA_PENDING_TTL_MS = 5 * 60 * 1000;
/** last_seen_at is refreshed at most this often, to avoid a write on every request. */
const TOUCH_INTERVAL_MS = 60 * 1000;

export function sessionCookieName(env: Pick<Env, 'isProduction'>): string {
  // __Host- prefix: Secure, Path=/, no Domain; cannot be set by a subdomain.
  return env.isProduction ? '__Host-bos_session' : 'bos_session';
}

function cookieOptions(env: Pick<Env, 'isProduction'>): CookieOptions {
  return { httpOnly: true, secure: env.isProduction, sameSite: 'strict', path: '/' };
}

export function setSessionCookie(res: Response, env: Env, token: string, expiresAt: Date): void {
  res.cookie(sessionCookieName(env), token, { ...cookieOptions(env), expires: expiresAt });
}

export function clearSessionCookie(res: Response, env: Env): void {
  res.clearCookie(sessionCookieName(env), cookieOptions(env));
}

/** CSRF token derived from the session ID with a server secret (no storage needed). */
export function csrfTokenFor(env: Pick<Env, 'CSRF_SECRET'>, sessionId: string): string {
  return hmacBase64Url(env.CSRF_SECRET, `csrf:${sessionId}`);
}

export interface CreatedSession {
  id: string;
  token: string;
  expiresAt: Date;
}

export async function createSession(
  db: Db | Tx,
  env: Env,
  input: { userId: string; mfaPending: boolean; meta: RequestMeta },
): Promise<CreatedSession> {
  const token = randomToken(32);
  const now = Date.now();
  const expiresAt = new Date(
    now + (input.mfaPending ? MFA_PENDING_TTL_MS : env.SESSION_ABSOLUTE_HOURS * 3_600_000),
  );
  const session = await db.userSession.create({
    data: {
      userId: input.userId,
      tokenHash: sha256Hex(token),
      mfaPending: input.mfaPending,
      ip: input.meta.ip,
      userAgent: input.meta.userAgent,
      expiresAt,
    },
    select: { id: true },
  });
  return { id: session.id, token, expiresAt };
}

export async function deleteSession(db: Db | Tx, sessionId: string): Promise<void> {
  await db.userSession.deleteMany({ where: { id: sessionId } });
}

export async function deleteAllSessionsForUser(db: Db | Tx, userId: string): Promise<void> {
  await db.userSession.deleteMany({ where: { userId } });
}

const isPermission = (value: string): value is Permission =>
  (ALL_PERMISSIONS as readonly string[]).includes(value);

export async function loadSessionUser(db: Db | Tx, userId: string): Promise<SessionUser | null> {
  const user = await db.user.findUnique({
    where: { id: userId },
    include: {
      totp: { select: { enabledAt: true } },
      roles: { include: { role: { include: { permissions: true } } } },
    },
  });
  if (!user?.isActive) return null;
  const permissions = new Set<Permission>();
  for (const ur of user.roles) {
    for (const rp of ur.role.permissions) {
      if (isPermission(rp.permissionKey)) permissions.add(rp.permissionKey);
    }
  }
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    roles: user.roles.map((r) => r.role.key),
    permissions: [...permissions].sort(),
    mustChangePassword: user.mustChangePassword,
    mfaEnabled: Boolean(user.totp?.enabledAt),
  };
}

/**
 * Resolves a cookie token to a valid session. Expired sessions (absolute or idle) are deleted.
 */
export async function resolveSession(deps: AppDeps, token: string): Promise<AuthContext | null> {
  const { db, env } = deps;
  const session = await db.userSession.findUnique({ where: { tokenHash: sha256Hex(token) } });
  if (!session) return null;

  const now = Date.now();
  const idleLimit = session.lastSeenAt.getTime() + env.SESSION_IDLE_MINUTES * 60_000;
  if (session.expiresAt.getTime() <= now || idleLimit <= now) {
    await deleteSession(db, session.id);
    return null;
  }

  const user = await loadSessionUser(db, session.userId);
  if (!user) {
    await deleteSession(db, session.id);
    return null;
  }

  if (now - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
    await db.userSession.update({ where: { id: session.id }, data: { lastSeenAt: new Date(now) } });
  }

  return { sessionId: session.id, user, mfaPending: session.mfaPending };
}

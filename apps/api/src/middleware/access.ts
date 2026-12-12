import type { RequestHandler } from 'express';
import type { Env } from '../config/env.js';
import type { Access } from '../http/route.js';
import { safeEqual } from '../lib/crypto.js';
import { Errors } from '../lib/errors.js';
import { csrfTokenFor } from '../modules/auth/session.service.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Server-side authorization for a route's declared access rule. */
export function enforceAccess(access: Access): RequestHandler {
  return (req, _res, next) => {
    if (access.kind === 'public') {
      next();
      return;
    }
    const auth = req.auth;
    if (!auth) throw Errors.unauthenticated();

    const allowMfaPending = access.kind === 'session' && access.allowMfaPending === true;
    if (auth.mfaPending && !allowMfaPending) throw Errors.mfaRequired();

    const allowPasswordChange =
      access.kind === 'session' && access.allowPasswordChangeRequired === true;
    if (auth.user.mustChangePassword && !allowPasswordChange) throw Errors.passwordChangeRequired();

    if (access.kind === 'permission' && !auth.user.permissions.includes(access.permission)) {
      throw Errors.forbidden();
    }
    next();
  };
}

/** Synchronizer-token CSRF check for unsafe methods on authenticated requests. */
export function requireCsrf(env: Env): RequestHandler {
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method) || !req.auth) {
      next();
      return;
    }
    const header = req.get('x-csrf-token');
    if (!header || !safeEqual(header, csrfTokenFor(env, req.auth.sessionId))) {
      throw Errors.csrf();
    }
    next();
  };
}

/**
 * Rejects cross-origin unsafe requests (defence in depth alongside SameSite=Strict cookies and
 * CSRF tokens). Requests without an Origin header (e.g. server-to-server, tests) pass unless the
 * browser marks them as cross-site.
 */
export function requireSameOrigin(env: Env): RequestHandler {
  const allowed = new URL(env.APP_ORIGIN).origin;
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) {
      next();
      return;
    }
    const origin = req.get('origin');
    if (origin !== undefined && origin !== allowed) throw Errors.csrf();
    if (origin === undefined && req.get('sec-fetch-site') === 'cross-site') throw Errors.csrf();
    next();
  };
}

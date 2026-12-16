import type { RequestHandler } from 'express';
import type { AppDeps } from '../deps.js';
import { resolveSession, sessionCookieName } from '../modules/auth/session.service.js';

/** Attaches req.auth when a valid session cookie is present. Never rejects by itself. */
export function loadSession(deps: AppDeps): RequestHandler {
  const name = sessionCookieName(deps.env);
  return async (req, _res, next) => {
    const cookies: unknown = req.cookies;
    const token =
      cookies && typeof cookies === 'object' && name in cookies
        ? (cookies as Record<string, unknown>)[name]
        : undefined;
    if (typeof token === 'string' && token.length > 0 && token.length <= 128) {
      const auth = await resolveSession(deps, token);
      if (auth) req.auth = auth;
    }
    next();
  };
}

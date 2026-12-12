import {
  changePasswordRequestSchema,
  loginRequestSchema,
  mfaDisableRequestSchema,
  mfaEnableRequestSchema,
  mfaVerifyRequestSchema,
} from '@businessos/shared';
import { defineRoute, type AnyRoute } from '../../http/route.js';
import * as auth from './auth.service.js';
import { clearSessionCookie, setSessionCookie } from './session.service.js';

const tags = ['Auth'];

export const authRoutes: AnyRoute[] = [
  defineRoute({
    method: 'post',
    path: '/auth/login',
    summary: 'Sign in with email and password',
    tags,
    access: { kind: 'public' },
    rateLimit: 'auth',
    body: loginRequestSchema,
    async handler({ deps, body, meta, res, auth: current }) {
      const outcome = await auth.login(deps, body, meta, current?.sessionId);
      setSessionCookie(res, deps.env, outcome.session.token, outcome.session.expiresAt);
      return { data: outcome.state };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/auth/2fa/verify',
    summary: 'Complete sign-in with a TOTP or recovery code',
    tags,
    access: { kind: 'session', allowMfaPending: true },
    rateLimit: 'auth',
    body: mfaVerifyRequestSchema,
    async handler({ deps, body, meta, res, session }) {
      const outcome = await auth.verifyMfa(deps, session(), body, meta);
      setSessionCookie(res, deps.env, outcome.session.token, outcome.session.expiresAt);
      return { data: outcome.state };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/auth/logout',
    summary: 'Sign out and revoke the current session',
    tags,
    access: { kind: 'session', allowMfaPending: true, allowPasswordChangeRequired: true },
    async handler({ deps, meta, res, session }) {
      await auth.logout(deps, session(), meta);
      clearSessionCookie(res, deps.env);
      return { noContent: true };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/auth/me',
    summary: 'Current session state, user, permissions and CSRF token',
    tags,
    access: { kind: 'session', allowMfaPending: true, allowPasswordChangeRequired: true },
    handler({ deps, session }) {
      return { data: auth.currentState(deps, session()) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/auth/change-password',
    summary: 'Change password; revokes all other sessions',
    tags,
    access: { kind: 'session', allowPasswordChangeRequired: true },
    rateLimit: 'auth',
    body: changePasswordRequestSchema,
    async handler({ deps, body, meta, res, session }) {
      const outcome = await auth.changePassword(deps, session(), body, meta);
      setSessionCookie(res, deps.env, outcome.session.token, outcome.session.expiresAt);
      return { data: outcome.state };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/auth/2fa/setup',
    summary: 'Start TOTP setup; returns a QR code and secret',
    tags,
    access: { kind: 'session' },
    async handler({ deps, meta, session }) {
      return { data: await auth.setupMfa(deps, session(), meta) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/auth/2fa/enable',
    summary: 'Confirm TOTP setup with a code; returns one-time recovery codes',
    tags,
    access: { kind: 'session' },
    rateLimit: 'auth',
    body: mfaEnableRequestSchema,
    async handler({ deps, body, meta, res, session }) {
      const outcome = await auth.enableMfa(deps, session(), body.code, meta);
      setSessionCookie(res, deps.env, outcome.session.token, outcome.session.expiresAt);
      return { data: { state: outcome.state, recoveryCodes: outcome.result.recoveryCodes } };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/auth/2fa/disable',
    summary: 'Disable TOTP (requires password and a current code)',
    tags,
    access: { kind: 'session' },
    rateLimit: 'auth',
    body: mfaDisableRequestSchema,
    async handler({ deps, body, meta, session }) {
      return { data: await auth.disableMfa(deps, session(), body, meta) };
    },
  }),
];

import type { PaginationMeta, Permission } from '@businessos/shared';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import type { AppDeps } from '../deps.js';
import { Errors } from '../lib/errors.js';
import type { AuthContext } from '../types/express.js';

export type HttpMethod = 'get' | 'post' | 'put' | 'patch' | 'delete';

/**
 * Access rule for a route. Deny-by-default: there is no way to declare a route without one.
 * - public: no session required (only login, health, webhooks).
 * - session: any fully signed-in user.
 * - permission: a signed-in user holding the permission.
 */
export type Access =
  | { kind: 'public' }
  | { kind: 'session'; allowMfaPending?: boolean; allowPasswordChangeRequired?: boolean }
  | { kind: 'permission'; permission: Permission };

export interface RequestMeta {
  requestId: string;
  ip: string | null;
  userAgent: string | null;
}

type Schema = z.ZodType;
type Out<S> = S extends z.ZodType ? z.output<S> : undefined;

export interface RouteContext<B, Q, P> {
  req: Request;
  res: Response;
  deps: AppDeps;
  body: B;
  query: Q;
  params: P;
  meta: RequestMeta;
  /** Session if one is present (it may be MFA-pending on routes that allow that). */
  auth: AuthContext | undefined;
  /** Returns the session or throws 401. */
  session: () => AuthContext;
}

export type RouteResult =
  | { data: unknown; meta?: PaginationMeta; status?: number }
  | { noContent: true }
  /** Streams a stored file as a download. */
  | { file: { path: string; fileName: string; mimeType: string; size: number } }
  /** Sends a file generated in memory (e.g. a PDF) as a download. */
  | { download: { data: Buffer; fileName: string; mimeType: string } };

export interface RouteDef<
  BS extends Schema | undefined,
  QS extends Schema | undefined,
  PS extends Schema | undefined,
> {
  method: HttpMethod;
  /** Path relative to /api/v1, Express syntax (e.g. /clients/:id). */
  path: string;
  summary: string;
  tags: string[];
  access: Access;
  body?: BS;
  query?: QS;
  params?: PS;
  /** Response `data` schema, used for OpenAPI documentation. */
  response?: Schema;
  /** Extra per-route rate limit profile. */
  rateLimit?: 'auth';
  /** Accepts multipart/form-data with one file in this field; other fields are validated as `body`. */
  upload?: { field: string; maxBytes: number };
  handler(ctx: RouteContext<Out<BS>, Out<QS>, Out<PS>>): RouteResult | Promise<RouteResult>;
}

export type AnyRoute = RouteDef<Schema | undefined, Schema | undefined, Schema | undefined>;

export function defineRoute<
  BS extends Schema | undefined = undefined,
  QS extends Schema | undefined = undefined,
  PS extends Schema | undefined = undefined,
>(def: RouteDef<BS, QS, PS>): AnyRoute {
  return def;
}

export function sessionOrThrow(auth: AuthContext | undefined): AuthContext {
  if (!auth) throw Errors.unauthenticated();
  return auth;
}

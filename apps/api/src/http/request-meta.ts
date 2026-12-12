import type { Request } from 'express';
import type { RequestMeta } from './route.js';

/** The request ID assigned by pino-http (always a string in this app). */
export function requestIdOf(req: Request): string {
  return typeof req.id === 'string' ? req.id : JSON.stringify(req.id);
}

export function requestMeta(req: Request): RequestMeta {
  const ua = req.get('user-agent');
  return {
    requestId: requestIdOf(req),
    ip: req.ip ?? null,
    userAgent: ua ? ua.slice(0, 255) : null,
  };
}

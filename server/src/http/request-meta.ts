import type { Request } from 'express';
import type { RequestMeta } from './route.js';

/** The request ID assigned by pino-http (always a string in this app). */
export function requestIdOf(req: Request): string {
  return typeof req.id === 'string' ? req.id : JSON.stringify(req.id);
}

/** "::ffff:203.0.113.7" (IPv4-mapped IPv6) → "203.0.113.7". */
export function normalizeIp(ip: string | undefined): string | null {
  if (!ip) return null;
  return ip.startsWith('::ffff:') && ip.includes('.') ? ip.slice(7) : ip;
}

export function requestMeta(req: Request): RequestMeta {
  const ua = req.get('user-agent');
  return {
    requestId: requestIdOf(req),
    ip: normalizeIp(req.ip),
    userAgent: ua ? ua.slice(0, 255) : null,
  };
}

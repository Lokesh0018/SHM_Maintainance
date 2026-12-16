import tls from 'node:tls';
import type { Db } from '../../lib/db.js';
import { isoFromDate } from '../../lib/dates.js';
import { inTransaction } from '../../lib/transactions.js';
import { renewAsset } from './infrastructure.service.js';

export const SSL_REFRESH_JOB = 'infrastructure.ssl_refresh';

export interface PeerCertificate {
  validFrom: Date;
  validTo: Date;
  /** Lower-case subject CN and DNS subject alternative names. */
  names: string[];
  /** True when the chain verifies against the system trust store. */
  trusted: boolean;
  trustError: string | null;
}
export type CertificateFetcher = (host: string) => Promise<PeerCertificate>;

const TIMEOUT_MS = 10_000;

/** Reads the certificate a host presents on port 443 (with SNI). Never sends application data. */
export const fetchCertificate: CertificateFetcher = (host) =>
  new Promise((resolve, reject) => {
    const socket = tls.connect(
      { host, port: 443, servername: host, rejectUnauthorized: false, timeout: TIMEOUT_MS },
      () => {
        const cert = socket.getPeerCertificate();
        const trusted = socket.authorized;
        const trustError = trusted ? null : String(socket.authorizationError);
        socket.end();
        if (!cert.valid_to) {
          reject(new Error('The server presented no certificate'));
          return;
        }
        const sans = (cert.subjectaltname ?? '')
          .split(',')
          .map((s) => s.trim())
          .filter((s) => s.startsWith('DNS:'))
          .map((s) => s.slice(4));
        // The subject can be missing at runtime even though the type says otherwise.
        const subject = cert.subject as Partial<typeof cert.subject> | undefined;
        const cn: string[] = [subject?.CN ?? []].flat();
        const names = [...cn, ...sans].filter((n) => n !== '').map((n) => n.toLowerCase());
        resolve({
          validFrom: new Date(cert.valid_from),
          validTo: new Date(cert.valid_to),
          names,
          trusted,
          trustError,
        });
      },
    );
    socket.on('timeout', () => socket.destroy(new Error('Timed out')));
    socket.on('error', reject);
  });

/** True when one of the certificate names covers the host (exact, or a one-label wildcard). */
export function certificateCovers(host: string, names: string[]): boolean {
  const h = host.toLowerCase();
  return names.some((n) => {
    if (n === h) return true;
    if (!n.startsWith('*.')) return false;
    const rest = h.split('.').slice(1).join('.');
    return rest !== '' && n.slice(2) === rest;
  });
}

const SYSTEM = { userId: null, meta: null };

export interface SslRefreshResult {
  checked: number;
  updated: { commonName: string; previous: string; newExpiry: string }[];
  unchanged: number;
  failed: { commonName: string; error: string }[];
}

/**
 * For active SSL certificates marked auto-renewing, reads the certificate each site serves and,
 * when it expires later than recorded, records the renewal (history, audit, reminders cleared) the
 * same way a manual renewal does. Only trusted certificates that cover the name are accepted.
 * Idempotent: an unchanged certificate changes nothing.
 */
export async function runSslRefresh(
  db: Db,
  fetcher: CertificateFetcher = fetchCertificate,
): Promise<SslRefreshResult> {
  const certs = await db.sslCertificate.findMany({
    where: { status: 'ACTIVE', autoRenew: true },
    select: { id: true, commonName: true, expiresOn: true },
    orderBy: { commonName: 'asc' },
  });
  const result: SslRefreshResult = { checked: certs.length, updated: [], unchanged: 0, failed: [] };

  for (const c of certs) {
    try {
      const peer = await fetcher(c.commonName);
      if (!peer.trusted) {
        throw new Error(`The certificate is not trusted (${peer.trustError ?? 'unknown reason'})`);
      }
      if (!certificateCovers(c.commonName, peer.names)) {
        throw new Error(`The certificate does not cover ${c.commonName}`);
      }
      const previous = isoFromDate(c.expiresOn);
      const newExpiry = isoFromDate(peer.validTo);
      if (newExpiry <= previous) {
        result.unchanged++;
        continue;
      }
      await inTransaction(db, (tx) =>
        renewAsset(
          tx,
          'SSL',
          c.id,
          {
            renewedOn: isoFromDate(peer.validFrom),
            newExpiry,
            cost: null,
            notes: 'Detected automatically from the certificate the site serves.',
          },
          SYSTEM,
        ),
      );
      result.updated.push({ commonName: c.commonName, previous, newExpiry });
    } catch (err) {
      result.failed.push({
        commonName: c.commonName,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return result;
}

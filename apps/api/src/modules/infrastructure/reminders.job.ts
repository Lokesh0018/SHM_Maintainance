import { ASSET_TYPE_LABELS, daysBetween, reminderStage, type AssetType } from '@businessos/shared';
import type { Db } from '../../lib/db.js';
import { isoFromDate } from '../../lib/dates.js';
import {
  createNotifications,
  type NewNotification,
} from '../notifications/notifications.service.js';
import { reminderDays } from './infrastructure.service.js';

export const REMINDER_JOB = 'infrastructure.expiry_reminders';

const fmt = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'UTC',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

/**
 * Raises expiry reminders for active domains, hosting, SSL certificates and servers.
 * One notification per (asset, expiry date, stage) via a unique dedupe key, so the job is safe to
 * run hourly or be retried; renewing an asset changes its expiry date and starts a fresh cycle.
 */
export async function runExpiryReminders(
  db: Db,
  today: string,
): Promise<{ asOf: string; windows: number[]; checked: number; created: number }> {
  const windows = await reminderDays(db);
  const horizon = new Date(Date.parse(`${today}T00:00:00Z`) + Math.max(...windows) * 86_400_000);
  const active = { status: 'ACTIVE' as const, expiresOn: { lte: horizon } };

  const [domains, hosting, ssl, servers] = await Promise.all([
    db.domain.findMany({ where: active, include: { website: { select: { name: true } } } }),
    db.hostingService.findMany({ where: active, include: { website: { select: { name: true } } } }),
    db.sslCertificate.findMany({ where: active, include: { website: { select: { name: true } } } }),
    db.server.findMany({
      where: { ...active, expiresOn: { lte: horizon, not: null } },
      include: { website: { select: { name: true } } },
    }),
  ]);
  const assets: {
    type: AssetType;
    id: string;
    name: string;
    websiteId: string;
    websiteName: string;
    expiresOn: Date | null;
    autoRenew: boolean;
  }[] = [
    ...domains.map((d) => ({
      type: 'DOMAIN' as const,
      id: d.id,
      name: d.name,
      websiteId: d.websiteId,
      websiteName: d.website.name,
      expiresOn: d.expiresOn,
      autoRenew: d.autoRenew,
    })),
    ...hosting.map((h) => ({
      type: 'HOSTING' as const,
      id: h.id,
      name: h.plan ? `${h.provider} · ${h.plan}` : h.provider,
      websiteId: h.websiteId,
      websiteName: h.website.name,
      expiresOn: h.expiresOn,
      autoRenew: h.autoRenew,
    })),
    ...ssl.map((s) => ({
      type: 'SSL' as const,
      id: s.id,
      name: s.commonName,
      websiteId: s.websiteId,
      websiteName: s.website.name,
      expiresOn: s.expiresOn,
      autoRenew: s.autoRenew,
    })),
    ...servers.map((s) => ({
      type: 'SERVER' as const,
      id: s.id,
      name: s.name,
      websiteId: s.websiteId,
      websiteName: s.website.name,
      expiresOn: s.expiresOn,
      autoRenew: s.autoRenew,
    })),
  ];

  const items: NewNotification[] = [];
  for (const a of assets) {
    if (!a.expiresOn) continue;
    const expiry = isoFromDate(a.expiresOn);
    const daysLeft = daysBetween(today, expiry);
    const stage = reminderStage(daysLeft, windows);
    if (!stage) continue;
    const label = ASSET_TYPE_LABELS[a.type];
    const when = fmt.format(a.expiresOn);
    const expired = stage.kind === 'expired';
    items.push({
      type: expired ? 'ASSET_EXPIRED' : 'EXPIRY_REMINDER',
      severity: expired || daysLeft <= 7 ? 'CRITICAL' : daysLeft <= 15 ? 'WARNING' : 'INFO',
      title: expired
        ? `${label} ${a.name} expired on ${when}`
        : daysLeft === 0
          ? `${label} ${a.name} expires today`
          : `${label} ${a.name} expires in ${daysLeft} day${daysLeft === 1 ? '' : 's'} (${when})`,
      body: `${a.websiteName}${a.autoRenew ? ' · set to auto-renew: confirm the renewal went through' : ' · renew it and record the renewal in BusinessOS'}`,
      linkPath: `/infrastructure/websites/${a.websiteId}`,
      entityType: a.type,
      entityId: a.id,
      dedupeKey: `expiry:${a.type}:${a.id}:${expiry}:${expired ? 'expired' : `w${stage.days}`}`,
    });
  }
  const created = await createNotifications(db, items);
  return { asOf: today, windows, checked: assets.length, created };
}

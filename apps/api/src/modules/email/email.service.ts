import { emailSettingsSchema, type EmailOverviewDto, type EmailSettings } from '@businessos/shared';
import nodemailer from 'nodemailer';
import type { Env } from '../../config/env.js';
import type { Db, Tx } from '../../lib/db.js';
import { recordAudit } from '../audit/audit.service.js';
import type { RequestMeta } from '../../http/route.js';

const KEY = 'notifications.email';
const DEFAULTS: EmailSettings = { enabled: false, recipients: [], minSeverity: 'WARNING' };
const RANK = { INFO: 0, WARNING: 1, CRITICAL: 2 } as const;

export interface Mailer {
  from: string;
  send(input: { to: string[]; subject: string; text: string; html: string }): Promise<void>;
}

/** SMTP transport (TLS required); null when SMTP is not configured. */
export function createMailer(env: Env): Mailer | null {
  if (!env.SMTP_HOST || !env.EMAIL_FROM) return null;
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    requireTLS: !env.SMTP_SECURE,
    ...(env.SMTP_USER ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD ?? '' } } : {}),
  });
  const from = env.EMAIL_FROM;
  return {
    from,
    async send(input) {
      await transport.sendMail({ from, ...input });
    },
  };
}

export async function emailSettings(db: Db | Tx): Promise<EmailSettings> {
  const row = await db.systemSetting.findUnique({ where: { key: KEY } });
  const parsed = emailSettingsSchema.safeParse(row?.value);
  return parsed.success ? parsed.data : DEFAULTS;
}

export async function saveEmailSettings(
  tx: Tx,
  input: EmailSettings,
  actor: { userId: string; meta: RequestMeta },
): Promise<void> {
  const before = await emailSettings(tx);
  await tx.systemSetting.upsert({
    where: { key: KEY },
    create: { key: KEY, value: input, updatedById: actor.userId },
    update: { value: input, updatedById: actor.userId },
  });
  if (!before.enabled && input.enabled)
    // Turning email on never sends a backlog: only alerts raised from now on are emailed.
    await tx.notification.updateMany({
      where: { emailStatus: null },
      data: { emailStatus: 'SKIPPED' },
    });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'settings.email_updated',
      entityType: 'system_setting',
      entityId: KEY,
      before,
      after: input,
    },
    actor.meta,
  );
}

const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
  );

/**
 * Emails new alerts as one digest per run. Exactly-once by design: rows are claimed under
 * `FOR UPDATE SKIP LOCKED` and marked SENDING before the send; a failed or interrupted send is
 * marked FAILED (never resent automatically), so retries and overlapping workers cannot duplicate.
 */
export async function runEmailJob(
  db: Db,
  mailer: Mailer | null,
  appOrigin: string,
): Promise<{ sent: number; skipped: number; failed: number; reason?: string }> {
  const settings = await emailSettings(db);
  const deliverable = settings.enabled && mailer !== null && settings.recipients.length > 0;
  if (!deliverable) {
    const r = await db.notification.updateMany({
      where: { emailStatus: null },
      data: { emailStatus: 'SKIPPED' },
    });
    return {
      sent: 0,
      skipped: r.count,
      failed: 0,
      reason: !settings.enabled
        ? 'Email is off'
        : !mailer
          ? 'SMTP is not configured'
          : 'No recipients',
    };
  }
  const minRank = RANK[settings.minSeverity];
  const below = (Object.keys(RANK) as (keyof typeof RANK)[]).filter((k) => RANK[k] < minRank);
  const skipped = below.length
    ? (
        await db.notification.updateMany({
          where: { emailStatus: null, severity: { in: below } },
          data: { emailStatus: 'SKIPPED' },
        })
      ).count
    : 0;
  const claimed = await db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM notifications WHERE email_status IS NULL
      ORDER BY created_at LIMIT 50 FOR UPDATE SKIP LOCKED`;
    if (rows.length === 0) return [];
    await tx.notification.updateMany({
      where: { id: { in: rows.map((r) => r.id) } },
      data: { emailStatus: 'SENDING' },
    });
    return tx.notification.findMany({
      where: { id: { in: rows.map((r) => r.id) } },
      orderBy: [{ severity: 'desc' }, { createdAt: 'asc' }],
    });
  });
  if (claimed.length === 0) return { sent: 0, skipped, failed: 0 };
  const subject =
    claimed.length === 1
      ? `BusinessOS: ${claimed[0]?.title ?? 'alert'}`
      : `BusinessOS: ${String(claimed.length)} alerts need attention`;
  const text = claimed
    .map(
      (n) =>
        `[${n.severity}] ${n.title}\n${n.body ?? ''}${n.linkPath ? `\n${appOrigin}${n.linkPath}` : ''}`,
    )
    .join('\n\n');
  const html = `<div style="font-family:system-ui,sans-serif;font-size:14px">${claimed
    .map(
      (n) =>
        `<p><strong>${escapeHtml(n.severity)}</strong> · ${escapeHtml(n.title)}<br>${escapeHtml(n.body ?? '')}${
          n.linkPath
            ? `<br><a href="${escapeHtml(appOrigin + n.linkPath)}">Open in BusinessOS</a>`
            : ''
        }</p>`,
    )
    .join('')}</div>`;
  const ids = claimed.map((n) => n.id);
  try {
    await mailer.send({ to: settings.recipients, subject, text, html });
    await db.notification.updateMany({
      where: { id: { in: ids } },
      data: { emailStatus: 'SENT', emailedAt: new Date(), emailError: null },
    });
    return { sent: ids.length, skipped, failed: 0 };
  } catch (err) {
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 300);
    await db.notification.updateMany({
      where: { id: { in: ids } },
      data: { emailStatus: 'FAILED', emailError: message },
    });
    throw new Error(`Email send failed for ${String(ids.length)} alert(s): ${message}`, {
      cause: err,
    });
  }
}

/** Queues failed (or stuck) emails again after the cause is fixed. A person decides, never a retry loop. */
export async function retryFailedEmails(db: Db): Promise<number> {
  const r = await db.notification.updateMany({
    where: {
      OR: [
        { emailStatus: 'FAILED' },
        { emailStatus: 'SENDING', createdAt: { lt: new Date(Date.now() - 30 * 60_000) } },
      ],
    },
    data: { emailStatus: null, emailError: null },
  });
  return r.count;
}

export async function emailOverview(db: Db, mailer: Mailer | null): Promise<EmailOverviewDto> {
  const since = new Date(Date.now() - 7 * 86_400_000);
  const [pending, sent7d, failed] = await Promise.all([
    db.notification.count({ where: { emailStatus: null } }),
    db.notification.count({ where: { emailStatus: 'SENT', emailedAt: { gte: since } } }),
    db.notification.count({ where: { emailStatus: 'FAILED' } }),
  ]);
  return {
    settings: await emailSettings(db),
    smtpConfigured: mailer !== null,
    from: mailer?.from ?? null,
    pending,
    sent7d,
    failed,
  };
}

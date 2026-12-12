import type { NotificationDto } from '@businessos/shared';
import type { Prisma } from '../../generated/prisma/client.js';
import type { Db, Tx } from '../../lib/db.js';

export interface NewNotification {
  type: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  title: string;
  body?: string | null;
  linkPath?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  /** Unique: the same key is never notified twice (safe for retried and repeated jobs). */
  dedupeKey: string;
}

/** Inserts notifications, silently skipping any whose dedupe key already exists. Returns how many were new. */
export async function createNotifications(db: Db | Tx, items: NewNotification[]): Promise<number> {
  if (items.length === 0) return 0;
  const result = await db.notification.createMany({
    data: items.map((n) => ({
      type: n.type,
      severity: n.severity,
      title: n.title,
      body: n.body ?? null,
      linkPath: n.linkPath ?? null,
      entityType: n.entityType ?? null,
      entityId: n.entityId ?? null,
      dedupeKey: n.dedupeKey,
    })),
    skipDuplicates: true,
  });
  return result.count;
}

const dto = (n: Prisma.NotificationGetPayload<object>): NotificationDto => ({
  id: n.id,
  type: n.type,
  severity: n.severity,
  title: n.title,
  body: n.body,
  linkPath: n.linkPath,
  createdAt: n.createdAt.toISOString(),
  readAt: n.readAt?.toISOString() ?? null,
});

export async function listNotifications(
  db: Db,
  q: { page: number; pageSize: number; unread?: 'true' | 'false' | undefined },
) {
  const where = q.unread === 'true' ? { readAt: null } : {};
  const [total, rows] = await Promise.all([
    db.notification.count({ where }),
    db.notification.findMany({
      where,
      orderBy: [{ readAt: { sort: 'asc', nulls: 'first' } }, { createdAt: 'desc' }],
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
  ]);
  return { data: rows.map(dto), meta: { page: q.page, pageSize: q.pageSize, total } };
}

export function unreadCount(db: Db): Promise<number> {
  return db.notification.count({ where: { readAt: null } });
}

export async function markRead(db: Db, id: string | null): Promise<number> {
  const r = await db.notification.updateMany({
    where: { readAt: null, ...(id ? { id } : {}) },
    data: { readAt: new Date() },
  });
  return r.count;
}

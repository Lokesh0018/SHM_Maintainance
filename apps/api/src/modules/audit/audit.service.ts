import type { Db, Tx } from '../../lib/db.js';
import type { RequestMeta } from '../../http/route.js';
import type { Prisma } from '../../generated/prisma/client.js';

type InputJsonValue = Prisma.InputJsonValue;

/** Converts a value to plain JSON for an audit snapshot (drops undefined, stringifies dates). */
export function toAuditJson(value: unknown): InputJsonValue {
  return JSON.parse(JSON.stringify(value ?? null)) as InputJsonValue;
}

export interface AuditEntry {
  actorUserId: string | null;
  action: string;
  entityType?: string;
  entityId?: string;
  before?: InputJsonValue;
  after?: InputJsonValue;
  metadata?: InputJsonValue;
}

/**
 * Writes an audit row. Call it with the same transaction client as the change being audited,
 * so the change and its audit record commit or roll back together.
 */
export async function recordAudit(
  db: Db | Tx,
  entry: AuditEntry,
  meta: RequestMeta | null,
): Promise<void> {
  await db.auditLog.create({
    data: {
      actorUserId: entry.actorUserId,
      action: entry.action,
      entityType: entry.entityType ?? null,
      entityId: entry.entityId ?? null,
      ...(entry.before !== undefined ? { before: entry.before } : {}),
      ...(entry.after !== undefined ? { after: entry.after } : {}),
      ...(entry.metadata !== undefined ? { metadata: entry.metadata } : {}),
      requestId: meta?.requestId ?? null,
      ip: meta?.ip ?? null,
      userAgent: meta?.userAgent ?? null,
    },
  });
}

import {
  ATTACHMENT_MIME_TYPES,
  PERMISSIONS,
  type AttachmentDto,
  type AttachmentEntityType,
  type Permission,
} from '@businessos/shared';
import { fileTypeFromBuffer } from 'file-type';
import type { Prisma } from '../../generated/prisma/client.js';
import type { Db } from '../../lib/db.js';
import { AppError, Errors } from '../../lib/errors.js';
import type { FileStorage } from '../../lib/storage.js';
import type { RequestMeta } from '../../http/route.js';
import type { AuthContext } from '../../types/express.js';
import { recordAudit } from '../audit/audit.service.js';

/** Read/write permission per entity type (attachments inherit the owning module's access). */
export const ATTACHMENT_PERMISSIONS: Record<
  AttachmentEntityType,
  { read: Permission; write: Permission }
> = {
  website: { read: PERMISSIONS.INFRA_READ, write: PERMISSIONS.INFRA_WRITE },
  domain: { read: PERMISSIONS.INFRA_READ, write: PERMISSIONS.INFRA_WRITE },
  hosting: { read: PERMISSIONS.INFRA_READ, write: PERMISSIONS.INFRA_WRITE },
  ssl: { read: PERMISSIONS.INFRA_READ, write: PERMISSIONS.INFRA_WRITE },
  server: { read: PERMISSIONS.INFRA_READ, write: PERMISSIONS.INFRA_WRITE },
  maintenance_log: { read: PERMISSIONS.INFRA_READ, write: PERMISSIONS.INFRA_WRITE },
  invoice: { read: PERMISSIONS.SALES_READ, write: PERMISSIONS.SALES_WRITE },
  vendor_bill: { read: PERMISSIONS.PURCHASES_READ, write: PERMISSIONS.PURCHASES_WRITE },
  client: { read: PERMISSIONS.CLIENTS_READ, write: PERMISSIONS.CLIENTS_WRITE },
  vendor: { read: PERMISSIONS.VENDORS_READ, write: PERMISSIONS.VENDORS_WRITE },
  purchase_order: { read: PERMISSIONS.PURCHASES_READ, write: PERMISSIONS.PURCHASES_WRITE },
  quotation: { read: PERMISSIONS.CRM_READ, write: PERMISSIONS.CRM_WRITE },
  software_subscription: { read: PERMISSIONS.SOFTWARE_READ, write: PERMISSIONS.SOFTWARE_WRITE },
  employee: { read: PERMISSIONS.HR_READ, write: PERMISSIONS.HR_WRITE },
};

export function assertAttachmentAccess(
  auth: AuthContext,
  entityType: AttachmentEntityType,
  mode: 'read' | 'write',
): void {
  if (!auth.user.permissions.includes(ATTACHMENT_PERMISSIONS[entityType][mode]))
    throw Errors.forbidden();
}

async function entityExists(db: Db, type: AttachmentEntityType, id: string): Promise<boolean> {
  const where = { where: { id }, select: { id: true } } as const;
  switch (type) {
    case 'website':
      return (await db.website.findUnique(where)) !== null;
    case 'domain':
      return (await db.domain.findUnique(where)) !== null;
    case 'hosting':
      return (await db.hostingService.findUnique(where)) !== null;
    case 'ssl':
      return (await db.sslCertificate.findUnique(where)) !== null;
    case 'server':
      return (await db.server.findUnique(where)) !== null;
    case 'maintenance_log':
      return (await db.maintenanceLog.findUnique(where)) !== null;
    case 'invoice':
      return (await db.invoice.findUnique(where)) !== null;
    case 'vendor_bill':
      return (await db.vendorBill.findUnique(where)) !== null;
    case 'client':
      return (await db.client.findUnique(where)) !== null;
    case 'vendor':
      return (await db.vendor.findUnique(where)) !== null;
    case 'purchase_order':
      return (await db.purchaseOrder.findUnique(where)) !== null;
    case 'quotation':
      return (await db.quotation.findUnique(where)) !== null;
    case 'software_subscription':
      return (await db.softwareSubscription.findUnique(where)) !== null;
    case 'employee':
      return (await db.employee.findUnique(where)) !== null;
  }
}

/**
 * Detects the real type from the bytes. Binary formats must match their magic bytes; CSV/TXT (no
 * magic bytes) are accepted only with that extension and only if they are valid UTF-8 without NULs.
 */
export async function detectMime(bytes: Buffer, fileName: string): Promise<string> {
  const detected = await fileTypeFromBuffer(bytes);
  const ext = fileName.toLowerCase().split('.').pop() ?? '';
  if (detected) {
    if ((ATTACHMENT_MIME_TYPES as readonly string[]).includes(detected.mime)) return detected.mime;
    throw new AppError(415, 'VALIDATION_FAILED', `Files of type ${detected.mime} are not allowed.`);
  }
  if (ext === 'csv' || ext === 'txt') {
    const text = bytes.toString('utf8');
    if (!text.includes('\u0000') && Buffer.from(text, 'utf8').equals(bytes))
      return ext === 'csv' ? 'text/csv' : 'text/plain';
  }
  throw new AppError(
    400,
    'VALIDATION_FAILED',
    'This file type is not allowed. Upload PDF, images, Office documents, ZIP, CSV or text.',
  );
}

/** Keeps a safe display name (no path parts or control characters). */
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'file';
  const cleaned = Array.from(base)
    // Drop control characters (C0 range and DEL).
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 0x20 && code !== 0x7f;
    })
    .join('')
    .trim()
    .slice(0, 200);
  return cleaned === '' || cleaned === '.' || cleaned === '..' ? 'file' : cleaned;
}

const dto = (
  a: Prisma.AttachmentGetPayload<{ include: { uploadedBy: { select: { name: true } } } }>,
): AttachmentDto => ({
  id: a.id,
  entityType: a.entityType as AttachmentEntityType,
  entityId: a.entityId,
  fileName: a.fileName,
  mimeType: a.mimeType,
  sizeBytes: a.sizeBytes,
  uploadedBy: a.uploadedBy?.name ?? null,
  createdAt: a.createdAt.toISOString(),
});

export async function listAttachments(
  db: Db,
  entityType: AttachmentEntityType,
  entityId: string,
): Promise<AttachmentDto[]> {
  const rows = await db.attachment.findMany({
    where: { entityType, entityId, deletedAt: null },
    orderBy: { createdAt: 'desc' },
    include: { uploadedBy: { select: { name: true } } },
  });
  return rows.map(dto);
}

export async function uploadAttachment(
  db: Db,
  storage: FileStorage,
  input: {
    entityType: AttachmentEntityType;
    entityId: string;
    file: { originalname: string; buffer: Buffer };
  },
  actor: { userId: string; meta: RequestMeta },
): Promise<AttachmentDto> {
  if (!(await entityExists(db, input.entityType, input.entityId))) throw Errors.notFound('Record');
  if (input.file.buffer.length === 0)
    throw Errors.validation([{ path: 'file', message: 'The file is empty.' }]);
  const fileName = safeFileName(input.file.originalname);
  const mimeType = await detectMime(input.file.buffer, fileName);
  const stored = await storage.put(input.file.buffer);
  const row = await db.$transaction(async (tx) => {
    const created = await tx.attachment.create({
      data: {
        entityType: input.entityType,
        entityId: input.entityId,
        fileName,
        mimeType,
        sizeBytes: stored.size,
        sha256: stored.sha256,
        storageKey: stored.key,
        uploadedById: actor.userId,
      },
      include: { uploadedBy: { select: { name: true } } },
    });
    await recordAudit(
      tx,
      {
        actorUserId: actor.userId,
        action: 'attachment.uploaded',
        entityType: input.entityType,
        entityId: input.entityId,
        metadata: {
          attachmentId: created.id,
          fileName,
          mimeType,
          size: stored.size,
          sha256: stored.sha256,
        },
      },
      actor.meta,
    );
    return created;
  });
  return dto(row);
}

export async function attachmentForDownload(db: Db, storage: FileStorage, id: string) {
  const a = await db.attachment.findUnique({ where: { id } });
  if (!a || a.deletedAt) throw Errors.notFound('Attachment');
  if (!(await storage.exists(a.storageKey)))
    throw new AppError(404, 'NOT_FOUND', 'The stored file is missing. Restore it from backup.');
  return a;
}

/** Soft delete: the file stays in storage (and backups) but is no longer listed or downloadable. */
export async function deleteAttachment(
  db: Db,
  id: string,
  actor: { userId: string; meta: RequestMeta },
): Promise<{ entityType: string }> {
  const a = await db.attachment.findUnique({ where: { id } });
  if (!a || a.deletedAt) throw Errors.notFound('Attachment');
  await db.$transaction(async (tx) => {
    await tx.attachment.update({ where: { id }, data: { deletedAt: new Date() } });
    await recordAudit(
      tx,
      {
        actorUserId: actor.userId,
        action: 'attachment.deleted',
        entityType: a.entityType,
        entityId: a.entityId,
        metadata: { attachmentId: id, fileName: a.fileName },
      },
      actor.meta,
    );
  });
  return { entityType: a.entityType };
}

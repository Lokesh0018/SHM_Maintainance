import { z } from 'zod';

/** Entities that accept attachments; the API checks the matching module permission. */
export const ATTACHMENT_ENTITY_TYPES = [
  'website',
  'domain',
  'hosting',
  'ssl',
  'server',
  'maintenance_log',
  'invoice',
  'vendor_bill',
  'client',
  'vendor',
  'purchase_order',
  'quotation',
  'software_subscription',
  'employee',
] as const;
export type AttachmentEntityType = (typeof ATTACHMENT_ENTITY_TYPES)[number];

export const ATTACHMENT_MAX_BYTES = 15 * 1024 * 1024;
/** Allowed types, verified from file contents (magic bytes), not the file name. */
export const ATTACHMENT_MIME_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/zip',
  'text/csv',
  'text/plain',
] as const;

export const attachmentListQuerySchema = z.object({
  entityType: z.enum(ATTACHMENT_ENTITY_TYPES),
  entityId: z.uuid(),
});

export interface AttachmentDto {
  id: string;
  entityType: AttachmentEntityType;
  entityId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: string | null;
  createdAt: string;
}

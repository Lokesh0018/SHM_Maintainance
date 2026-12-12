import {
  ATTACHMENT_ENTITY_TYPES,
  ATTACHMENT_MAX_BYTES,
  attachmentListQuerySchema,
} from '@businessos/shared';
import { z } from 'zod';
import { defineRoute, type AnyRoute } from '../../http/route.js';
import { Errors } from '../../lib/errors.js';
import {
  assertAttachmentAccess,
  attachmentForDownload,
  deleteAttachment,
  listAttachments,
  uploadAttachment,
} from './attachments.service.js';

const tags = ['Attachments'];
const idParams = z.object({ id: z.uuid() });

/** Attachments inherit the owning module's permissions; access is checked per entity type in the handler. */
export const attachmentRoutes: AnyRoute[] = [
  defineRoute({
    method: 'get',
    path: '/attachments',
    summary: 'Attachments of a record',
    tags,
    access: { kind: 'session' },
    query: attachmentListQuerySchema,
    async handler({ deps, query, session }) {
      assertAttachmentAccess(session(), query.entityType, 'read');
      return { data: await listAttachments(deps.db, query.entityType, query.entityId) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/attachments',
    summary:
      'Upload a file (multipart: file, entityType, entityId). Type is verified from content.',
    tags,
    access: { kind: 'session' },
    upload: { field: 'file', maxBytes: ATTACHMENT_MAX_BYTES },
    body: z.object({ entityType: z.enum(ATTACHMENT_ENTITY_TYPES), entityId: z.uuid() }),
    async handler({ deps, body, req, meta, session }) {
      const auth = session();
      assertAttachmentAccess(auth, body.entityType, 'write');
      if (!req.file)
        throw Errors.validation([{ path: 'file', message: 'Choose a file to upload.' }]);
      const data = await uploadAttachment(
        deps.db,
        deps.storage,
        { ...body, file: req.file },
        { userId: auth.user.id, meta },
      );
      return { data, status: 201 };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/attachments/:id/download',
    summary: 'Download a file (always as an attachment, never rendered inline)',
    tags,
    access: { kind: 'session' },
    params: idParams,
    async handler({ deps, params, session }) {
      const a = await attachmentForDownload(deps.db, deps.storage, params.id);
      assertAttachmentAccess(
        session(),
        a.entityType as (typeof ATTACHMENT_ENTITY_TYPES)[number],
        'read',
      );
      return {
        file: {
          path: deps.storage.pathFor(a.storageKey),
          fileName: a.fileName,
          mimeType: a.mimeType,
          size: a.sizeBytes,
        },
      };
    },
  }),
  defineRoute({
    method: 'delete',
    path: '/attachments/:id',
    summary: 'Remove an attachment (soft delete; audited)',
    tags,
    access: { kind: 'session' },
    params: idParams,
    async handler({ deps, params, meta, session }) {
      const auth = session();
      const a = await deps.db.attachment.findUnique({
        where: { id: params.id },
        select: { entityType: true },
      });
      if (!a) throw Errors.notFound('Attachment');
      assertAttachmentAccess(
        auth,
        a.entityType as (typeof ATTACHMENT_ENTITY_TYPES)[number],
        'write',
      );
      await deleteAttachment(deps.db, params.id, { userId: auth.user.id, meta });
      return { noContent: true };
    },
  }),
];

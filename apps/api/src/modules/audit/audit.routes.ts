import { PERMISSIONS, auditLogQuerySchema, type AuditLogEntry } from '@businessos/shared';
import { defineRoute, type AnyRoute } from '../../http/route.js';

export const auditRoutes: AnyRoute[] = [
  defineRoute({
    method: 'get',
    path: '/audit-logs',
    summary: 'Audit log, newest first',
    tags: ['Audit'],
    access: { kind: 'permission', permission: PERMISSIONS.AUDIT_READ },
    query: auditLogQuerySchema,
    async handler({ deps, query }) {
      const where = {
        ...(query.action ? { action: { startsWith: query.action } } : {}),
        ...(query.entityType ? { entityType: query.entityType } : {}),
      };
      const [total, rows] = await Promise.all([
        deps.db.auditLog.count({ where }),
        deps.db.auditLog.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
          include: { actor: { select: { id: true, name: true, email: true } } },
        }),
      ]);
      const data: AuditLogEntry[] = rows.map((r) => ({
        id: r.id,
        action: r.action,
        entityType: r.entityType,
        entityId: r.entityId,
        actor: r.actor,
        ip: r.ip,
        userAgent: r.userAgent,
        requestId: r.requestId,
        metadata: r.metadata,
        before: r.before,
        after: r.after,
        createdAt: r.createdAt.toISOString(),
      }));
      return { data, meta: { page: query.page, pageSize: query.pageSize, total } };
    },
  }),
];

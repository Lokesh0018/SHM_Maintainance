import { PERMISSIONS, notificationListQuerySchema } from '@businessos/shared';
import { z } from 'zod';
import { defineRoute, type AnyRoute } from '../../http/route.js';
import { Errors } from '../../lib/errors.js';
import { recentJobRuns } from '../jobs/job-runs.js';
import { listNotifications, markRead, unreadCount } from './notifications.service.js';

const access = { kind: 'permission', permission: PERMISSIONS.NOTIFICATIONS_READ } as const;
const tags = ['Notifications'];

export const notificationRoutes: AnyRoute[] = [
  defineRoute({
    method: 'get',
    path: '/notifications',
    summary: 'Notifications, unread first',
    tags,
    access,
    query: notificationListQuerySchema,
    async handler({ deps, query }) {
      return listNotifications(deps.db, query);
    },
  }),
  defineRoute({
    method: 'get',
    path: '/notifications/unread-count',
    summary: 'Number of unread notifications',
    tags,
    access,
    async handler({ deps }) {
      return { data: { count: await unreadCount(deps.db) } };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/notifications/:id/read',
    summary: 'Mark one notification as read',
    tags,
    access,
    params: z.object({ id: z.uuid() }),
    async handler({ deps, params }) {
      const n = await deps.db.notification.findUnique({
        where: { id: params.id },
        select: { id: true },
      });
      if (!n) throw Errors.notFound('Notification');
      await markRead(deps.db, params.id);
      return { noContent: true };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/notifications/read-all',
    summary: 'Mark all notifications as read',
    tags,
    access,
    async handler({ deps }) {
      return { data: { updated: await markRead(deps.db, null) } };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/system/jobs',
    summary: 'Recent background job runs',
    tags: ['System'],
    access: { kind: 'permission', permission: PERMISSIONS.SYSTEM_STATUS_READ },
    async handler({ deps }) {
      return { data: await recentJobRuns(deps.db) };
    },
  }),
];

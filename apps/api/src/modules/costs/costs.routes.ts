import { COST_TARGETS, PERMISSIONS, costAllocationInputSchema } from '@businessos/shared';
import { z } from 'zod';
import { defineRoute, type AnyRoute } from '../../http/route.js';
import { inTransaction } from '../../lib/transactions.js';
import {
  addAllocation,
  allocatableLines,
  assertCostAccess,
  deleteAllocation,
  listAllocations,
  targetOfAllocation,
} from './costs.service.js';

const tags = ['Cost allocations'];
const session = { kind: 'session' } as const;

export const costRoutes: AnyRoute[] = [
  defineRoute({
    method: 'get',
    path: '/cost-allocations',
    summary: 'Costs allocated to a project, batch or marketing contract (posted bills only)',
    tags,
    access: session,
    query: z.object({ targetType: z.enum(COST_TARGETS), targetId: z.uuid() }),
    async handler({ deps, query, session: s }) {
      assertCostAccess(s(), query.targetType, 'read');
      return { data: await listAllocations(deps.db, query.targetType, query.targetId) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/cost-allocations',
    summary:
      'Allocate part of a posted bill line (no posting: the bill already posted the expense)',
    tags,
    access: session,
    body: costAllocationInputSchema,
    async handler({ deps, body, meta, session: s }) {
      const auth = s();
      assertCostAccess(auth, body.targetType, 'write');
      const id = await inTransaction(deps.db, (tx) =>
        addAllocation(tx, body, { userId: auth.user.id, meta }),
      );
      return { data: { id }, status: 201 };
    },
  }),
  defineRoute({
    method: 'delete',
    path: '/cost-allocations/:id',
    summary: 'Remove an allocation',
    tags,
    access: session,
    params: z.object({ id: z.uuid() }),
    async handler({ deps, params, meta, session: s }) {
      const auth = s();
      assertCostAccess(auth, await targetOfAllocation(deps.db, params.id), 'write');
      await inTransaction(deps.db, (tx) =>
        deleteAllocation(tx, params.id, { userId: auth.user.id, meta }),
      );
      return { noContent: true };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/bills/:id/allocatable-lines',
    summary: 'Lines of a posted bill with the amount still free to allocate',
    tags,
    access: { kind: 'permission', permission: PERMISSIONS.PURCHASES_READ },
    params: z.object({ id: z.uuid() }),
    async handler({ deps, params }) {
      return { data: await allocatableLines(deps.db, params.id) };
    },
  }),
];

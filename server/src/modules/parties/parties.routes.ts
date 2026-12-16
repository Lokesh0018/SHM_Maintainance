import {
  PERMISSIONS,
  clientInputSchema,
  partyListQuerySchema,
  vendorInputSchema,
} from '@businessos/shared';
import { z } from 'zod';
import { defineRoute, type AnyRoute } from '../../http/route.js';
import { Errors } from '../../lib/errors.js';
import { recordAudit, toAuditJson } from '../audit/audit.service.js';
import {
  clientToDto,
  listClients,
  listVendors,
  partyBalances,
  vendorToDto,
} from './parties.service.js';

const idParams = z.object({ id: z.uuid() });

export const partyRoutes: AnyRoute[] = [
  // ── Clients ─────────────────────────────────────────────────────────
  defineRoute({
    method: 'get',
    path: '/clients',
    summary: 'Clients with outstanding balances',
    tags: ['Clients'],
    access: { kind: 'permission', permission: PERMISSIONS.CLIENTS_READ },
    query: partyListQuerySchema,
    async handler({ deps, query }) {
      return listClients(deps.db, query);
    },
  }),
  defineRoute({
    method: 'get',
    path: '/clients/:id',
    summary: 'Client',
    tags: ['Clients'],
    access: { kind: 'permission', permission: PERMISSIONS.CLIENTS_READ },
    params: idParams,
    async handler({ deps, params }) {
      const c = await deps.db.client.findUnique({ where: { id: params.id } });
      if (!c) throw Errors.notFound('Client');
      const bal = await partyBalances(deps.db, 'CLIENT', [c.id]);
      return { data: clientToDto(c, bal.get(c.id)) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/clients',
    summary: 'Create a client',
    tags: ['Clients'],
    access: { kind: 'permission', permission: PERMISSIONS.CLIENTS_WRITE },
    body: clientInputSchema,
    async handler({ deps, body, meta, session }) {
      const actor = session();
      const c = await deps.db.$transaction(async (tx) => {
        const created = await tx.client.create({ data: body });
        await recordAudit(
          tx,
          {
            actorUserId: actor.user.id,
            action: 'client.created',
            entityType: 'client',
            entityId: created.id,
            after: toAuditJson(body),
          },
          meta,
        );
        return created;
      });
      return { data: clientToDto(c), status: 201 };
    },
  }),
  defineRoute({
    method: 'put',
    path: '/clients/:id',
    summary: 'Update a client',
    tags: ['Clients'],
    access: { kind: 'permission', permission: PERMISSIONS.CLIENTS_WRITE },
    params: idParams,
    body: clientInputSchema,
    async handler({ deps, body, params, meta, session }) {
      const actor = session();
      const c = await deps.db.$transaction(async (tx) => {
        const before = await tx.client.findUnique({ where: { id: params.id } });
        if (!before) throw Errors.notFound('Client');
        const after = await tx.client.update({ where: { id: params.id }, data: body });
        await recordAudit(
          tx,
          {
            actorUserId: actor.user.id,
            action: 'client.updated',
            entityType: 'client',
            entityId: params.id,
            before: toAuditJson(before),
            after: toAuditJson(after),
          },
          meta,
        );
        return after;
      });
      const bal = await partyBalances(deps.db, 'CLIENT', [c.id]);
      return { data: clientToDto(c, bal.get(c.id)) };
    },
  }),
  ...(['archive', 'restore'] as const).map((action) =>
    defineRoute({
      method: 'post',
      path: `/clients/:id/${action}`,
      summary:
        action === 'archive' ? 'Archive a client (history is kept)' : 'Restore an archived client',
      tags: ['Clients'],
      access: { kind: 'permission', permission: PERMISSIONS.CLIENTS_WRITE },
      params: idParams,
      async handler({ deps, params, meta, session }) {
        const actor = session();
        const c = await deps.db.$transaction(async (tx) => {
          const found = await tx.client.findUnique({ where: { id: params.id } });
          if (!found) throw Errors.notFound('Client');
          const updated = await tx.client.update({
            where: { id: params.id },
            data:
              action === 'archive'
                ? { status: 'ARCHIVED', archivedAt: new Date() }
                : { status: 'ACTIVE', archivedAt: null },
          });
          await recordAudit(
            tx,
            {
              actorUserId: actor.user.id,
              action: `client.${action}d`,
              entityType: 'client',
              entityId: params.id,
            },
            meta,
          );
          return updated;
        });
        return { data: clientToDto(c) };
      },
    }),
  ),

  // ── Vendors ─────────────────────────────────────────────────────────
  defineRoute({
    method: 'get',
    path: '/vendors',
    summary: 'Vendors with outstanding balances',
    tags: ['Vendors'],
    access: { kind: 'permission', permission: PERMISSIONS.VENDORS_READ },
    query: partyListQuerySchema,
    async handler({ deps, query }) {
      return listVendors(deps.db, query);
    },
  }),
  defineRoute({
    method: 'get',
    path: '/vendors/:id',
    summary: 'Vendor',
    tags: ['Vendors'],
    access: { kind: 'permission', permission: PERMISSIONS.VENDORS_READ },
    params: idParams,
    async handler({ deps, params }) {
      const v = await deps.db.vendor.findUnique({ where: { id: params.id } });
      if (!v) throw Errors.notFound('Vendor');
      const bal = await partyBalances(deps.db, 'VENDOR', [v.id]);
      return { data: vendorToDto(v, bal.get(v.id)) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/vendors',
    summary: 'Create a vendor',
    tags: ['Vendors'],
    access: { kind: 'permission', permission: PERMISSIONS.VENDORS_WRITE },
    body: vendorInputSchema,
    async handler({ deps, body, meta, session }) {
      const actor = session();
      const v = await deps.db.$transaction(async (tx) => {
        const created = await tx.vendor.create({ data: body });
        await recordAudit(
          tx,
          {
            actorUserId: actor.user.id,
            action: 'vendor.created',
            entityType: 'vendor',
            entityId: created.id,
            after: toAuditJson(body),
          },
          meta,
        );
        return created;
      });
      return { data: vendorToDto(v), status: 201 };
    },
  }),
  defineRoute({
    method: 'put',
    path: '/vendors/:id',
    summary: 'Update a vendor',
    tags: ['Vendors'],
    access: { kind: 'permission', permission: PERMISSIONS.VENDORS_WRITE },
    params: idParams,
    body: vendorInputSchema,
    async handler({ deps, body, params, meta, session }) {
      const actor = session();
      const v = await deps.db.$transaction(async (tx) => {
        const before = await tx.vendor.findUnique({ where: { id: params.id } });
        if (!before) throw Errors.notFound('Vendor');
        const after = await tx.vendor.update({ where: { id: params.id }, data: body });
        await recordAudit(
          tx,
          {
            actorUserId: actor.user.id,
            action: 'vendor.updated',
            entityType: 'vendor',
            entityId: params.id,
            before: toAuditJson(before),
            after: toAuditJson(after),
          },
          meta,
        );
        return after;
      });
      const bal = await partyBalances(deps.db, 'VENDOR', [v.id]);
      return { data: vendorToDto(v, bal.get(v.id)) };
    },
  }),
  ...(['archive', 'restore'] as const).map((action) =>
    defineRoute({
      method: 'post',
      path: `/vendors/:id/${action}`,
      summary:
        action === 'archive' ? 'Archive a vendor (history is kept)' : 'Restore an archived vendor',
      tags: ['Vendors'],
      access: { kind: 'permission', permission: PERMISSIONS.VENDORS_WRITE },
      params: idParams,
      async handler({ deps, params, meta, session }) {
        const actor = session();
        const v = await deps.db.$transaction(async (tx) => {
          const found = await tx.vendor.findUnique({ where: { id: params.id } });
          if (!found) throw Errors.notFound('Vendor');
          const updated = await tx.vendor.update({
            where: { id: params.id },
            data:
              action === 'archive'
                ? { status: 'ARCHIVED', archivedAt: new Date() }
                : { status: 'ACTIVE', archivedAt: null },
          });
          await recordAudit(
            tx,
            {
              actorUserId: actor.user.id,
              action: `vendor.${action}d`,
              entityType: 'vendor',
              entityId: params.id,
            },
            meta,
          );
          return updated;
        });
        return { data: vendorToDto(v) };
      },
    }),
  ),
];

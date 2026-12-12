import { PERMISSIONS, companySettingsSchema, type CompanySettings } from '@businessos/shared';
import type { CompanySettings as CompanySettingsRow } from '../../generated/prisma/client.js';
import { defineRoute, type AnyRoute } from '../../http/route.js';
import { Errors } from '../../lib/errors.js';
import { recordAudit } from '../audit/audit.service.js';

function toDto(row: CompanySettingsRow): CompanySettings {
  return {
    legalName: row.legalName,
    displayName: row.displayName,
    gstin: row.gstin,
    pan: row.pan,
    email: row.email,
    phone: row.phone,
    addressLine1: row.addressLine1,
    addressLine2: row.addressLine2,
    city: row.city,
    state: row.state,
    stateCode: row.stateCode,
    postalCode: row.postalCode,
    baseCurrency: 'INR',
    timezone: row.timezone,
    financialYearStartMonth: row.financialYearStartMonth,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export const settingsRoutes: AnyRoute[] = [
  defineRoute({
    method: 'get',
    path: '/settings/company',
    summary: 'Company profile',
    tags: ['Settings'],
    access: { kind: 'permission', permission: PERMISSIONS.SETTINGS_READ },
    async handler({ deps }) {
      const row = await deps.db.companySettings.findUnique({ where: { id: 1 } });
      if (!row) throw Errors.notFound('Company settings');
      return { data: toDto(row) };
    },
  }),
  defineRoute({
    method: 'put',
    path: '/settings/company',
    summary: 'Update the company profile',
    tags: ['Settings'],
    access: { kind: 'permission', permission: PERMISSIONS.SETTINGS_WRITE },
    body: companySettingsSchema,
    async handler({ deps, body, meta, session }) {
      const actor = session();
      const updated = await deps.db.$transaction(async (tx) => {
        const before = await tx.companySettings.findUnique({ where: { id: 1 } });
        if (!before) throw Errors.notFound('Company settings');
        const after = await tx.companySettings.update({ where: { id: 1 }, data: body });
        const beforeDto = toDto(before);
        const afterDto = toDto(after);
        await recordAudit(
          tx,
          {
            actorUserId: actor.user.id,
            action: 'settings.company_updated',
            entityType: 'company_settings',
            entityId: '1',
            before: { ...beforeDto },
            after: { ...afterDto },
          },
          meta,
        );
        return afterDto;
      });
      return { data: updated };
    },
  }),
];

import {
  PERMISSIONS,
  voucherInputSchema,
  voucherListQuerySchema,
  type VoucherDto,
} from '@businessos/shared';
import { z } from 'zod';
import { defineRoute, type AnyRoute } from '../../http/route.js';
import type { Db } from '../../lib/db.js';
import { inTransaction } from '../../lib/transactions.js';
import { renderVoucherPdf, type VoucherCompany } from './voucher-pdf.js';
import {
  createVoucher,
  deleteVoucher,
  getVoucher,
  getVoucherByToken,
  listVouchers,
  updateVoucher,
} from './vouchers.service.js';

const tags = ['Vouchers'];
const idParams = z.object({ id: z.uuid() });
const read = { kind: 'permission', permission: PERMISSIONS.PAYMENTS_READ } as const;
const write = { kind: 'permission', permission: PERMISSIONS.PAYMENTS_WRITE } as const;

async function companyFor(db: Db): Promise<VoucherCompany> {
  const c = await db.companySettings.findUnique({ where: { id: 1 } });
  const cityLine = [c?.city, c?.state, c?.postalCode].filter(Boolean).join(', ');
  return {
    displayName: c?.displayName ?? 'SHM Technologies',
    legalName: c?.legalName ?? 'SHM Technologies',
    addressLines: [c?.addressLine1, c?.addressLine2, cityLine].filter((s): s is string =>
      Boolean(s),
    ),
    contact: [c?.phone, c?.email].filter(Boolean).join('  |  ') || null,
    gstin: c?.gstin ?? null,
  };
}

async function pdfDownload(db: Db, v: VoucherDto) {
  const data = await renderVoucherPdf(v, await companyFor(db));
  return {
    download: {
      data,
      fileName: `Payment-Voucher-${v.voucherNumber.replace(/\//g, '-')}.pdf`,
      mimeType: 'application/pdf',
    },
  };
}

export const voucherRoutes: AnyRoute[] = [
  defineRoute({
    method: 'get',
    path: '/vouchers',
    summary: 'Payment vouchers, newest first',
    tags,
    access: read,
    query: voucherListQuerySchema,
    async handler({ deps, query }) {
      return listVouchers(deps.db, query);
    },
  }),
  defineRoute({
    method: 'get',
    path: '/vouchers/:id',
    summary: 'Payment voucher',
    tags,
    access: read,
    params: idParams,
    async handler({ deps, params }) {
      return { data: await getVoucher(deps.db, params.id) };
    },
  }),
  defineRoute({
    method: 'post',
    path: '/vouchers',
    summary: 'Create a payment voucher (numbered PV/yy-yy/nnnnn; posts nothing to the ledger)',
    tags,
    access: write,
    body: voucherInputSchema,
    async handler({ deps, body, meta, session }) {
      const userId = session().user.id;
      const v = await inTransaction(deps.db, (tx) => createVoucher(tx, body, { userId, meta }));
      return { data: v, status: 201 };
    },
  }),
  defineRoute({
    method: 'put',
    path: '/vouchers/:id',
    summary: 'Update a payment voucher (the number stays)',
    tags,
    access: write,
    params: idParams,
    body: voucherInputSchema,
    async handler({ deps, body, params, meta, session }) {
      const userId = session().user.id;
      const v = await inTransaction(deps.db, (tx) =>
        updateVoucher(tx, params.id, body, { userId, meta }),
      );
      return { data: v };
    },
  }),
  defineRoute({
    method: 'delete',
    path: '/vouchers/:id',
    summary: 'Delete a payment voucher (recorded in the audit log)',
    tags,
    access: write,
    params: idParams,
    async handler({ deps, params, meta, session }) {
      const userId = session().user.id;
      await inTransaction(deps.db, (tx) => deleteVoucher(tx, params.id, { userId, meta }));
      return { noContent: true };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/vouchers/:id/pdf',
    summary: 'Payment voucher as a PDF',
    tags,
    access: read,
    params: idParams,
    async handler({ deps, params }) {
      return pdfDownload(deps.db, await getVoucher(deps.db, params.id));
    },
  }),
  defineRoute({
    method: 'get',
    path: '/public/vouchers/:token/pdf',
    summary:
      'Payment voucher PDF for the payee, by the unguessable link sent on WhatsApp (no sign-in)',
    tags,
    access: { kind: 'public' },
    params: z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{32}$/) }),
    async handler({ deps, params }) {
      return pdfDownload(deps.db, await getVoucherByToken(deps.db, params.token));
    },
  }),
];

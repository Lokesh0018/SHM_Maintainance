import { randomBytes } from 'node:crypto';
import {
  amountInWordsINR,
  toMoneyString,
  Decimal,
  type PaginationMeta,
  type VoucherDto,
  type VoucherListQuery,
  type voucherInputSchema,
} from '@businessos/shared';
import type { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import type { RequestMeta } from '../../http/route.js';
import type { Db, Tx } from '../../lib/db.js';
import { Errors } from '../../lib/errors.js';
import { recordAudit, toAuditJson } from '../audit/audit.service.js';
import { nextFormattedNumber } from '../ledger/sequence.service.js';

type VoucherInput = z.output<typeof voucherInputSchema>;
interface Actor {
  userId: string;
  meta: RequestMeta;
}

const include = { client: { select: { id: true, name: true } } } as const;
type Row = Prisma.PaymentVoucherGetPayload<{ include: typeof include }>;

export function voucherToDto(v: Row): VoucherDto {
  return {
    id: v.id,
    voucherNumber: v.voucherNumber,
    voucherDate: v.voucherDate.toISOString().slice(0, 10),
    amount: toMoneyString(new Decimal(v.amount.toString())),
    amountInWords: v.amountInWords,
    paidTo: v.paidTo,
    client: v.client,
    whatsappNumber: v.whatsappNumber,
    onAccountOf: v.onAccountOf,
    preparedBy: v.preparedBy,
    receivedBy: v.receivedBy,
    shareToken: v.shareToken,
    createdAt: v.createdAt.toISOString(),
    updatedAt: v.updatedAt.toISOString(),
  };
}

function fields(input: VoucherInput) {
  return {
    voucherDate: new Date(`${input.voucherDate}T00:00:00Z`),
    amount: input.amount,
    amountInWords: amountInWordsINR(input.amount),
    paidTo: input.paidTo,
    clientId: input.clientId,
    whatsappNumber: input.whatsappNumber,
    onAccountOf: input.onAccountOf,
    preparedBy: input.preparedBy,
    receivedBy: input.receivedBy,
  };
}

async function assertClient(tx: Tx, clientId: string | null): Promise<void> {
  if (!clientId) return;
  const found = await tx.client.findUnique({ where: { id: clientId }, select: { id: true } });
  if (!found) throw Errors.validation([{ path: 'clientId', message: 'Client not found' }]);
}

export async function listVouchers(
  db: Db,
  q: VoucherListQuery,
): Promise<{ data: VoucherDto[]; meta: PaginationMeta }> {
  const where: Prisma.PaymentVoucherWhereInput = q.q
    ? {
        OR: [
          { voucherNumber: { contains: q.q } },
          { paidTo: { contains: q.q } },
          { onAccountOf: { contains: q.q } },
        ],
      }
    : {};
  const [total, rows] = await Promise.all([
    db.paymentVoucher.count({ where }),
    db.paymentVoucher.findMany({
      where,
      include,
      orderBy: [{ voucherDate: 'desc' }, { voucherNumber: 'desc' }],
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
  ]);
  return {
    data: rows.map(voucherToDto),
    meta: { page: q.page, pageSize: q.pageSize, total },
  };
}

export async function getVoucher(db: Db, id: string): Promise<VoucherDto> {
  const v = await db.paymentVoucher.findUnique({ where: { id }, include });
  if (!v) throw Errors.notFound('Voucher');
  return voucherToDto(v);
}

export async function getVoucherByToken(db: Db, token: string): Promise<VoucherDto> {
  const v = await db.paymentVoucher.findUnique({ where: { shareToken: token }, include });
  if (!v) throw Errors.notFound('Voucher');
  return voucherToDto(v);
}

export async function createVoucher(
  tx: Tx,
  input: VoucherInput,
  actor: Actor,
): Promise<VoucherDto> {
  await assertClient(tx, input.clientId);
  const voucherNumber = await nextFormattedNumber(tx, 'PAYMENT_VOUCHER', 'PV', input.voucherDate);
  const created = await tx.paymentVoucher.create({
    data: {
      ...fields(input),
      voucherNumber,
      // 24 random bytes = 32 base64url characters: the capability in the payee's PDF link.
      shareToken: randomBytes(24).toString('base64url'),
      createdById: actor.userId,
    },
    include,
  });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'voucher.created',
      entityType: 'payment_voucher',
      entityId: created.id,
      after: toAuditJson({ ...input, voucherNumber }),
    },
    actor.meta,
  );
  return voucherToDto(created);
}

export async function updateVoucher(
  tx: Tx,
  id: string,
  input: VoucherInput,
  actor: Actor,
): Promise<VoucherDto> {
  const before = await tx.paymentVoucher.findUnique({ where: { id } });
  if (!before) throw Errors.notFound('Voucher');
  await assertClient(tx, input.clientId);
  const after = await tx.paymentVoucher.update({ where: { id }, data: fields(input), include });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'voucher.updated',
      entityType: 'payment_voucher',
      entityId: id,
      before: toAuditJson(before),
      after: toAuditJson(input),
    },
    actor.meta,
  );
  return voucherToDto(after);
}

export async function deleteVoucher(tx: Tx, id: string, actor: Actor): Promise<void> {
  const before = await tx.paymentVoucher.findUnique({ where: { id } });
  if (!before) throw Errors.notFound('Voucher');
  await tx.paymentVoucher.delete({ where: { id } });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'voucher.deleted',
      entityType: 'payment_voucher',
      entityId: id,
      before: toAuditJson(before),
    },
    actor.meta,
  );
}

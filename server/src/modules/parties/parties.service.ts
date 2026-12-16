import {
  toMoneyString,
  Decimal,
  type ClientDto,
  type PartyListQuery,
  type VendorDto,
  type PaginationMeta,
} from '@businessos/shared';
import { Prisma, type Client, type Vendor } from '../../generated/prisma/client.js';
import type { Db } from '../../lib/db.js';

type Num = { toString(): string } | null;
const money = (v: Num | undefined) => toMoneyString(new Decimal(v ? v.toString() : '0'));

/** Outstanding open documents and unapplied advances per party, from the sub-ledger. */
export async function partyBalances(
  db: Db,
  kind: 'CLIENT' | 'VENDOR',
  ids: string[],
): Promise<Map<string, { outstanding: string; advance: string }>> {
  const out = new Map<string, { outstanding: string; advance: string }>();
  if (ids.length === 0) return out;
  const docs =
    kind === 'CLIENT'
      ? await db.$queryRaw<{ party_id: string; outstanding: Num }[]>`
          SELECT client_id AS party_id, SUM(total - amount_paid) AS outstanding FROM invoices
          WHERE status IN ('ISSUED', 'PARTIALLY_PAID') AND client_id IN (${Prisma.join(ids)}) GROUP BY client_id`
      : await db.$queryRaw<{ party_id: string; outstanding: Num }[]>`
          SELECT vendor_id AS party_id, SUM(total - amount_paid) AS outstanding FROM vendor_bills
          WHERE status IN ('OPEN', 'PARTIALLY_PAID') AND vendor_id IN (${Prisma.join(ids)}) GROUP BY vendor_id`;
  const advances = await db.$queryRaw<{ party_id: string; advance: Num }[]>`
    SELECT COALESCE(p.client_id, p.vendor_id) AS party_id,
      SUM(p.amount - COALESCE((SELECT SUM(a.amount) FROM payment_allocations a WHERE a.payment_id = p.id AND a.voided_at IS NULL), 0)) AS advance
    FROM payments p
    WHERE p.status = 'POSTED' AND COALESCE(p.client_id, p.vendor_id) IN (${Prisma.join(ids)})
    GROUP BY COALESCE(p.client_id, p.vendor_id)`;
  for (const id of ids) out.set(id, { outstanding: '0.00', advance: '0.00' });
  for (const d of docs)
    out.set(d.party_id, {
      outstanding: money(d.outstanding),
      advance: out.get(d.party_id)?.advance ?? '0.00',
    });
  for (const a of advances)
    out.set(a.party_id, {
      outstanding: out.get(a.party_id)?.outstanding ?? '0.00',
      advance: money(a.advance),
    });
  return out;
}

function base(p: Client | Vendor) {
  return {
    id: p.id,
    name: p.name,
    contactName: p.contactName,
    email: p.email,
    phone: p.phone,
    gstin: p.gstin,
    pan: p.pan,
    addressLine1: p.addressLine1,
    addressLine2: p.addressLine2,
    city: p.city,
    state: p.state,
    stateCode: p.stateCode,
    postalCode: p.postalCode,
    notes: p.notes,
    status: p.status,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

export function clientToDto(c: Client, bal = { outstanding: '0.00', advance: '0.00' }): ClientDto {
  return { ...base(c), clientType: c.clientType, ...bal };
}
export function vendorToDto(v: Vendor, bal = { outstanding: '0.00', advance: '0.00' }): VendorDto {
  return { ...base(v), ...bal };
}

function where(q: PartyListQuery): Prisma.ClientWhereInput & Prisma.VendorWhereInput {
  return {
    ...(q.status ? { status: q.status } : {}),
    ...(q.q
      ? {
          OR: [
            { name: { contains: q.q } },
            { email: { contains: q.q } },
            { gstin: { contains: q.q } },
            { contactName: { contains: q.q } },
          ],
        }
      : {}),
  };
}

export async function listClients(
  db: Db,
  q: PartyListQuery,
): Promise<{ data: ClientDto[]; meta: PaginationMeta }> {
  const w = where(q);
  const [total, rows] = await Promise.all([
    db.client.count({ where: w }),
    db.client.findMany({
      where: w,
      orderBy: { name: 'asc' },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
  ]);
  const bal = await partyBalances(
    db,
    'CLIENT',
    rows.map((r) => r.id),
  );
  return {
    data: rows.map((r) => clientToDto(r, bal.get(r.id))),
    meta: { page: q.page, pageSize: q.pageSize, total },
  };
}

export async function listVendors(
  db: Db,
  q: PartyListQuery,
): Promise<{ data: VendorDto[]; meta: PaginationMeta }> {
  const w = where(q);
  const [total, rows] = await Promise.all([
    db.vendor.count({ where: w }),
    db.vendor.findMany({
      where: w,
      orderBy: { name: 'asc' },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
  ]);
  const bal = await partyBalances(
    db,
    'VENDOR',
    rows.map((r) => r.id),
  );
  return {
    data: rows.map((r) => vendorToDto(r, bal.get(r.id))),
    meta: { page: q.page, pageSize: q.pageSize, total },
  };
}

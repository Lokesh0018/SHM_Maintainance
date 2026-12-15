import {
  Decimal,
  DEFAULT_REMINDER_DAYS,
  businessToday,
  daysBetween,
  reminderSettingsSchema,
  type AssetType,
  type CredentialSummaryDto,
  type DomainDto,
  type ExpiringAssetDto,
  type ExpiringReportDto,
  type HostingDto,
  type MaintenanceLogDto,
  type RenewalEventDto,
  type ServerDto,
  type SslDto,
  type WebsiteDto,
  type WebsitePortfolioDto,
  type WebsitePortfolioResponse,
  type WebsiteListQuery,
  type WebsiteSummaryDto,
  type credentialInputSchema,
  type domainInputSchema,
  type hostingInputSchema,
  type maintenanceLogInputSchema,
  type renewSchema,
  type serverInputSchema,
  type sslInputSchema,
  type websiteInputSchema,
} from '@businessos/shared';
import type { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import type { Env } from '../../config/env.js';
import { decryptString, encryptString } from '../../lib/crypto.js';
import type { Db, Tx } from '../../lib/db.js';
import { dateFromIso, isoFromDate } from '../../lib/dates.js';
import { Errors } from '../../lib/errors.js';
import type { RequestMeta } from '../../http/route.js';
import { recordAudit, toAuditJson } from '../audit/audit.service.js';

export interface Actor {
  userId: string;
  meta: RequestMeta;
}

/** A signed-in user, or a background job (no user, no request). */
export interface UserOrSystemActor {
  userId: string | null;
  meta: RequestMeta | null;
}

const today = () => businessToday();
const iso = (d: Date | null) => (d ? isoFromDate(d) : null);
const left = (d: Date | null) => (d ? daysBetween(today(), isoFromDate(d)) : null);
const money = (d: { toFixed(dp: number): string } | null) => (d ? d.toFixed(2) : null);
const dateOrNull = (v: string | null) => (v ? dateFromIso(v) : null);

// ── DTO mappers ─────────────────────────────────────────────────────────────

type DomainRow = Prisma.DomainGetPayload<object>;
type HostingRow = Prisma.HostingServiceGetPayload<object>;
type SslRow = Prisma.SslCertificateGetPayload<object>;
type ServerRow = Prisma.ServerGetPayload<{ include: { credentials: true } }>;

function base(r: {
  id: string;
  websiteId: string;
  status: 'ACTIVE' | 'CANCELLED';
  autoRenew: boolean;
  expiresOn: Date | null;
  notes: string | null;
  updatedAt: Date;
}) {
  return {
    id: r.id,
    websiteId: r.websiteId,
    status: r.status,
    autoRenew: r.autoRenew,
    expiresOn: iso(r.expiresOn),
    daysLeft: left(r.expiresOn),
    notes: r.notes,
    updatedAt: r.updatedAt.toISOString(),
  };
}
const domainDto = (r: DomainRow): DomainDto => ({
  ...base(r),
  name: r.name,
  registrar: r.registrar,
  dnsProvider: r.dnsProvider,
  registeredOn: iso(r.registeredOn),
  renewalCost: money(r.renewalCost),
});
const hostingDto = (r: HostingRow): HostingDto => ({
  ...base(r),
  provider: r.provider,
  plan: r.plan,
  startDate: iso(r.startDate),
  cost: money(r.cost),
  billingCycle: r.billingCycle,
});
const sslDto = (r: SslRow): SslDto => ({
  ...base(r),
  commonName: r.commonName,
  issuer: r.issuer,
  validFrom: iso(r.validFrom),
  domainId: r.domainId,
});
/** Credential summaries never include the secret, only whether one is stored. */
const credentialDto = (c: ServerRow['credentials'][number]): CredentialSummaryDto => ({
  id: c.id,
  label: c.label,
  username: c.username,
  vaultReference: c.vaultReference,
  hasStoredSecret: c.secretEncrypted !== null,
  createdAt: c.createdAt.toISOString(),
});
const serverDto = (r: ServerRow): ServerDto => ({
  ...base(r),
  name: r.name,
  provider: r.provider,
  environment: r.environment,
  hostIdentifier: r.hostIdentifier,
  region: r.region,
  plan: r.plan,
  cost: money(r.cost),
  billingCycle: r.billingCycle,
  credentials: r.credentials.map(credentialDto),
});
const hostingName = (h: { provider: string; plan: string | null }) =>
  h.plan ? `${h.provider} · ${h.plan}` : h.provider;

// ── Websites ─────────────────────────────────────────────────────────────────

async function assertClient(tx: Tx, clientId: string | null): Promise<void> {
  if (
    clientId &&
    !(await tx.client.findUnique({ where: { id: clientId }, select: { id: true } }))
  ) {
    throw Errors.validation([{ path: 'clientId', message: 'Client not found.' }]);
  }
}

export async function createWebsite(
  tx: Tx,
  input: z.output<typeof websiteInputSchema>,
  actor: Actor,
): Promise<string> {
  await assertClient(tx, input.clientId);
  const w = await tx.website.create({ data: input });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'infra.website_created',
      entityType: 'website',
      entityId: w.id,
      after: toAuditJson(input),
    },
    actor.meta,
  );
  return w.id;
}

export async function updateWebsite(
  tx: Tx,
  id: string,
  input: z.output<typeof websiteInputSchema>,
  actor: Actor,
): Promise<void> {
  const before = await tx.website.findUnique({ where: { id } });
  if (!before) throw Errors.notFound('Website');
  await assertClient(tx, input.clientId);
  await tx.website.update({ where: { id }, data: input });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'infra.website_updated',
      entityType: 'website',
      entityId: id,
      before: toAuditJson(before),
      after: toAuditJson(input),
    },
    actor.meta,
  );
}

function soonest(
  candidates: { type: AssetType; name: string; expiresOn: Date | null; status: string }[],
): WebsiteSummaryDto['nextExpiry'] {
  const active = candidates.filter(
    (c): c is typeof c & { expiresOn: Date } => c.expiresOn !== null && c.status === 'ACTIVE',
  );
  active.sort((a, b) => a.expiresOn.getTime() - b.expiresOn.getTime());
  const s = active[0];
  return s
    ? {
        type: s.type,
        name: s.name,
        expiresOn: isoFromDate(s.expiresOn),
        daysLeft: daysBetween(today(), isoFromDate(s.expiresOn)),
      }
    : null;
}

const websiteInclude = {
  client: { select: { id: true, name: true } },
  domains: true,
  hostingServices: true,
  sslCertificates: true,
  servers: { include: { credentials: true } },
} as const;
type WebsiteRow = Prisma.WebsiteGetPayload<{ include: typeof websiteInclude }>;

function nextExpiry(w: WebsiteRow) {
  return soonest([
    ...w.domains.map((d) => ({
      type: 'DOMAIN' as const,
      name: d.name,
      expiresOn: d.expiresOn,
      status: d.status,
    })),
    ...w.hostingServices.map((h) => ({
      type: 'HOSTING' as const,
      name: hostingName(h),
      expiresOn: h.expiresOn,
      status: h.status,
    })),
    ...w.sslCertificates.map((s) => ({
      type: 'SSL' as const,
      name: s.commonName,
      expiresOn: s.expiresOn,
      status: s.status,
    })),
    ...w.servers.map((s) => ({
      type: 'SERVER' as const,
      name: s.name,
      expiresOn: s.expiresOn,
      status: s.status,
    })),
  ]);
}

export async function listWebsites(db: Db, q: WebsiteListQuery) {
  const where: Prisma.WebsiteWhereInput = {
    ...(q.status ? { status: q.status } : { status: { not: 'ARCHIVED' } }),
    ...(q.clientId ? { clientId: q.clientId } : {}),
    ...(q.q
      ? {
          OR: [
            { name: { contains: q.q } },
            { primaryUrl: { contains: q.q } },
            { domains: { some: { name: { contains: q.q } } } },
            { client: { name: { contains: q.q } } },
          ],
        }
      : {}),
  };
  const [total, rows] = await Promise.all([
    db.website.count({ where }),
    db.website.findMany({
      where,
      include: websiteInclude,
      orderBy: { name: 'asc' },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
  ]);
  const data: WebsiteSummaryDto[] = rows.map((w) => ({
    id: w.id,
    name: w.name,
    primaryUrl: w.primaryUrl,
    environment: w.environment,
    status: w.status,
    techStack: w.techStack,
    client: w.client,
    counts: {
      domains: w.domains.length,
      hosting: w.hostingServices.length,
      ssl: w.sslCertificates.length,
      servers: w.servers.length,
    },
    nextExpiry: nextExpiry(w),
    updatedAt: w.updatedAt.toISOString(),
  }));
  return { data, meta: { page: q.page, pageSize: q.pageSize, total } };
}

/**
 * Every non-archived website with all of its domains, hosting, SSL certificates and servers, for the
 * Websites overview page. One query; server credentials are left out.
 */
async function portfolioWebsites(db: Db): Promise<WebsitePortfolioDto[]> {
  const rows = await db.website.findMany({
    where: { status: { not: 'ARCHIVED' } },
    include: {
      client: { select: { id: true, name: true } },
      domains: { orderBy: { name: 'asc' } },
      hostingServices: { orderBy: { expiresOn: 'asc' } },
      sslCertificates: { orderBy: { expiresOn: 'asc' } },
      servers: { orderBy: { name: 'asc' }, include: { credentials: true } },
    },
    orderBy: { name: 'asc' },
  });
  return rows.map((w) => ({
    id: w.id,
    name: w.name,
    primaryUrl: w.primaryUrl,
    environment: w.environment,
    status: w.status,
    techStack: w.techStack,
    client: w.client,
    nextExpiry: nextExpiry(w),
    domains: w.domains.map(domainDto),
    hosting: w.hostingServices.map(hostingDto),
    ssl: w.sslCertificates.map(sslDto),
    servers: w.servers.map((r) => {
      const { credentials: _omit, ...server } = serverDto(r);
      return server;
    }),
    annualCost: '0.00',
  }));
}

const YEARLY: Record<string, number | null> = {
  MONTHLY: 12,
  QUARTERLY: 4,
  ANNUAL: 1,
  BIENNIAL: 0.5,
  ONE_TIME: null,
  OTHER: null,
};

/** The overview page's data: every website with its assets, plus money and status totals. */
export async function websitePortfolio(db: Db): Promise<WebsitePortfolioResponse> {
  const websites = await portfolioWebsites(db);
  let annual = new Decimal(0);
  let dueCost = new Decimal(0);
  let dueCount = 0;
  let expired = 0;
  let manual = 0;
  const counts = { domains: 0, hosting: 0, ssl: 0, servers: 0 };
  const priced = (cost: string | null, perYear: number | null) => {
    if (cost === null || perYear === null) return new Decimal(0);
    return new Decimal(cost).times(perYear);
  };
  for (const w of websites) {
    let siteAnnual = new Decimal(0);
    const assets = [
      ...w.domains.map((d) => ({ ...d, price: d.renewalCost, perYear: 1 })),
      ...w.hosting.map((h) => ({ ...h, price: h.cost, perYear: YEARLY[h.billingCycle] ?? null })),
      ...w.ssl.map((c) => ({ ...c, price: null, perYear: null })),
      ...w.servers.map((v) => ({ ...v, price: v.cost, perYear: YEARLY[v.billingCycle] ?? null })),
    ].filter((a) => a.status === 'ACTIVE');
    counts.domains += w.domains.filter((d) => d.status === 'ACTIVE').length;
    counts.hosting += w.hosting.filter((h) => h.status === 'ACTIVE').length;
    counts.ssl += w.ssl.filter((c) => c.status === 'ACTIVE').length;
    counts.servers += w.servers.filter((v) => v.status === 'ACTIVE').length;
    for (const a of assets) {
      const yearly = priced(a.price, a.perYear);
      annual = annual.plus(yearly);
      siteAnnual = siteAnnual.plus(yearly);
      if (a.daysLeft !== null && a.daysLeft < 0) expired++;
      if (a.daysLeft !== null && a.daysLeft >= 0 && a.daysLeft <= 30) {
        dueCount++;
        if (a.price !== null) dueCost = dueCost.plus(a.price);
      }
      if (!a.autoRenew && a.expiresOn !== null) manual++;
    }
    w.annualCost = siteAnnual.toFixed(2);
  }
  return {
    websites,
    summary: {
      websites: websites.length,
      ...counts,
      annualCost: annual.toFixed(2),
      dueIn30Days: { count: dueCount, cost: dueCost.toFixed(2) },
      expired,
      manualRenewal: manual,
    },
  };
}

export async function getWebsite(db: Db, id: string): Promise<WebsiteDto> {
  const w = await db.website.findUnique({
    where: { id },
    include: {
      ...websiteInclude,
      domains: { orderBy: { name: 'asc' } },
      hostingServices: { orderBy: { expiresOn: 'asc' } },
      sslCertificates: { orderBy: { expiresOn: 'asc' } },
      servers: {
        orderBy: { name: 'asc' },
        include: { credentials: { orderBy: { createdAt: 'asc' } } },
      },
    },
  });
  if (!w) throw Errors.notFound('Website');
  const renewals = await db.renewalEvent.findMany({
    where: { websiteId: id },
    orderBy: { createdAt: 'desc' },
    take: 100,
    include: { createdBy: { select: { name: true } } },
  });
  return {
    id: w.id,
    name: w.name,
    primaryUrl: w.primaryUrl,
    environment: w.environment,
    status: w.status,
    techStack: w.techStack,
    client: w.client,
    notes: w.notes,
    nextExpiry: nextExpiry(w),
    domains: w.domains.map(domainDto),
    hosting: w.hostingServices.map(hostingDto),
    ssl: w.sslCertificates.map(sslDto),
    servers: w.servers.map(serverDto),
    renewals: renewals.map(renewalDto),
    createdAt: w.createdAt.toISOString(),
    updatedAt: w.updatedAt.toISOString(),
  };
}

function renewalDto(
  r: Prisma.RenewalEventGetPayload<{ include: { createdBy: { select: { name: true } } } }>,
): RenewalEventDto {
  return {
    id: r.id,
    assetType: r.assetType,
    assetId: r.assetId,
    assetName: r.assetName,
    previousExpiry: iso(r.previousExpiry),
    newExpiry: isoFromDate(r.newExpiry),
    renewedOn: isoFromDate(r.renewedOn),
    cost: money(r.cost),
    notes: r.notes,
    createdBy: r.createdBy?.name ?? null,
    createdAt: r.createdAt.toISOString(),
  };
}

// ── Assets (domains, hosting, SSL, servers) ─────────────────────────────────────

async function assertWebsite(tx: Tx, websiteId: string): Promise<void> {
  if (!(await tx.website.findUnique({ where: { id: websiteId }, select: { id: true } }))) {
    throw Errors.validation([{ path: 'websiteId', message: 'Website not found.' }]);
  }
}

type AssetInput =
  | { type: 'DOMAIN'; input: z.output<typeof domainInputSchema> }
  | { type: 'HOSTING'; input: z.output<typeof hostingInputSchema> }
  | { type: 'SSL'; input: z.output<typeof sslInputSchema> }
  | { type: 'SERVER'; input: z.output<typeof serverInputSchema> };

function assetData(a: AssetInput) {
  switch (a.type) {
    case 'DOMAIN': {
      const i = a.input;
      return {
        ...i,
        registeredOn: dateOrNull(i.registeredOn),
        expiresOn: dateFromIso(i.expiresOn),
      };
    }
    case 'HOSTING': {
      const i = a.input;
      return { ...i, startDate: dateOrNull(i.startDate), expiresOn: dateFromIso(i.expiresOn) };
    }
    case 'SSL': {
      const i = a.input;
      return { ...i, validFrom: dateOrNull(i.validFrom), expiresOn: dateFromIso(i.expiresOn) };
    }
    case 'SERVER': {
      const i = a.input;
      return { ...i, expiresOn: dateOrNull(i.expiresOn) };
    }
  }
}

async function assertSslDomain(tx: Tx, a: AssetInput): Promise<void> {
  if (a.type !== 'SSL' || !a.input.domainId) return;
  const d = await tx.domain.findUnique({ where: { id: a.input.domainId } });
  if (d?.websiteId !== a.input.websiteId)
    throw Errors.validation([
      { path: 'domainId', message: 'Choose a domain of the same website.' },
    ]);
}

export async function createAsset(tx: Tx, a: AssetInput, actor: Actor): Promise<string> {
  await assertWebsite(tx, a.input.websiteId);
  await assertSslDomain(tx, a);
  if (a.type === 'DOMAIN' && (await tx.domain.findUnique({ where: { name: a.input.name } }))) {
    throw Errors.validation([
      { path: 'name', message: 'This domain is already registered in BusinessOS.' },
    ]);
  }
  const data = assetData(a);
  const created =
    a.type === 'DOMAIN'
      ? await tx.domain.create({ data: data as Prisma.DomainUncheckedCreateInput })
      : a.type === 'HOSTING'
        ? await tx.hostingService.create({
            data: data as Prisma.HostingServiceUncheckedCreateInput,
          })
        : a.type === 'SSL'
          ? await tx.sslCertificate.create({
              data: data as Prisma.SslCertificateUncheckedCreateInput,
            })
          : await tx.server.create({ data: data as Prisma.ServerUncheckedCreateInput });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: `infra.${a.type.toLowerCase()}_created`,
      entityType: a.type.toLowerCase(),
      entityId: created.id,
      after: toAuditJson(a.input),
    },
    actor.meta,
  );
  return created.id;
}

export async function updateAsset(tx: Tx, id: string, a: AssetInput, actor: Actor): Promise<void> {
  await assertWebsite(tx, a.input.websiteId);
  await assertSslDomain(tx, a);
  const data = assetData(a);
  let before: unknown;
  switch (a.type) {
    case 'DOMAIN': {
      before = await tx.domain.findUnique({ where: { id } });
      if (!before) throw Errors.notFound('Domain');
      const dup = await tx.domain.findUnique({ where: { name: a.input.name } });
      if (dup && dup.id !== id)
        throw Errors.validation([
          { path: 'name', message: 'This domain is already registered in BusinessOS.' },
        ]);
      await tx.domain.update({ where: { id }, data: data as Prisma.DomainUncheckedUpdateInput });
      break;
    }
    case 'HOSTING':
      before = await tx.hostingService.findUnique({ where: { id } });
      if (!before) throw Errors.notFound('Hosting service');
      await tx.hostingService.update({
        where: { id },
        data: data as Prisma.HostingServiceUncheckedUpdateInput,
      });
      break;
    case 'SSL':
      before = await tx.sslCertificate.findUnique({ where: { id } });
      if (!before) throw Errors.notFound('SSL certificate');
      await tx.sslCertificate.update({
        where: { id },
        data: data as Prisma.SslCertificateUncheckedUpdateInput,
      });
      break;
    case 'SERVER':
      before = await tx.server.findUnique({ where: { id } });
      if (!before) throw Errors.notFound('Server');
      await tx.server.update({ where: { id }, data });
      break;
  }
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: `infra.${a.type.toLowerCase()}_updated`,
      entityType: a.type.toLowerCase(),
      entityId: id,
      before: toAuditJson(before),
      after: toAuditJson(a.input),
    },
    actor.meta,
  );
}

/** Row lock for a renewal (fixed table per type; the id is a bound parameter). */
async function lockAsset(tx: Tx, type: AssetType, id: string): Promise<void> {
  if (type === 'DOMAIN') await tx.$queryRaw`SELECT id FROM domains WHERE id = ${id} FOR UPDATE`;
  if (type === 'HOSTING')
    await tx.$queryRaw`SELECT id FROM hosting_services WHERE id = ${id} FOR UPDATE`;
  if (type === 'SSL')
    await tx.$queryRaw`SELECT id FROM ssl_certificates WHERE id = ${id} FOR UPDATE`;
  if (type === 'SERVER') await tx.$queryRaw`SELECT id FROM servers WHERE id = ${id} FOR UPDATE`;
}

async function loadAsset(
  tx: Tx,
  type: AssetType,
  id: string,
): Promise<{ name: string; websiteId: string; expiresOn: Date | null } | null> {
  switch (type) {
    case 'DOMAIN': {
      const d = await tx.domain.findUnique({ where: { id } });
      return d && { name: d.name, websiteId: d.websiteId, expiresOn: d.expiresOn };
    }
    case 'HOSTING': {
      const h = await tx.hostingService.findUnique({ where: { id } });
      return h && { name: hostingName(h), websiteId: h.websiteId, expiresOn: h.expiresOn };
    }
    case 'SSL': {
      const s = await tx.sslCertificate.findUnique({ where: { id } });
      return s && { name: s.commonName, websiteId: s.websiteId, expiresOn: s.expiresOn };
    }
    case 'SERVER': {
      const s = await tx.server.findUnique({ where: { id } });
      return s && { name: s.name, websiteId: s.websiteId, expiresOn: s.expiresOn };
    }
  }
}

/**
 * Records a renewal: moves the expiry forward, keeps the previous date in append-only history and
 * marks the old expiry's reminders as read (new reminders follow the new date).
 */
export async function renewAsset(
  tx: Tx,
  type: AssetType,
  id: string,
  input: z.output<typeof renewSchema>,
  actor: UserOrSystemActor,
): Promise<void> {
  await lockAsset(tx, type, id);
  const asset = await loadAsset(tx, type, id);
  if (!asset) throw Errors.notFound('Asset');
  const previous = iso(asset.expiresOn);
  if (previous && input.newExpiry <= previous) {
    throw Errors.validation([
      { path: 'newExpiry', message: `Must be after the current expiry (${previous}).` },
    ]);
  }
  const data = { expiresOn: dateFromIso(input.newExpiry), status: 'ACTIVE' as const };
  if (type === 'DOMAIN') await tx.domain.update({ where: { id }, data });
  if (type === 'HOSTING') await tx.hostingService.update({ where: { id }, data });
  if (type === 'SSL') await tx.sslCertificate.update({ where: { id }, data });
  if (type === 'SERVER') await tx.server.update({ where: { id }, data });
  await tx.renewalEvent.create({
    data: {
      assetType: type,
      assetId: id,
      websiteId: asset.websiteId,
      assetName: asset.name,
      previousExpiry: asset.expiresOn,
      newExpiry: dateFromIso(input.newExpiry),
      renewedOn: dateFromIso(input.renewedOn),
      cost: input.cost,
      notes: input.notes,
      createdById: actor.userId,
    },
  });
  await tx.notification.updateMany({
    where: { entityType: type, entityId: id, readAt: null },
    data: { readAt: new Date() },
  });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'infra.asset_renewed',
      entityType: type.toLowerCase(),
      entityId: id,
      metadata: toAuditJson({ previous, ...input }),
    },
    actor.meta,
  );
}

// ── Credentials ─────────────────────────────────────────────────────────────

const keyOf = (env: Env) => ({
  version: env.DATA_ENCRYPTION_KEY_VERSION,
  key: env.DATA_ENCRYPTION_KEY,
});

export async function addCredential(
  tx: Tx,
  env: Env,
  serverId: string,
  input: z.output<typeof credentialInputSchema>,
  actor: Actor,
): Promise<string> {
  if (!(await tx.server.findUnique({ where: { id: serverId }, select: { id: true } })))
    throw Errors.notFound('Server');
  const c = await tx.credentialRef.create({
    data: {
      serverId,
      label: input.label,
      username: input.username,
      vaultReference: input.vaultReference,
      secretEncrypted: input.secret === null ? null : encryptString(input.secret, keyOf(env)),
      createdById: actor.userId,
    },
  });
  // The audit record never contains the secret.
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'infra.credential_added',
      entityType: 'server',
      entityId: serverId,
      metadata: { credentialId: c.id, label: input.label, storedSecret: input.secret !== null },
    },
    actor.meta,
  );
  return c.id;
}

export async function deleteCredential(tx: Tx, id: string, actor: Actor): Promise<void> {
  const c = await tx.credentialRef.findUnique({ where: { id } });
  if (!c) throw Errors.notFound('Credential');
  await tx.credentialRef.delete({ where: { id } });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'infra.credential_deleted',
      entityType: 'server',
      entityId: c.serverId,
      metadata: { credentialId: id, label: c.label },
    },
    actor.meta,
  );
}

/** Decrypts a stored secret for display. Every call is audited (who, when, from where). */
export async function revealCredential(
  tx: Tx,
  env: Env,
  id: string,
  actor: Actor,
): Promise<{ secret: string }> {
  const c = await tx.credentialRef.findUnique({ where: { id } });
  if (!c) throw Errors.notFound('Credential');
  if (!c.secretEncrypted)
    throw Errors.businessRule(
      'No secret is stored for this credential; use the password-manager reference.',
    );
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'infra.credential_revealed',
      entityType: 'server',
      entityId: c.serverId,
      metadata: { credentialId: id, label: c.label },
    },
    actor.meta,
  );
  return { secret: decryptString(c.secretEncrypted, [keyOf(env)]) };
}

// ── Maintenance logs ─────────────────────────────────────────────────────────

const logInclude = { website: { select: { name: true } } } as const;
function logDto(
  l: Prisma.MaintenanceLogGetPayload<{ include: typeof logInclude }>,
): MaintenanceLogDto {
  return {
    id: l.id,
    websiteId: l.websiteId,
    websiteName: l.website.name,
    performedOn: isoFromDate(l.performedOn),
    category: l.category,
    summary: l.summary,
    details: l.details,
    durationMinutes: l.durationMinutes,
    performedBy: l.performedBy,
    createdAt: l.createdAt.toISOString(),
  };
}

export async function listMaintenanceLogs(
  db: Db,
  q: {
    page: number;
    pageSize: number;
    websiteId?: string | undefined;
    category?: string | undefined;
  },
) {
  const where: Prisma.MaintenanceLogWhereInput = {
    ...(q.websiteId ? { websiteId: q.websiteId } : {}),
    ...(q.category ? { category: q.category as MaintenanceLogDto['category'] } : {}),
  };
  const [total, rows] = await Promise.all([
    db.maintenanceLog.count({ where }),
    db.maintenanceLog.findMany({
      where,
      include: logInclude,
      orderBy: [{ performedOn: 'desc' }, { createdAt: 'desc' }],
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
  ]);
  return { data: rows.map(logDto), meta: { page: q.page, pageSize: q.pageSize, total } };
}

export async function saveMaintenanceLog(
  tx: Tx,
  id: string | null,
  input: z.output<typeof maintenanceLogInputSchema>,
  actor: Actor,
): Promise<string> {
  await assertWebsite(tx, input.websiteId);
  const data = { ...input, performedOn: dateFromIso(input.performedOn) };
  if (id) {
    const before = await tx.maintenanceLog.findUnique({ where: { id } });
    if (!before) throw Errors.notFound('Maintenance log');
    await tx.maintenanceLog.update({ where: { id }, data });
    await recordAudit(
      tx,
      {
        actorUserId: actor.userId,
        action: 'infra.maintenance_updated',
        entityType: 'maintenance_log',
        entityId: id,
        before: toAuditJson(before),
        after: toAuditJson(input),
      },
      actor.meta,
    );
    return id;
  }
  const created = await tx.maintenanceLog.create({ data: { ...data, createdById: actor.userId } });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'infra.maintenance_logged',
      entityType: 'maintenance_log',
      entityId: created.id,
      after: toAuditJson(input),
    },
    actor.meta,
  );
  return created.id;
}

export async function deleteMaintenanceLog(tx: Tx, id: string, actor: Actor): Promise<void> {
  const before = await tx.maintenanceLog.findUnique({ where: { id } });
  if (!before) throw Errors.notFound('Maintenance log');
  await tx.maintenanceLog.delete({ where: { id } });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'infra.maintenance_deleted',
      entityType: 'maintenance_log',
      entityId: id,
      before: toAuditJson(before),
    },
    actor.meta,
  );
}

// ── Expiry registry ──────────────────────────────────────────────────────────

/** Every asset expiring within `days` (and anything already expired), soonest first. */
export async function expiringAssets(
  db: Db,
  days: number,
  type: AssetType | undefined,
  includeCancelled: boolean,
): Promise<ExpiringReportDto> {
  const asOf = today();
  const limit = dateFromIso(
    new Date(Date.parse(`${asOf}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10),
  );
  const status = includeCancelled ? {} : { status: 'ACTIVE' as const };
  const site = {
    website: { select: { id: true, name: true, client: { select: { id: true, name: true } } } },
  } as const;
  const want = (t: AssetType) => !type || type === t;

  const [domains, hosting, ssl, servers] = await Promise.all([
    want('DOMAIN')
      ? db.domain.findMany({ where: { ...status, expiresOn: { lte: limit } }, include: site })
      : [],
    want('HOSTING')
      ? db.hostingService.findMany({
          where: { ...status, expiresOn: { lte: limit } },
          include: site,
        })
      : [],
    want('SSL')
      ? db.sslCertificate.findMany({
          where: { ...status, expiresOn: { lte: limit } },
          include: site,
        })
      : [],
    want('SERVER')
      ? db.server.findMany({
          where: { ...status, expiresOn: { lte: limit, not: null } },
          include: site,
        })
      : [],
  ]);

  const row = (
    t: AssetType,
    r: {
      id: string;
      expiresOn: Date | null;
      autoRenew: boolean;
      status: 'ACTIVE' | 'CANCELLED';
      website: { id: string; name: string; client: { id: string; name: string } | null };
    },
    name: string,
    detail: string | null,
    cost: string | null,
  ): ExpiringAssetDto => {
    const expiresOn = iso(r.expiresOn) ?? asOf;
    return {
      type: t,
      id: r.id,
      name,
      detail,
      expiresOn,
      daysLeft: daysBetween(asOf, expiresOn),
      autoRenew: r.autoRenew,
      status: r.status,
      cost,
      website: { id: r.website.id, name: r.website.name },
      client: r.website.client,
    };
  };
  const assets = [
    ...domains.map((d) => row('DOMAIN', d, d.name, d.registrar, money(d.renewalCost))),
    ...hosting.map((h) => row('HOSTING', h, hostingName(h), h.billingCycle, money(h.cost))),
    ...ssl.map((s) => row('SSL', s, s.commonName, s.issuer, null)),
    ...servers.map((s) => row('SERVER', s, s.name, s.provider, money(s.cost))),
  ].sort((a, b) => a.daysLeft - b.daysLeft || a.name.localeCompare(b.name));

  return {
    asOf,
    days,
    counts: {
      expired: assets.filter((a) => a.daysLeft < 0).length,
      within7: assets.filter((a) => a.daysLeft >= 0 && a.daysLeft <= 7).length,
      within30: assets.filter((a) => a.daysLeft >= 0 && a.daysLeft <= 30).length,
      within90: assets.filter((a) => a.daysLeft >= 0 && a.daysLeft <= 90).length,
    },
    assets,
  };
}

// ── Reminder settings ─────────────────────────────────────────────────────────

export const REMINDER_SETTING_KEY = 'infrastructure.reminderDays';

export async function reminderDays(db: Db | Tx): Promise<number[]> {
  const row = await db.systemSetting.findUnique({ where: { key: REMINDER_SETTING_KEY } });
  const parsed = reminderSettingsSchema.safeParse({ days: row?.value });
  return parsed.success ? [...parsed.data.days].sort((a, b) => b - a) : [...DEFAULT_REMINDER_DAYS];
}

export async function setReminderDays(tx: Tx, days: number[], actor: Actor): Promise<number[]> {
  const before = await reminderDays(tx);
  const sorted = [...days].sort((a, b) => b - a);
  await tx.systemSetting.upsert({
    where: { key: REMINDER_SETTING_KEY },
    create: { key: REMINDER_SETTING_KEY, value: sorted, updatedById: actor.userId },
    update: { value: sorted, updatedById: actor.userId },
  });
  await recordAudit(
    tx,
    {
      actorUserId: actor.userId,
      action: 'settings.reminder_days_updated',
      entityType: 'system_setting',
      entityId: REMINDER_SETTING_KEY,
      before,
      after: sorted,
    },
    actor.meta,
  );
  return sorted;
}

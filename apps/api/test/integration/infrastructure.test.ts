import { randomBytes } from 'node:crypto';
import { SUPER_ADMIN_ROLE, businessToday } from '@businessos/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../../src/lib/password.js';
import { runExpiryReminders } from '../../src/modules/infrastructure/reminders.job.js';
import { runSslRefresh } from '../../src/modules/infrastructure/ssl-refresh.job.js';
import { PASSWORD, createTestContext, createUser, signIn, type Session } from './helpers.js';

const { app, db } = createTestContext();
const USER = 'infra-tester@example.com';
let s: Session;
const TODAY = businessToday();
const plus = (days: number, from = TODAY) =>
  new Date(Date.parse(`${from}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const uid = () => randomBytes(4).toString('hex');
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

const api = {
  get: (p: string) => s.agent.get(`/api/v1${p}`),
  post: (p: string, body?: object) =>
    s.agent
      .post(`/api/v1${p}`)
      .set('X-CSRF-Token', s.csrf)
      .send(body ?? {}),
  put: (p: string, body: object) =>
    s.agent.put(`/api/v1${p}`).set('X-CSRF-Token', s.csrf).send(body),
  del: (p: string) => s.agent.delete(`/api/v1${p}`).set('X-CSRF-Token', s.csrf),
};

async function website(clientId: string | null = null) {
  const r = await api.post('/infrastructure/websites', {
    clientId: clientId ?? '',
    name: `Site ${uid()}`,
    primaryUrl: 'https://example.com',
    techStack: 'WordPress',
    environment: 'PRODUCTION',
    status: 'ACTIVE',
    notes: '',
  });
  expect(r.status).toBe(201);
  return r.body.data.id as string;
}
async function domain(
  websiteId: string,
  expiresOn: string,
  status: 'ACTIVE' | 'CANCELLED' = 'ACTIVE',
) {
  const name = `d${uid()}.example.com`;
  const r = await api.post('/infrastructure/domains', {
    websiteId,
    name,
    registrar: 'GoDaddy',
    dnsProvider: '',
    registeredOn: '',
    expiresOn,
    renewalCost: '899',
    autoRenew: false,
    status,
    notes: '',
  });
  expect(r.status).toBe(201);
  return { id: r.body.data.id as string, name };
}
const remindersFor = (entityId: string) =>
  db.notification.findMany({ where: { entityId }, orderBy: { createdAt: 'asc' } });

beforeAll(async () => {
  const existing = await db.user.findUnique({ where: { email: USER } });
  if (existing) {
    await db.user.update({
      where: { id: existing.id },
      data: {
        passwordHash: await hashPassword(PASSWORD),
        isActive: true,
        mustChangePassword: false,
      },
    });
    await db.loginAttempt.deleteMany({ where: { email: USER } });
    const role = await db.role.findUniqueOrThrow({ where: { key: SUPER_ADMIN_ROLE } });
    await db.userRole.upsert({
      where: { userId_roleId: { userId: existing.id, roleId: role.id } },
      create: { userId: existing.id, roleId: role.id },
      update: {},
    });
  } else {
    await createUser(db, { email: USER });
  }
  s = await signIn(app, USER);
  await api.put('/infrastructure/reminder-settings', { days: [30, 15, 7, 3] });
});
afterAll(async () => {
  await db.$disconnect();
});

describe('websites and assets', () => {
  it('holds several domains, hosting, SSL and servers per website, linked to a client', async () => {
    const client = await api.post('/clients', {
      name: `Client ${uid()}`,
      clientType: 'BUSINESS',
      contactName: '',
      email: '',
      phone: '',
      gstin: '',
      pan: '',
      addressLine1: '',
      addressLine2: '',
      city: '',
      state: '',
      stateCode: '',
      postalCode: '',
      notes: '',
    });
    const w = await website(client.body.data.id as string);
    const d1 = await domain(w, plus(200));
    await domain(w, plus(120));
    expect(
      (
        await api.post('/infrastructure/hosting', {
          websiteId: w,
          provider: 'Hostinger',
          plan: 'Business',
          startDate: '',
          expiresOn: plus(90),
          cost: '3999',
          billingCycle: 'ANNUAL',
          autoRenew: true,
          status: 'ACTIVE',
          notes: '',
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await api.post('/infrastructure/ssl-certificates', {
          websiteId: w,
          domainId: d1.id,
          commonName: d1.name,
          issuer: "Let's Encrypt",
          validFrom: TODAY,
          expiresOn: plus(60),
          autoRenew: true,
          status: 'ACTIVE',
          notes: '',
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await api.post('/infrastructure/servers', {
          websiteId: w,
          name: 'web-1',
          provider: 'Hostinger VPS',
          environment: 'PRODUCTION',
          hostIdentifier: 'srv1.example.com',
          region: 'Mumbai',
          plan: 'KVM 2',
          expiresOn: '',
          cost: '',
          billingCycle: 'MONTHLY',
          autoRenew: false,
          status: 'ACTIVE',
          notes: '',
        })
      ).status,
    ).toBe(201);

    const site = (await api.get(`/infrastructure/websites/${w}`)).body.data;
    expect(site.client.id).toBe(client.body.data.id);
    expect([
      site.domains.length,
      site.hosting.length,
      site.ssl.length,
      site.servers.length,
    ]).toEqual([2, 1, 1, 1]);
    expect(site.nextExpiry).toMatchObject({ type: 'SSL', daysLeft: 60 });
  });

  it('rejects duplicate and malformed domains, and SSL bound to another website', async () => {
    const w1 = await website();
    const w2 = await website();
    const d = await domain(w1, plus(100));
    const dup = await api.post('/infrastructure/domains', {
      websiteId: w2,
      name: d.name.toUpperCase(),
      registrar: '',
      dnsProvider: '',
      registeredOn: '',
      expiresOn: plus(100),
      renewalCost: '',
      autoRenew: false,
      status: 'ACTIVE',
      notes: '',
    });
    expect(dup.status).toBe(400);
    const bad = await api.post('/infrastructure/domains', {
      websiteId: w1,
      name: 'https://nope',
      registrar: '',
      dnsProvider: '',
      registeredOn: '',
      expiresOn: plus(100),
      renewalCost: '',
      autoRenew: false,
      status: 'ACTIVE',
      notes: '',
    });
    expect(bad.status).toBe(400);
    const ssl = await api.post('/infrastructure/ssl-certificates', {
      websiteId: w2,
      domainId: d.id,
      commonName: d.name,
      issuer: '',
      validFrom: '',
      expiresOn: plus(50),
      autoRenew: false,
      status: 'ACTIVE',
      notes: '',
    });
    expect(ssl.status).toBe(400);
  });
});

describe('expiry reminders', () => {
  it('raises exactly one reminder per window, a fresh one as each window is reached, and nothing for cancelled or distant assets', async () => {
    const w = await website();
    const d10 = await domain(w, plus(10));
    const d2 = await domain(w, plus(2));
    const expired = await domain(w, plus(-1));
    const far = await domain(w, plus(60));
    const cancelled = await domain(w, plus(5), 'CANCELLED');

    const first = await runExpiryReminders(db, TODAY);
    expect(first.created).toBeGreaterThanOrEqual(3);
    expect((await remindersFor(d10.id)).map((n) => n.dedupeKey)).toEqual([
      `expiry:DOMAIN:${d10.id}:${plus(10)}:w15`,
    ]);
    expect((await remindersFor(d2.id))[0]?.severity).toBe('CRITICAL');
    expect((await remindersFor(expired.id))[0]?.type).toBe('ASSET_EXPIRED');
    expect(await remindersFor(far.id)).toHaveLength(0);
    expect(await remindersFor(cancelled.id)).toHaveLength(0);

    // Re-running (retries, hourly schedule) never duplicates.
    await runExpiryReminders(db, TODAY);
    await runExpiryReminders(db, TODAY);
    expect(await remindersFor(d10.id)).toHaveLength(1);

    // Four days later the 10-day domain has 6 days left: the 7-day window fires once.
    await runExpiryReminders(db, plus(4));
    await runExpiryReminders(db, plus(4));
    expect((await remindersFor(d10.id)).map((n) => n.dedupeKey.split(':').pop())).toEqual([
      'w15',
      'w7',
    ]);
  });

  it('honours configured windows', async () => {
    await api.put('/infrastructure/reminder-settings', { days: [45] });
    try {
      const w = await website();
      const d = await domain(w, plus(40));
      await runExpiryReminders(db, TODAY);
      expect((await remindersFor(d.id)).map((n) => n.dedupeKey.endsWith(':w45'))).toEqual([true]);
    } finally {
      await api.put('/infrastructure/reminder-settings', { days: [30, 15, 7, 3] });
    }
    expect((await api.get('/infrastructure/reminder-settings')).body.data.days).toEqual([
      30, 15, 7, 3,
    ]);
  });

  it('records job runs through the manual trigger', async () => {
    const r = await api.post('/infrastructure/reminders/run');
    expect(r.status).toBe(200);
    expect(r.body.data.windows).toEqual([30, 15, 7, 3]);
    const jobs = (await api.get('/system/jobs')).body.data as {
      jobName: string;
      status: string;
      trigger?: string;
    }[];
    expect(jobs[0]).toMatchObject({
      jobName: 'infrastructure.expiry_reminders',
      status: 'SUCCEEDED',
    });
  });
});

describe('renewals', () => {
  it('moves the expiry forward, keeps append-only history and clears old reminders', async () => {
    const w = await website();
    const d = await domain(w, plus(5));
    await runExpiryReminders(db, TODAY);
    expect((await remindersFor(d.id)).every((n) => n.readAt === null)).toBe(true);

    const early = await api.post(`/infrastructure/assets/DOMAIN/${d.id}/renew`, {
      renewedOn: TODAY,
      newExpiry: plus(3),
      cost: '',
      notes: '',
    });
    expect(early.status).toBe(400);
    const ok = await api.post(`/infrastructure/assets/DOMAIN/${d.id}/renew`, {
      renewedOn: TODAY,
      newExpiry: plus(370),
      cost: '899',
      notes: '1 year',
    });
    expect(ok.status).toBe(204);

    const site = (await api.get(`/infrastructure/websites/${w}`)).body.data;
    expect(site.domains[0].expiresOn).toBe(plus(370));
    expect(site.renewals[0]).toMatchObject({
      assetType: 'DOMAIN',
      previousExpiry: plus(5),
      newExpiry: plus(370),
      cost: '899.00',
    });
    expect((await remindersFor(d.id)).every((n) => n.readAt !== null)).toBe(true);

    const ev = await db.renewalEvent.findFirstOrThrow({ where: { assetId: d.id } });
    await expect(
      db.$executeRaw`UPDATE renewal_events SET cost = 1 WHERE id = ${ev.id}`,
    ).rejects.toThrow(/LEDGER_IMMUTABLE/);
    await expect(db.$executeRaw`DELETE FROM renewal_events WHERE id = ${ev.id}`).rejects.toThrow(
      /LEDGER_IMMUTABLE/,
    );
  });
});

describe('credentials', () => {
  it('stores secrets encrypted, never lists them, and audits every reveal', async () => {
    const w = await website();
    const srv = await api.post('/infrastructure/servers', {
      websiteId: w,
      name: 'db-1',
      provider: 'AWS',
      environment: 'PRODUCTION',
      hostIdentifier: '',
      region: '',
      plan: '',
      expiresOn: '',
      cost: '',
      billingCycle: 'MONTHLY',
      autoRenew: false,
      status: 'ACTIVE',
      notes: '',
    });
    const serverId = srv.body.data.id as string;
    const secret = `S3cret-${uid()}`;
    const c = await api.post(`/infrastructure/servers/${serverId}/credentials`, {
      label: 'root',
      username: 'root',
      vaultReference: '',
      secret,
    });
    expect(c.status).toBe(201);
    const noRef = await api.post(`/infrastructure/servers/${serverId}/credentials`, {
      label: 'x',
      username: '',
      vaultReference: '',
      secret: '',
    });
    expect(noRef.status).toBe(400);

    const row = await db.credentialRef.findUniqueOrThrow({
      where: { id: c.body.data.id as string },
    });
    expect(row.secretEncrypted).not.toContain(secret);
    const site = await api.get(`/infrastructure/websites/${w}`);
    expect(JSON.stringify(site.body)).not.toContain(secret);
    expect(site.body.data.servers[0].credentials[0]).toMatchObject({
      label: 'root',
      hasStoredSecret: true,
    });
    const audits = await db.auditLog.findMany({ where: { entityId: serverId } });
    expect(JSON.stringify(audits)).not.toContain(secret);

    const reveal = await api.post(`/infrastructure/credentials/${c.body.data.id as string}/reveal`);
    expect(reveal.body.data.secret).toBe(secret);
    expect(
      await db.auditLog.count({
        where: { action: 'infra.credential_revealed', entityId: serverId },
      }),
    ).toBe(1);

    // A user with infrastructure access but without the reveal permission is refused.
    const email = `infra-ro-${uid()}@example.com`;
    const user = await createUser(db, { email, superAdmin: false });
    const role = await db.role.create({ data: { key: `INFRA_RO_${uid()}`, name: 'Infra read' } });
    await db.rolePermission.create({ data: { roleId: role.id, permissionKey: 'infra:read' } });
    await db.userRole.create({ data: { userId: user.id, roleId: role.id } });
    const ro = await signIn(app, email);
    expect((await ro.agent.get(`/api/v1/infrastructure/websites/${w}`)).status).toBe(200);
    const denied = await ro.agent
      .post(`/api/v1/infrastructure/credentials/${c.body.data.id as string}/reveal`)
      .set('X-CSRF-Token', ro.csrf);
    expect(denied.status).toBe(403);
  });
});

describe('maintenance logs and expiry registry', () => {
  it('logs, edits and deletes maintenance work', async () => {
    const w = await website();
    const body = {
      websiteId: w,
      performedOn: TODAY,
      category: 'UPDATE',
      summary: 'Core and plugin updates',
      details: '',
      durationMinutes: 45,
      performedBy: 'Lokesh',
    };
    const c = await api.post('/infrastructure/maintenance-logs', body);
    expect(c.status).toBe(201);
    expect(
      (
        await api.put(`/infrastructure/maintenance-logs/${c.body.data.id as string}`, {
          ...body,
          summary: 'Updates + backup',
        })
      ).status,
    ).toBe(204);
    const list = (await api.get(`/infrastructure/maintenance-logs?websiteId=${w}`)).body;
    expect(list.data[0].summary).toBe('Updates + backup');
    expect(
      (await api.del(`/infrastructure/maintenance-logs/${c.body.data.id as string}`)).status,
    ).toBe(204);
  });

  it('lists expiring and expired assets soonest first with counts', async () => {
    const w = await website();
    const exp = await domain(w, plus(-3));
    await domain(w, plus(6));
    const r = (await api.get('/infrastructure/expiring?days=30')).body.data;
    const days = (r.assets as { daysLeft: number }[]).map((a) => a.daysLeft);
    expect(days).toEqual([...days].sort((a, b) => a - b));
    expect((r.assets as { id: string }[]).some((a) => a.id === exp.id)).toBe(true);
    expect(r.counts.expired).toBeGreaterThanOrEqual(1);
    expect(r.counts.within7).toBeGreaterThanOrEqual(1);
  });
});

describe('attachments', () => {
  it('verifies type from content, sanitises names, streams downloads safely, and soft-deletes', async () => {
    const w = await website();
    const up = await s.agent
      .post('/api/v1/attachments')
      .set('X-CSRF-Token', s.csrf)
      .field('entityType', 'website')
      .field('entityId', w)
      .attach('file', PNG, '../../etc/evil name.png');
    expect(up.status).toBe(201);
    expect(up.body.data).toMatchObject({
      mimeType: 'image/png',
      fileName: 'evil name.png',
      sizeBytes: PNG.length,
    });
    const id = up.body.data.id as string;

    const dl = await s.agent
      .get(`/api/v1/attachments/${id}/download`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(dl.status).toBe(200);
    expect(Buffer.compare(dl.body as Buffer, PNG)).toBe(0);
    expect(dl.headers['content-disposition']).toMatch(/^attachment;/);
    expect(dl.headers['x-content-type-options']).toBe('nosniff');

    const gif = await s.agent
      .post('/api/v1/attachments')
      .set('X-CSRF-Token', s.csrf)
      .field('entityType', 'website')
      .field('entityId', w)
      .attach('file', Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;'), 'x.gif');
    expect(gif.status).toBe(415);
    const disguised = await s.agent
      .post('/api/v1/attachments')
      .set('X-CSRF-Token', s.csrf)
      .field('entityType', 'website')
      .field('entityId', w)
      .attach('file', Buffer.from('just text'), 'photo.png');
    expect(disguised.status).toBe(400);
    const csv = await s.agent
      .post('/api/v1/attachments')
      .set('X-CSRF-Token', s.csrf)
      .field('entityType', 'website')
      .field('entityId', w)
      .attach('file', Buffer.from('a,b\n1,2\n'), 'renewals.csv');
    expect(csv.body.data.mimeType).toBe('text/csv');
    const big = await s.agent
      .post('/api/v1/attachments')
      .set('X-CSRF-Token', s.csrf)
      .field('entityType', 'website')
      .field('entityId', w)
      .attach('file', Buffer.alloc(15 * 1024 * 1024 + 1, 1), 'big.pdf');
    expect(big.status).toBe(413);
    const noCsrf = await s.agent
      .post('/api/v1/attachments')
      .field('entityType', 'website')
      .field('entityId', w)
      .attach('file', PNG, 'a.png');
    expect(noCsrf.status).toBe(403);

    expect((await api.get(`/attachments?entityType=website&entityId=${w}`)).body.data).toHaveLength(
      2,
    );
    expect((await api.del(`/attachments/${id}`)).status).toBe(204);
    expect((await s.agent.get(`/api/v1/attachments/${id}/download`)).status).toBe(404);
    expect((await api.get(`/attachments?entityType=website&entityId=${w}`)).body.data).toHaveLength(
      1,
    );
  });

  it('enforces the owning module permission', async () => {
    const w = await website();
    const email = `noperm-${uid()}@example.com`;
    await createUser(db, { email, superAdmin: false });
    const other = await signIn(app, email);
    expect(
      (await other.agent.get(`/api/v1/attachments?entityType=website&entityId=${w}`)).status,
    ).toBe(403);
    const up = await other.agent
      .post('/api/v1/attachments')
      .set('X-CSRF-Token', other.csrf)
      .field('entityType', 'website')
      .field('entityId', w)
      .attach('file', PNG, 'a.png');
    expect(up.status).toBe(403);
  });
});

describe('notifications', () => {
  it('counts unread and marks read', async () => {
    const w = await website();
    await domain(w, plus(1));
    await runExpiryReminders(db, TODAY);
    const count = (await api.get('/notifications/unread-count')).body.data.count as number;
    expect(count).toBeGreaterThan(0);
    const list = (await api.get('/notifications?unread=true&pageSize=1')).body;
    expect((await api.post(`/notifications/${list.data[0].id as string}/read`)).status).toBe(204);
    expect((await api.get('/notifications/unread-count')).body.data.count).toBe(count - 1);
    await api.post('/notifications/read-all');
    expect((await api.get('/notifications/unread-count')).body.data.count).toBe(0);
  });
});

describe('SSL auto-refresh', () => {
  async function ssl(commonName: string, expiresOn: string, autoRenew = true) {
    const site = await website();
    const r = await api.post('/infrastructure/ssl-certificates', {
      websiteId: site,
      domainId: '',
      commonName,
      issuer: "Let's Encrypt",
      validFrom: plus(-80),
      expiresOn,
      autoRenew,
      status: 'ACTIVE',
      notes: '',
    });
    expect(r.status).toBe(201);
    return r.body.data.id as string;
  }

  it('records a renewal from the live certificate, once, and ignores untrusted or wrong ones', async () => {
    const tag = uid();
    const renewed = `renewed-${tag}.example.com`;
    const same = `same-${tag}.example.com`;
    const untrusted = `untrusted-${tag}.example.com`;
    const wrongName = `wrong-${tag}.example.com`;
    const manual = `manual-${tag}.example.com`;
    const ids = {
      renewed: await ssl(renewed, plus(10)),
      same: await ssl(same, plus(60)),
      untrusted: await ssl(untrusted, plus(10)),
      wrongName: await ssl(wrongName, plus(10)),
      manual: await ssl(manual, plus(10), false),
    };
    // A reminder for the old expiry, which the renewal should mark as read.
    await runExpiryReminders(db, TODAY);
    expect((await remindersFor(ids.renewed)).some((n) => n.readAt === null)).toBe(true);

    const day = (iso: string) => new Date(`${iso}T06:00:00Z`);
    const fetched: string[] = [];
    const lookup = (host: string) => {
      fetched.push(host);
      if (host === renewed)
        return {
          validFrom: day(plus(-1)),
          validTo: day(plus(89)),
          names: [renewed, `www.${renewed}`],
          trusted: true,
          trustError: null,
        };
      if (host === same)
        return {
          validFrom: day(plus(-30)),
          validTo: day(plus(60)),
          names: [same],
          trusted: true,
          trustError: null,
        };
      if (host === untrusted)
        return {
          validFrom: day(plus(-1)),
          validTo: day(plus(89)),
          names: [untrusted],
          trusted: false,
          trustError: 'SELF_SIGNED',
        };
      if (host === wrongName)
        return {
          validFrom: day(plus(-1)),
          validTo: day(plus(89)),
          names: ['other.example.com'],
          trusted: true,
          trustError: null,
        };
      throw new Error('not part of this test');
    };
    // Like the real fetcher: a promise that rejects for unknown hosts.
    const fetcher = (host: string) =>
      new Promise<ReturnType<typeof lookup>>((ok) => ok(lookup(host)));

    const first = await runSslRefresh(db, fetcher);
    expect(fetched).not.toContain(manual); // auto-renew off: never checked
    expect(first.updated).toContainEqual({
      commonName: renewed,
      previous: plus(10),
      newExpiry: plus(89),
    });
    expect(first.failed.find((f) => f.commonName === untrusted)?.error).toMatch(/not trusted/);
    expect(first.failed.find((f) => f.commonName === wrongName)?.error).toMatch(/does not cover/);

    const after = await db.sslCertificate.findUniqueOrThrow({ where: { id: ids.renewed } });
    expect(after.expiresOn.toISOString().slice(0, 10)).toBe(plus(89));
    for (const id of [ids.same, ids.untrusted, ids.wrongName, ids.manual]) {
      const c = await db.sslCertificate.findUniqueOrThrow({ where: { id } });
      expect(c.expiresOn.toISOString().slice(0, 10)).not.toBe(plus(89));
    }
    const history = await db.renewalEvent.findMany({ where: { assetId: ids.renewed } });
    expect(history).toHaveLength(1);
    expect(history[0]?.renewedOn.toISOString().slice(0, 10)).toBe(plus(-1));
    expect(history[0]?.createdById).toBeNull();
    expect((await remindersFor(ids.renewed)).every((n) => n.readAt !== null)).toBe(true);
    const audit = await db.auditLog.findFirst({
      where: { entityId: ids.renewed, action: 'infra.asset_renewed' },
    });
    expect(audit?.actorUserId).toBeNull();

    // Running again changes nothing.
    const second = await runSslRefresh(db, fetcher);
    expect(second.updated.find((u) => u.commonName === renewed)).toBeUndefined();
    expect(await db.renewalEvent.count({ where: { assetId: ids.renewed } })).toBe(1);
  });
});

describe('websites overview (portfolio)', () => {
  it('lists every asset with yearly cost per website and never includes credentials', async () => {
    const w = await website();
    const d = await domain(w, plus(20)); // ₹899 / year, due within 30 days
    await api.post('/infrastructure/hosting', {
      websiteId: w,
      provider: 'Hostinger',
      plan: 'Business',
      startDate: '',
      expiresOn: plus(200),
      cost: '500',
      billingCycle: 'MONTHLY', // ₹6,000 / year
      autoRenew: true,
      status: 'ACTIVE',
      notes: '',
    });
    const srv = await api.post('/infrastructure/servers', {
      websiteId: w,
      name: `vps-${uid()}`,
      provider: 'Hostinger',
      environment: 'PRODUCTION',
      hostIdentifier: '',
      region: '',
      plan: 'KVM 2',
      expiresOn: '',
      cost: '1000',
      billingCycle: 'ONE_TIME', // not a running cost
      autoRenew: false,
      status: 'ACTIVE',
      notes: '',
    });
    await api.post(`/infrastructure/servers/${srv.body.data.id as string}/credentials`, {
      label: 'root',
      username: 'root',
      vaultReference: '',
      secret: `S3cret-${uid()}`,
    });

    const r = await api.get('/infrastructure/portfolio');
    expect(r.status).toBe(200);
    const site = (
      r.body.data.websites as { id: string; annualCost: string; servers: object[] }[]
    ).find((x) => x.id === w);
    expect(site?.annualCost).toBe('6899.00');
    expect(site?.servers[0]).not.toHaveProperty('credentials');
    expect(JSON.stringify(r.body)).not.toContain('S3cret-');
    const domains = (site as unknown as { domains: { name: string; daysLeft: number }[] }).domains;
    expect(domains[0]).toMatchObject({ name: d.name, daysLeft: 20 });
    expect(r.body.data.summary.dueIn30Days.count).toBeGreaterThanOrEqual(1);
    expect(Number(r.body.data.summary.annualCost)).toBeGreaterThanOrEqual(6899);
  });
});

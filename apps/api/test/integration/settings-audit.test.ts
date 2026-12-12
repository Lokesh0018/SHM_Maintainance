import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createTestContext, createUser, resetData, signIn } from './helpers.js';

const { app, db } = createTestContext();

beforeEach(async () => {
  await resetData(db);
  await createUser(db);
});
afterAll(async () => {
  await db.$disconnect();
});

const validProfile = {
  legalName: 'SHM Technologies',
  displayName: 'SHM',
  gstin: '',
  pan: '',
  email: 'accounts@example.com',
  phone: '',
  addressLine1: '',
  addressLine2: '',
  city: 'Hyderabad',
  state: 'Telangana',
  stateCode: '36',
  postalCode: '500001',
};

describe('company settings', () => {
  it('reads and updates the profile with an audit record of before and after', async () => {
    const { agent, csrf } = await signIn(app);
    const get = await agent.get('/api/v1/settings/company');
    expect(get.status).toBe(200);
    expect(get.body.data.baseCurrency).toBe('INR');

    const put = await agent
      .put('/api/v1/settings/company')
      .set('X-CSRF-Token', csrf)
      .send(validProfile);
    expect(put.status).toBe(200);
    expect(put.body.data.displayName).toBe('SHM');
    expect(put.body.data.gstin).toBeNull();

    const audit = await db.auditLog.findFirstOrThrow({
      where: { action: 'settings.company_updated' },
    });
    expect((audit.before as { displayName: string }).displayName).toBe('SHM Technologies');
    expect((audit.after as { displayName: string }).displayName).toBe('SHM');
  });

  it('validates GSTIN and PIN code', async () => {
    const { agent, csrf } = await signIn(app);
    const res = await agent
      .put('/api/v1/settings/company')
      .set('X-CSRF-Token', csrf)
      .send({ ...validProfile, gstin: '12345', postalCode: '12' });
    expect(res.status).toBe(400);
    const paths = (res.body.error.details as { path: string }[]).map((d) => d.path).sort();
    expect(paths).toEqual(['gstin', 'postalCode']);
  });
});

describe('audit log', () => {
  it('lists entries newest first with pagination', async () => {
    const { agent } = await signIn(app);
    await signIn(app);
    const res = await agent.get('/api/v1/audit-logs?pageSize=1');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.meta.total).toBeGreaterThanOrEqual(2);
    expect(res.body.data[0].actor.email).toBe('admin@example.com');
  });
});

describe('health', () => {
  it('reports ready when the database is reachable', async () => {
    const res = await request(app).get('/api/v1/ready');
    expect(res.status).toBe(200);
    expect(res.body.data.database).toBe('ok');
  });

  it('reports detailed status to administrators', async () => {
    const { agent } = await signIn(app);
    const res = await agent.get('/api/v1/system/status');
    expect(res.status).toBe(200);
    expect(res.body.data.database.status).toBe('ok');
    expect(res.body.data.financialYear).toMatch(/^\d{4}-\d{2}$/);
  });
});

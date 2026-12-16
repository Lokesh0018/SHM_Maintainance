import type { WebsitePortfolioDto } from '@businessos/shared';
import { describe, expect, it } from 'vitest';
import { buildFamilies, rootOf } from './websites-overview-page';

let n = 0;
function site(
  url: string,
  domains: string[] = [],
  client = 'SHM Technologies',
): WebsitePortfolioDto {
  n += 1;
  return {
    id: `w${String(n)}`,
    name: url,
    primaryUrl: url,
    environment: 'PRODUCTION',
    status: 'ACTIVE',
    techStack: null,
    client: { id: client, name: client },
    nextExpiry: null,
    domains: domains.map((d, i) => ({
      id: `d${String(n)}-${String(i)}`,
      websiteId: `w${String(n)}`,
      status: 'ACTIVE',
      autoRenew: false,
      expiresOn: '2027-07-08',
      daysLeft: 200,
      notes: null,
      updatedAt: '2026-12-16T00:00:00Z',
      name: d,
      registrar: 'Hostinger',
      dnsProvider: 'Hostinger',
      registeredOn: null,
      renewalCost: '1516.44',
    })),
    hosting: [],
    ssl: [],
    servers: [],
    annualCost: domains.length ? '1516.44' : '0.00',
  };
}

describe('rootOf', () => {
  it('finds the registrable root', () => {
    expect(rootOf('admin.shmtechnologies.com')).toBe('shmtechnologies.com');
    expect(rootOf('www.sabsn.com')).toBe('sabsn.com');
    expect(rootOf('shop.example.co.in')).toBe('example.co.in');
    expect(rootOf('rtechh.in')).toBe('rtechh.in');
  });
});

describe('buildFamilies', () => {
  it('groups subdomains under their registered domain and keeps other domains apart', () => {
    const families = buildFamilies([
      site('https://shmtechnologies.com/', ['shmtechnologies.com']),
      site('https://admin.shmtechnologies.com/'),
      site('https://hrms.shmtechnologies.com/'),
      site('https://sabsn.com/', ['sabsn.com'], 'SABSN'),
      site('https://founder.sabsn.com/', [], 'SABSN'),
      site('https://rtechh.com/', ['rtechh.com'], 'RS Associates'),
      site('https://rtechh.in/', ['rtechh.in'], 'RS Associates'),
      site('https://shop.example.co.in/'),
    ]);
    const byRoot = Object.fromEntries(families.map((f) => [f.root, f]));
    expect(Object.keys(byRoot).sort()).toEqual([
      'example.co.in',
      'rtechh.com',
      'rtechh.in',
      'sabsn.com',
      'shmtechnologies.com',
    ]);
    const shm = byRoot['shmtechnologies.com'];
    expect(shm?.main?.primaryUrl).toBe('https://shmtechnologies.com/');
    expect(shm?.subs.map((w) => w.primaryUrl)).toEqual([
      'https://admin.shmtechnologies.com/',
      'https://hrms.shmtechnologies.com/',
    ]);
    expect(shm?.domains.map((d) => d.name)).toEqual(['shmtechnologies.com']);
    expect(byRoot['sabsn.com']?.subs).toHaveLength(1);
    expect(byRoot['sabsn.com']?.clients.map((c) => c.name)).toEqual(['SABSN']);
    expect(byRoot['example.co.in']?.main).toBeNull();
    expect(byRoot['example.co.in']?.subs).toHaveLength(1);
    expect(byRoot['rtechh.com']?.annualPaise).toBe(151644);
  });

  it('puts a domain in its own family even when recorded on another site', () => {
    const families = buildFamilies([site('https://example.com/', ['parked-brand.in'])]);
    const parked = families.find((f) => f.root === 'parked-brand.in');
    expect(parked?.domains.map((d) => d.name)).toEqual(['parked-brand.in']);
    expect(parked?.sites).toHaveLength(0);
    expect(parked?.rows.map((r) => r.name)).toEqual(['parked-brand.in']);
    expect(families.find((f) => f.root === 'example.com')?.domains).toHaveLength(0);
  });
});

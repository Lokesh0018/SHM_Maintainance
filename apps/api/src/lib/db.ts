import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from '../generated/prisma/client.js';

export type Db = PrismaClient;

/** Interactive-transaction client type. */
export type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

export function parseMysqlUrl(url: string) {
  const u = new URL(url);
  if (u.protocol !== 'mysql:') throw new Error('DATABASE_URL must use the mysql:// scheme');
  const database = decodeURIComponent(u.pathname.replace(/^\//, ''));
  if (!database) throw new Error('DATABASE_URL must include a database name');
  return {
    host: u.hostname,
    port: u.port ? Number(u.port) : 3306,
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database,
  };
}

export function createDb(databaseUrl: string, poolSize = 10): PrismaClient {
  const conn = parseMysqlUrl(databaseUrl);
  const adapter = new PrismaMariaDb({
    ...conn,
    connectionLimit: poolSize,
    connectTimeout: 5_000,
    acquireTimeout: 10_000,
    // Store and read DATETIME values as UTC (ARCHITECTURE.md §4.2).
    timezone: '+00:00',
    // MySQL 8 default auth (caching_sha2_password) over a non-TLS local connection.
    allowPublicKeyRetrieval: true,
  });
  return new PrismaClient({ adapter });
}

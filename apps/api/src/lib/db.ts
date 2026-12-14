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

export const STRICT_SQL_MODE =
  'STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION';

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
    // Per-connection guarantees that must not depend on server defaults (shared hosting runs
    // MariaDB without strict mode and in the system time zone):
    // - strict mode: reject out-of-range or invalid values instead of silently adjusting them;
    // - UTC session time zone: NOW() and CURRENT_TIMESTAMP agree with the UTC values stored by
    //   the app (CURRENT_TIMESTAMP defaults; the Razorpay queue compares with the app clock).
    // Isolation is set per transaction (READ COMMITTED, lib/transactions.ts).
    sessionVariables: {
      sql_mode: STRICT_SQL_MODE,
      time_zone: '+00:00',
    },
    // MariaDB only (/*M! … */ is a comment to MySQL): query parameters arrive as
    // utf8mb4_general_ci while string literals take collation_connection, so Prisma's search SQL,
    // LIKE CONCAT('%', ?, '%'), fails with "Illegal mix of collations" unless the two agree. The
    // comparison itself still uses the column's collation.
    initSql: ["/*M! SET SESSION collation_connection = 'utf8mb4_general_ci' */"],
  });
  return new PrismaClient({ adapter });
}

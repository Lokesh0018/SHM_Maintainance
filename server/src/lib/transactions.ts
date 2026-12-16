import type { Db, Tx } from './db.js';

const RETRYABLE = /deadlock|lock wait timeout|P2034|try restarting transaction/i;

/**
 * Runs a financial use case in one database transaction (READ COMMITTED + explicit row locks),
 * retrying a bounded number of times on deadlocks/lock timeouts (ARCHITECTURE.md §4.5).
 */
export async function inTransaction<T>(
  db: Db,
  fn: (tx: Tx) => Promise<T>,
  attempts = 3,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.$transaction(fn, {
        isolationLevel: 'ReadCommitted',
        maxWait: 10_000,
        timeout: 20_000,
      });
    } catch (err) {
      const message =
        err instanceof Error ? `${err.message} ${(err as { code?: string }).code ?? ''}` : '';
      if (attempt >= attempts || !RETRYABLE.test(message)) throw err;
      await new Promise((r) => setTimeout(r, 25 * attempt + Math.floor(Math.random() * 25)));
    }
  }
}

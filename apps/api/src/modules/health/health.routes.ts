import { defineRoute, type AnyRoute } from '../../http/route.js';
import type { Db } from '../../lib/db.js';

const PING_TIMEOUT_MS = 2_000;

/** Round-trip time to the database in ms, or null if it fails or exceeds the timeout. */
export async function pingDatabase(db: Db, timeoutMs = PING_TIMEOUT_MS): Promise<number | null> {
  const started = performance.now();
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });
  const ping = db.$queryRaw`SELECT 1`.then(
    () => Math.round(performance.now() - started),
    () => null,
  );
  try {
    return await Promise.race([ping, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export const healthRoutes: AnyRoute[] = [
  defineRoute({
    method: 'get',
    path: '/health',
    summary: 'Liveness: the process is running',
    tags: ['System'],
    access: { kind: 'public' },
    handler() {
      return { data: { status: 'ok' } };
    },
  }),
  defineRoute({
    method: 'get',
    path: '/ready',
    summary: 'Readiness: the process can serve traffic (database reachable)',
    tags: ['System'],
    access: { kind: 'public' },
    async handler({ deps }) {
      const latencyMs = await pingDatabase(deps.db);
      if (latencyMs === null) {
        return { data: { status: 'unavailable', database: 'error' }, status: 503 };
      }
      return { data: { status: 'ready', database: 'ok' } };
    },
  }),
];

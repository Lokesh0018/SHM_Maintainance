import { createDb } from '../lib/db.js';
import { integrityChecks } from '../modules/system/integrity.service.js';

/** CLI for restore drills and operations: prints each financial invariant; exit 1 if any fails. */
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
const db = createDb(url, 2);
try {
  const checks = await integrityChecks(db);
  for (const c of checks) console.log(`${c.ok ? 'OK  ' : 'FAIL'} ${c.label} — ${c.detail}`);
  process.exitCode = checks.every((c) => c.ok) ? 0 : 1;
} finally {
  await db.$disconnect();
}

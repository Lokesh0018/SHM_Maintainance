import { createDb } from '../lib/db.js';
import { recoverAccount } from '../modules/auth/recovery.service.js';

/**
 * Usage (on the server, as the app user):
 *   RECOVERY_EMAIL=owner@example.com [RECOVERY_TEMP_PASSWORD='…'] [RECOVERY_RESET_2FA=yes] \
 *     npm run recover-account -w @businessos/server
 * The password is read from the environment, never from arguments (which appear in `ps`).
 */
const url = process.env.DATABASE_URL;
const email = process.env.RECOVERY_EMAIL;
if (!url || !email) throw new Error('Set DATABASE_URL and RECOVERY_EMAIL.');
const db = createDb(url, 2);
try {
  const temporaryPassword = process.env.RECOVERY_TEMP_PASSWORD;
  const result = await recoverAccount(db, {
    email,
    ...(temporaryPassword ? { temporaryPassword } : {}),
    resetTwoFactor: process.env.RECOVERY_RESET_2FA === 'yes',
  });
  console.log(
    `Recovered ${email}: ${result.actions.join(', ') || 'no changes'}; ${String(result.sessionsEnded)} session(s) ended. Audit record written.`,
  );
  if (temporaryPassword) console.log('Clear RECOVERY_TEMP_PASSWORD from your shell history.');
} finally {
  await db.$disconnect();
}

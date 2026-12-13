import { checkPasswordPolicy } from '@businessos/shared';
import type { Db } from '../../lib/db.js';
import { hashPassword } from '../../lib/password.js';
import { recordAudit } from '../audit/audit.service.js';

export interface RecoveryInput {
  email: string;
  /** New temporary password; the user must change it at the next sign-in. */
  temporaryPassword?: string;
  /** Remove two-factor so the user sets it up again (lost device and recovery codes). */
  resetTwoFactor: boolean;
}

/**
 * Server-side account recovery for the single-administrator deployment (RUNBOOKS.md R8). Only
 * reachable from a shell on the server, never over HTTP. Ends every session of the user and
 * writes an audit record, in one transaction.
 */
export async function recoverAccount(db: Db, input: RecoveryInput) {
  if (!input.temporaryPassword && !input.resetTwoFactor) {
    throw new Error('Nothing to do: give a temporary password, reset two-factor, or both.');
  }
  const email = input.email.trim().toLowerCase();
  if (input.temporaryPassword) {
    const problems = checkPasswordPolicy(input.temporaryPassword, { email });
    if (problems.length > 0) throw new Error(`Temporary password: ${problems.join(' ')}`);
  }
  const passwordHash = input.temporaryPassword ? await hashPassword(input.temporaryPassword) : null;
  return db.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { email } });
    if (!user) throw new Error('No user with that email.');
    const actions: string[] = [];
    if (passwordHash) {
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash, mustChangePassword: true, passwordChangedAt: new Date() },
      });
      actions.push('password_reset');
    }
    if (input.resetTwoFactor) {
      const removed = await tx.userTotp.deleteMany({ where: { userId: user.id } });
      if (removed.count > 0) actions.push('two_factor_reset');
    }
    const sessions = await tx.userSession.deleteMany({ where: { userId: user.id } });
    await recordAudit(
      tx,
      {
        actorUserId: null,
        action: 'auth.account_recovered',
        entityType: 'user',
        entityId: user.id,
        metadata: { actions, sessionsEnded: sessions.count, via: 'server-cli' },
      },
      null,
    );
    return { userId: user.id, actions, sessionsEnded: sessions.count };
  });
}

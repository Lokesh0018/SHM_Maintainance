import { randomInt } from 'node:crypto';
import { generateSecret, generateURI, verifySync } from 'otplib';

/** Accept the previous and next 30-second window to tolerate clock drift. */
const EPOCH_TOLERANCE_SECONDS = 30;
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function newTotpSecret(): string {
  return generateSecret({ length: 20 });
}

export function totpUri(issuer: string, label: string, secret: string): string {
  return generateURI({ strategy: 'totp', issuer, label, secret });
}

/**
 * Verifies a TOTP code. Returns the accepted time step, or null if invalid or replayed.
 * `afterTimeStep` rejects codes from a step that was already used (replay protection).
 */
export function verifyTotp(
  secret: string,
  code: string,
  afterTimeStep: number | null,
): number | null {
  const result = verifySync({
    strategy: 'totp',
    secret,
    token: code,
    epochTolerance: EPOCH_TOLERANCE_SECONDS,
    ...(afterTimeStep !== null ? { afterTimeStep } : {}),
  });
  if (!result.valid || !('timeStep' in result)) return null;
  return result.timeStep;
}

/** Ten single-use recovery codes like "K7Q2M-9XHTA" (50 bits of entropy each). */
export function newRecoveryCodes(count = 10): string[] {
  return Array.from({ length: count }, () => {
    let raw = '';
    for (let i = 0; i < 10; i++)
      raw += RECOVERY_ALPHABET.charAt(randomInt(RECOVERY_ALPHABET.length));
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
}

export function normalizeRecoveryCode(code: string): string {
  return code.replace(/-/g, '').trim().toUpperCase();
}

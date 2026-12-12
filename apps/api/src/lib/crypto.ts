import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

/** URL-safe random token. 32 bytes = 256 bits. */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function hmacBase64Url(key: string, value: string): string {
  return createHmac('sha256', key).update(value, 'utf8').digest('base64url');
}

/** Constant-time string comparison (returns false on length mismatch without leaking content). */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

const IV_BYTES = 12;
const TAG_BYTES = 16;

export interface EncryptionKey {
  version: number;
  /** base64-encoded 32-byte key */
  key: string;
}

/**
 * AES-256-GCM authenticated encryption.
 * Output: v<version>.<iv>.<tag>.<ciphertext>, each part base64url.
 */
export function encryptString(plaintext: string, key: EncryptionKey): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(key.key, 'base64'), iv, {
    authTagLength: TAG_BYTES,
  });
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    `v${key.version}`,
    iv.toString('base64url'),
    tag.toString('base64url'),
    ciphertext.toString('base64url'),
  ].join('.');
}

/** Decrypts with the key matching the stored version. Throws if the value was tampered with. */
export function decryptString(payload: string, keys: readonly EncryptionKey[]): string {
  const [versionPart, ivPart, tagPart, dataPart] = payload.split('.');
  if (
    !versionPart ||
    !ivPart ||
    !tagPart ||
    dataPart === undefined ||
    !versionPart.startsWith('v')
  ) {
    throw new Error('Malformed encrypted payload');
  }
  const version = Number(versionPart.slice(1));
  const key = keys.find((k) => k.version === version);
  if (!key) throw new Error(`No encryption key for version ${version}`);
  const decipher = createDecipheriv(
    'aes-256-gcm',
    Buffer.from(key.key, 'base64'),
    Buffer.from(ivPart, 'base64url'),
    { authTagLength: TAG_BYTES },
  );
  decipher.setAuthTag(Buffer.from(tagPart, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(dataPart, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}

import { createHash } from 'node:crypto';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { v7 as uuidv7 } from 'uuid';

/**
 * Private local file storage (development and single-server deployments). Keys are generated here,
 * never taken from user input, so a stored path cannot escape the root. Production can swap this for
 * S3-compatible private storage behind the same interface (ARCHITECTURE.md §4.9).
 */
export interface FileStorage {
  put(bytes: Buffer): Promise<{ key: string; sha256: string; size: number }>;
  pathFor(key: string): string;
  exists(key: string): Promise<boolean>;
}

const API_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

export function createLocalStorage(dir: string): FileStorage {
  const root = resolve(isAbsolute(dir) ? dir : join(API_ROOT, dir));
  const pathFor = (key: string) => {
    if (!/^\d{4}\/\d{2}\/[0-9a-f-]{36}$/.test(key)) throw new Error('Invalid storage key');
    const full = resolve(root, key);
    if (!full.startsWith(root + sep)) throw new Error('Storage key escapes root');
    return full;
  };
  return {
    async put(bytes) {
      const now = new Date();
      const key = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${uuidv7()}`;
      const full = pathFor(key);
      await mkdir(dirname(full), { recursive: true });
      await writeFile(full, bytes, { flag: 'wx', mode: 0o600 });
      return { key, sha256: createHash('sha256').update(bytes).digest('hex'), size: bytes.length };
    },
    pathFor,
    async exists(key) {
      try {
        return (await stat(pathFor(key))).isFile();
      } catch {
        return false;
      }
    },
  };
}

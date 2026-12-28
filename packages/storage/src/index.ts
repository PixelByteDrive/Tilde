import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { strings } from '@tilde/shared/strings';

export interface Storage {
  /** Stores bytes and returns the key to read them back with. */
  put(area: 'mime' | 'attachments' | 'outbox' | 'secrets', data: Buffer): Promise<string>;
  get(key: string): Promise<Buffer>;
}

/** Storage that also takes files too large to hold in memory, and lets go of unused ones. */
export interface FileStorage extends Storage {
  /** Nothing is kept if `data` fails part way. */
  putStream(area: 'attachments', data: AsyncIterable<Buffer>): Promise<string>;
  /** Does nothing for a key that is already gone. */
  remove(key: string): Promise<void>;
}

export function diskStorage(root: string): FileStorage {
  const base = resolve(root);
  const pathFor = (key: string) => {
    const path = resolve(base, key);
    if (!path.startsWith(base + sep)) throw new Error('Invalid storage key');
    return path;
  };
  /** Written under another name first, so that a key never leads to half a file. */
  async function store(area: string, write: (path: string) => Promise<void>) {
    const key = `${area}/${randomUUID()}`;
    const path = pathFor(key);
    await mkdir(dirname(path), { recursive: true });
    try {
      await write(`${path}.tmp`);
      await rename(`${path}.tmp`, path);
    } catch (error) {
      await rm(`${path}.tmp`, { force: true });
      throw error;
    }
    return key;
  }
  return {
    put: (area, data) => store(area, (path) => writeFile(path, data, { mode: 0o600 })),
    putStream: (area, data) =>
      store(area, (path) => pipeline(data, createWriteStream(path, { mode: 0o600 }))),
    get: (key) => readFile(pathFor(key)),
    remove: (key) => rm(pathFor(key), { force: true }),
  };
}

/** A purpose-specific key derived from the one secret the operator configures. */
export function deriveKey(secretKey: string | undefined, purpose: 'credentials' | 'threading') {
  if (!secretKey || secretKey.length < 32) {
    throw new Error(strings.errors.shortSecretKey);
  }
  return createHmac('sha256', secretKey).update(purpose).digest();
}

/** AES-256-GCM. The result is iv, auth tag, then ciphertext. */
export function encrypt(plain: Buffer, secretKey: string | undefined): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', deriveKey(secretKey, 'credentials'), iv);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}

export function decrypt(sealed: Buffer, secretKey: string | undefined): Buffer {
  const key = deriveKey(secretKey, 'credentials');
  const decipher = createDecipheriv('aes-256-gcm', key, sealed.subarray(0, 12), {
    authTagLength: 16,
  });
  decipher.setAuthTag(sealed.subarray(12, 28));
  return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]);
}

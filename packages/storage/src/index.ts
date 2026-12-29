import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { strings } from '@tilde/shared/strings';

export interface Storage {
  /** Stores bytes and returns the key to read them back with. */
  put(area: 'mime' | 'attachments' | 'outbox' | 'secrets', data: Buffer): Promise<string>;
  get(key: string): Promise<Buffer>;
  /** A queue of files under a name, for mail that arrives before anyone can file it. */
  spool?(box: string): Spool;
}

export interface Spool {
  /** Adds to the end. Each name starts with the time in milliseconds, and sorts after the last. */
  add(data: Buffer): Promise<void>;
  /** Names, oldest first. */
  list(): Promise<string[]>;
  get(name: string): Promise<Buffer>;
  /** Does nothing for a name that is already gone. */
  remove(name: string): Promise<void>;
}

/** Storage that also takes files too large to hold in memory, and lets go of unused ones. */
export interface FileStorage extends Storage {
  spool(box: string): Spool;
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
  /** The end of each spool, and the add under way, so that names appear in order. */
  const ends = new Map<string, Promise<number>>();

  function spool(box: string): Spool {
    const dir = pathFor(`spool/${box}`);
    const list = async () => {
      const names = await readdir(dir).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return [];
        throw error;
      });
      return names.filter((name) => !name.endsWith('.tmp')).sort();
    };
    async function append(data: Buffer, last: number) {
      // A clock that steps back must not put new mail before old.
      const at = Math.max(Date.now(), last + 1);
      const path = pathFor(`spool/${box}/${String(at).padStart(14, '0')}-${randomUUID()}`);
      await mkdir(dir, { recursive: true });
      await writeFile(`${path}.tmp`, data, { mode: 0o600 });
      await rename(`${path}.tmp`, path);
      return at;
    }
    return {
      list,
      add(data) {
        const before =
          ends.get(box) ?? list().then((names) => Number(names.at(-1)?.split('-')[0] ?? 0));
        const after = before.then((last) => append(data, last));
        ends.set(
          box,
          after.catch(() => before),
        );
        return after.then(() => {});
      },
      get: (name) => readFile(pathFor(`spool/${box}/${name}`)),
      remove: (name) => rm(pathFor(`spool/${box}/${name}`), { force: true }),
    };
  }

  return {
    spool,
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

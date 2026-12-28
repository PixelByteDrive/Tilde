import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { decrypt, diskStorage, encrypt } from './index';

const secret = 'x'.repeat(32);

it('stores and reads back, and refuses keys outside its root', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tilde-storage-'));
  try {
    const storage = diskStorage(root);
    const key = await storage.put('mime', Buffer.from('hello'));
    expect((await storage.get(key)).toString()).toBe('hello');
    expect(() => storage.get('../etc/passwd')).toThrow('Invalid storage key');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('keeps nothing of a stream that fails part way, and removes what is no longer needed', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tilde-storage-'));
  try {
    const storage = diskStorage(root);
    async function* parts(fail: boolean) {
      yield Buffer.from('hel');
      if (fail) throw new Error('hung up');
      yield Buffer.from('lo');
    }
    const key = await storage.putStream('attachments', parts(false));
    expect((await storage.get(key)).toString()).toBe('hello');
    await expect(storage.putStream('attachments', parts(true))).rejects.toThrow('hung up');
    expect(await readdir(join(root, 'attachments'))).toEqual([key.split('/')[1]]);

    await storage.remove(key);
    await storage.remove(key);
    expect(await readdir(join(root, 'attachments'))).toEqual([]);
    await expect(async () => storage.remove('../etc/passwd')).rejects.toThrow('Invalid storage');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('encrypts, and rejects tampering or a wrong key', () => {
  const sealed = encrypt(Buffer.from('hunter2'), secret);
  expect(sealed.includes('hunter2')).toBe(false);
  expect(decrypt(sealed, secret).toString()).toBe('hunter2');
  expect(() => decrypt(sealed, 'y'.repeat(32))).toThrow();
  sealed[sealed.length - 1]! ^= 1;
  expect(() => decrypt(sealed, secret)).toThrow();
  expect(() => encrypt(Buffer.from('a'), 'short')).toThrow('TILDE_SECRET_KEY');
});

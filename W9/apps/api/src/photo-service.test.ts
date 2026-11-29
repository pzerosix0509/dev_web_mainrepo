import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  putObject: vi.fn(async () => 'etag'),
  deleteObjects: vi.fn(async () => undefined),
}));

vi.mock('./db.js', () => ({ prisma: { $transaction: mocks.transaction } }));
vi.mock('./storage.js', () => ({
  putObject: mocks.putObject,
  deleteObjects: mocks.deleteObjects,
  getObject: vi.fn(),
  listPrefix: vi.fn(),
}));
vi.mock('./cache.js', () => ({ invalidatePhoto: vi.fn() }));
vi.mock('./events.js', () => ({ broadcast: vi.fn() }));

import { createPhoto, publishVersion } from './photo-service.js';

describe('object/DB compensation', () => {
  beforeEach(() => vi.clearAllMocks());

  it('deletes every uploaded object when the DB transaction fails', async () => {
    mocks.transaction.mockRejectedValueOnce(new Error('injected database failure'));
    const processed = {
      detectedMimeType: 'image/jpeg', width: 40, height: 30,
      files: [
        { kind: 'ORIGINAL' as const, suffix: 'original.jpg', body: Buffer.from('original'), mimeType: 'image/jpeg', width: 40, height: 30, byteSize: 8, checksum: 'a' },
        { kind: 'THUMB' as const, suffix: 'thumb.webp', body: Buffer.from('thumb'), mimeType: 'image/webp', width: 40, height: 30, byteSize: 5, checksum: 'b' },
      ],
    };
    await expect(createPhoto('safe.jpg', processed)).rejects.toThrow('injected database failure');
    expect(mocks.putObject).toHaveBeenCalledTimes(2);
    expect(mocks.deleteObjects).toHaveBeenCalledTimes(1);
    const keys = mocks.deleteObjects.mock.calls[0]![0];
    expect(keys).toHaveLength(2);
    expect(keys.every((key: string) => /^photos\/[0-9a-f-]+\/v1\/[0-9a-f-]+\//.test(key))).toBe(true);
  });

  it('passes only persisted variant fields to Prisma', async () => {
    const create = vi.fn(async ({ data }: { data: { id: string } }) => ({ id: data.id }));
    mocks.transaction.mockImplementationOnce(async (callback: (tx: unknown) => unknown) => callback({ photo: { create } }));
    await createPhoto('safe.jpg', {
      detectedMimeType: 'image/jpeg', width: 40, height: 30,
      files: [
        { kind: 'ORIGINAL', suffix: 'original.jpg', body: Buffer.from('original'), mimeType: 'image/jpeg', width: 40, height: 30, byteSize: 8, checksum: 'a' },
        { kind: 'THUMB', suffix: 'thumb.webp', body: Buffer.from('thumb'), mimeType: 'image/webp', width: 40, height: 30, byteSize: 5, checksum: 'b' },
      ],
    });
    const variant = create.mock.calls[0]![0].data.versions.create.variants.create[0];
    expect(variant).toMatchObject({ kind: 'THUMB', mimeType: 'image/webp', width: 40, height: 30, byteSize: 5, checksum: 'b' });
    expect(variant).not.toHaveProperty('body');
    expect(variant).not.toHaveProperty('suffix');
  });

  it('isolates concurrent v2 edits so the losing attempt cleans only its own objects including Deep Zoom tiles', async () => {
    const store = new Map<string, Buffer>();
    store.set('photos/photo-1/v1/init/original.jpg', Buffer.from('v1-original'));
    store.set('photos/photo-1/v1/init/thumb.webp', Buffer.from('v1-thumb'));

    mocks.putObject.mockImplementation(async (key: string, body: Buffer) => {
      store.set(key, Buffer.from(body));
      return 'etag';
    });
    mocks.deleteObjects.mockImplementation(async (keys: string[]) => {
      for (const key of keys) store.delete(key);
    });

    let currentVersion = 1;
    let publishedRecord: {
      normalizedOriginalKey: string;
      manifestKey: string | null;
      variants: Array<{ kind: string; storageKey: string; checksum: string }>;
    } | null = null;

    let uploadsReady = 0;
    let releaseTransactions!: () => void;
    const bothUploaded = new Promise<void>((resolve) => { releaseTransactions = resolve; });

    mocks.transaction.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => {
      uploadsReady += 1;
      if (uploadsReady === 2) releaseTransactions();
      await bothUploaded;

      let candidate: { normalizedOriginalKey: string; manifestKey: string | null; variants: Array<{ kind: string; storageKey: string; checksum: string }> } | null = null;
      return callback({
        photoVersion: {
          create: async ({ data }: { data: { normalizedOriginalKey: string; manifestKey: string | null; variants: { create: Array<{ kind: string; storageKey: string; checksum: string }> } } }) => {
            candidate = { normalizedOriginalKey: data.normalizedOriginalKey, manifestKey: data.manifestKey, variants: data.variants.create };
            return { id: 'ver-2' };
          },
          update: async () => ({ id: 'ver-2', version: 2 }),
        },
        photo: {
          updateMany: async ({ where }: { where: { currentVersion: number } }) => {
            if (where.currentVersion !== currentVersion) return { count: 0 };
            currentVersion = 2;
            publishedRecord = candidate;
            return { count: 1 };
          },
        },
      });
    });

    const makeEdit = (tag: string, checksumPrefix: string) => ({
      detectedMimeType: 'image/jpeg',
      width: 100,
      height: 100,
      files: [
        { kind: 'ORIGINAL' as const, suffix: 'original.jpg', body: Buffer.from(`${tag}-orig`), mimeType: 'image/jpeg', width: 100, height: 100, byteSize: 9, checksum: `${checksumPrefix}-orig` },
        { kind: 'THUMB' as const, suffix: 'thumb.webp', body: Buffer.from(`${tag}-thumb`), mimeType: 'image/webp', width: 100, height: 100, byteSize: 10, checksum: `${checksumPrefix}-thumb` },
      ],
      deepZoom: {
        manifest: Buffer.from(JSON.stringify({ winner: tag })),
        tiles: [{ path: '0/0_0.webp', body: Buffer.from(`${tag}-tile`), width: 100, height: 100, level: 0, x: 0, y: 0, checksum: `${checksumPrefix}-tile` }],
      },
    });

    const [first, second] = await Promise.allSettled([
      publishVersion('photo-1', 1, makeEdit('winner', 'win')),
      publishVersion('photo-1', 1, makeEdit('loser', 'lose')),
    ]);

    expect([first.status, second.status].sort()).toEqual(['fulfilled', 'rejected']);
    const rejected = first.status === 'rejected' ? first : second;
    expect((rejected as PromiseRejectedResult).reason).toMatchObject({ message: 'VERSION_CONFLICT' });

    expect(publishedRecord).not.toBeNull();
    expect(store.get(publishedRecord!.normalizedOriginalKey)?.toString()).toBe('winner-orig');
    expect(store.get(publishedRecord!.manifestKey!)?.toString()).toBe(JSON.stringify({ winner: 'winner' }));
    const thumbVariant = publishedRecord!.variants.find((v) => v.kind === 'THUMB')!;
    const tileVariant = publishedRecord!.variants.find((v) => v.kind === 'TILE')!;
    expect(store.get(thumbVariant.storageKey)?.toString()).toBe('winner-thumb');
    expect(thumbVariant.checksum).toBe('win-thumb');
    expect(store.get(tileVariant.storageKey)?.toString()).toBe('winner-tile');
    expect(tileVariant.checksum).toBe('win-tile');

    // Loser objects were cleaned up, while v1 and winner v2 remain intact
    expect(store.get('photos/photo-1/v1/init/original.jpg')?.toString()).toBe('v1-original');
    expect(store.get('photos/photo-1/v1/init/thumb.webp')?.toString()).toBe('v1-thumb');
    expect(store.size).toBe(6);
  });
});

import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const storageMocks = vi.hoisted(() => ({
  sessionUid: '11111111-2222-3333-4444-555555555555' as string | null,
  signedCounter: 0,
  signedFail: false,
  signedDenyForOtherUid: true,
  removeFail: false,
  failingPaths: new Set<string>(),
  fromTables: {} as Record<string, unknown>,
  removedBatches: [] as string[][],
}));

vi.mock('../../lib/supabase', () => {
  const storageApi = {
    upload: vi.fn(async (objectPath: string) => ({ data: { path: objectPath }, error: null })),
    createSignedUrl: vi.fn(async (objectPath: string) => {
      if (storageMocks.signedFail) {
        return { data: null, error: { message: 'bucket unavailable' } };
      }
      if (
        storageMocks.signedDenyForOtherUid &&
        storageMocks.sessionUid &&
        objectPath.includes('/') &&
        objectPath.startsWith('11111111-') &&
        !objectPath.startsWith(`${storageMocks.sessionUid}/`)
      ) {
        return { data: null, error: { message: 'Object not found or RLS denied' } };
      }
      storageMocks.signedCounter += 1;
      return {
        data: { signedUrl: `https://proj.supabase.co/storage/v1/object/sign/plant-photos/${objectPath}?token=s${storageMocks.signedCounter}` },
        error: null,
      };
    }),
    remove: vi.fn(async (paths: string[]) => {
      storageMocks.removedBatches.push(paths);
      if (storageMocks.removeFail || paths.some((p) => storageMocks.failingPaths.has(p))) {
        return { data: null, error: { message: 'network timeout' } };
      }
      return { data: paths.map((name) => ({ name })), error: null };
    }),
  };

  const makeTableChain = () => {
    const chain: Record<string, any> = {
      select: () => chain,
      order: async () => ({ data: [], error: null }),
      eq: () => chain,
      delete: () => chain,
      then: (resolve: (v: unknown) => void) => resolve({ data: [], error: null }),
    };
    return chain;
  };

  return {
    supabaseConfigured: true,
    supabase: {
      auth: {
        getSession: async () => ({
          data: {
            session: storageMocks.sessionUid ? { user: { id: storageMocks.sessionUid } } : null,
          },
        }),
      },
      storage: {
        from: vi.fn(() => storageApi),
      },
      from: vi.fn(() => makeTableChain()),
    },
  };
});

import {
  StorageService,
  clearSignedUrlCache,
  extractStorageObjectPath,
  getPendingPhotoDeletions,
  isOwnedStoragePath,
  isStoragePhotoRef,
  resolveStorageSignedUrl,
  subscribeSignedUrlCacheReset,
  toCanonicalPhotoRef,
} from '../storageService';
import { clearAuthSessionState, persistSupabaseSession } from '../../lib/authSession';
import { PlantService } from '../plantService';
import { db } from '../../db/database';

function stubLocalStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  return store;
}

describe('storage privacy and plant photo deletion cleanup', () => {
  beforeEach(() => {
    storageMocks.sessionUid = '11111111-2222-3333-4444-555555555555';
    storageMocks.signedCounter = 0;
    storageMocks.signedFail = false;
    storageMocks.signedDenyForOtherUid = true;
    storageMocks.removeFail = false;
    storageMocks.failingPaths.clear();
    storageMocks.removedBatches = [];
    clearSignedUrlCache();
    stubLocalStorage({
      botanical_guardian_userId: 'sb_11111111-2222-3333-4444-555555555555',
      botanical_guardian_auth_mode: 'supabase',
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('extracts storage object paths from canonical and legacy URLs and validates ownership', () => {
    const canonical = toCanonicalPhotoRef('11111111-2222-3333-4444-555555555555/leaf.jpg');
    expect(canonical).toBe('storage://plant-photos/11111111-2222-3333-4444-555555555555/leaf.jpg');
    expect(extractStorageObjectPath(canonical)).toBe('11111111-2222-3333-4444-555555555555/leaf.jpg');
    expect(extractStorageObjectPath('https://proj.supabase.co/storage/v1/object/public/plant-photos/uid-1/a.png?v=1')).toBe('uid-1/a.png');
    expect(isStoragePhotoRef(canonical)).toBe(true);
    expect(isStoragePhotoRef('https://images.unsplash.com/photo-123')).toBe(false);

    expect(isOwnedStoragePath('11111111-2222-3333-4444-555555555555/leaf.jpg', 'sb_11111111-2222-3333-4444-555555555555')).toBe(true);
    expect(isOwnedStoragePath('other-user/leaf.jpg', '11111111-2222-3333-4444-555555555555')).toBe(false);
    expect(isOwnedStoragePath('../other/leaf.jpg', '11111111-2222-3333-4444-555555555555')).toBe(false);
  });

  it('uploadPlantPhoto stores under active session uid and returns a canonical storage:// ref', async () => {
    const blob = new Blob(['test'], { type: 'image/jpeg' });
    const ref = await StorageService.uploadPlantPhoto(blob, 'sb_11111111-2222-3333-4444-555555555555', 'jpg');
    expect(ref).toMatch(/^storage:\/\/plant-photos\/11111111-2222-3333-4444-555555555555\/.+\.(?:jpg|jpeg)$/);

    // Guest / signed-out session cannot upload
    storageMocks.sessionUid = null;
    expect(await StorageService.uploadPlantPhoto(blob, 'guest_1', 'jpg')).toBeNull();
  });

  it('resolveStorageSignedUrl caches and refreshes signed URLs and falls back cleanly for legacy public URLs', async () => {
    const ref = 'storage://plant-photos/11111111-2222-3333-4444-555555555555/hero.jpg';
    const first = await resolveStorageSignedUrl(ref);
    const second = await resolveStorageSignedUrl(ref);
    expect(first).toContain('token=s1');
    expect(second).toBe(first);

    const refreshed = await resolveStorageSignedUrl(ref, { forceRefresh: true });
    expect(refreshed).toContain('token=s2');

    // Legacy public URL fallback when signed URL creation fails
    clearSignedUrlCache();
    storageMocks.signedFail = true;
    const legacy = 'https://proj.supabase.co/storage/v1/object/public/plant-photos/uid-1/old.jpg';
    expect(await resolveStorageSignedUrl(legacy)).toBe(legacy);
    expect(await resolveStorageSignedUrl(ref)).toBeNull();
  });

  it('deleteOwnedPhotos skips unowned paths, queues failed deletions, and flushes on retry', async () => {
    storageMocks.removeFail = true;
    const uid = '11111111-2222-3333-4444-555555555555';
    const failed = await StorageService.deleteOwnedPhotos(
      [`${uid}/mine.jpg`, 'other-uid/not-mine.jpg'],
      uid,
    );

    expect(failed.ok).toBe(false);
    expect(failed.failedPaths).toEqual([`${uid}/mine.jpg`]);
    expect(getPendingPhotoDeletions(uid).map((p) => p.path)).toEqual([`${uid}/mine.jpg`]);

    // Retry when storage recovers
    storageMocks.removeFail = false;
    await StorageService.flushPendingPhotoDeletions(uid);
    expect(getPendingPhotoDeletions(uid)).toEqual([]);
    expect(storageMocks.removedBatches.at(-1)).toEqual([`${uid}/mine.jpg`]);
  });

  it('PlantService.deletePlant removes unshared owned Storage objects and local://photos blobs, skipping shared objects', async () => {
    const uid = '11111111-2222-3333-4444-555555555555';
    const unsharedRef = `storage://plant-photos/${uid}/unique.jpg`;
    const sharedRef = `storage://plant-photos/${uid}/shared.jpg`;

    vi.spyOn(db.plants, 'get').mockResolvedValue({
      id: 'plant-del',
      userId: `sb_${uid}`,
      name: 'Del Fern',
      species: 'Fern',
      photoUrl: unsharedRef,
    } as any);
    vi.spyOn(db.plants, 'delete').mockResolvedValue(undefined as any);
    vi.spyOn(db.plants, 'bulkGet').mockResolvedValue([] as any);
    vi.spyOn(db.plants, 'bulkPut').mockResolvedValue(undefined as any);
    vi.spyOn(db.plants, 'where').mockReturnValue({
      equals: () => ({
        toArray: async () => [
          { id: 'plant-keep', userId: `sb_${uid}`, photoUrl: sharedRef },
        ],
      }),
    } as any);

    vi.spyOn(db.checkins, 'where').mockReturnValue({
      equals: () => ({
        toArray: async () => [
          { id: 'chk-1', plantId: 'plant-del', photoUrl: sharedRef },
          { id: 'chk-2', plantId: 'plant-del', photoUrl: 'local://photos/local-blob-1' },
        ],
        delete: async () => 2,
      }),
    } as any);
    vi.spyOn(db.checkins, 'toArray').mockResolvedValue([] as any);

    const localPhotoDelete = vi.spyOn(db.photos, 'delete').mockResolvedValue(undefined as any);
    vi.spyOn(db.predictions, 'where').mockReturnValue({ equals: () => ({ delete: async () => 0 }) } as any);
    vi.spyOn(db.sensorReadings, 'where').mockReturnValue({ equals: () => ({ delete: async () => 0 }) } as any);
    vi.spyOn(db.alerts, 'where').mockReturnValue({ equals: () => ({ delete: async () => 0 }) } as any);
    vi.spyOn(db.notes, 'where').mockReturnValue({ equals: () => ({ delete: async () => 0 }) } as any);

    const res = await PlantService.deletePlant('plant-del');
    expect(res).toEqual({ remoteCleanupOk: true, pendingPaths: [] });
    expect(storageMocks.removedBatches).toEqual([[`${uid}/unique.jpg`]]);
    expect(localPhotoDelete).toHaveBeenCalledWith('local-blob-1');
  });

  it('isolates signed URL cache across sign-out and account switching', async () => {
    const uidA = '11111111-2222-3333-4444-555555555555';
    const uidB = '22222222-2222-3333-4444-555555555555';
    const refA = `storage://plant-photos/${uidA}/secret.jpg`;
    const refB = `storage://plant-photos/${uidB}/leaf.jpg`;

    let resetCount = 0;
    const unsub = subscribeSignedUrlCacheReset(() => { resetCount += 1; });

    const signedA = await resolveStorageSignedUrl(refA);
    expect(signedA).toContain('token=s1');

    // Switch account to User B -> cache must invalidate and never serve User A's URL
    storageMocks.sessionUid = uidB;
    persistSupabaseSession(`sb_${uidB}`, 'b@example.com', 'User B', 'jwt-b');
    expect(resetCount).toBeGreaterThanOrEqual(1);

    expect(await resolveStorageSignedUrl(refA)).toBeNull();
    const signedB = await resolveStorageSignedUrl(refB);
    expect(signedB).toContain('token=s2');

    // Sign out -> cache clears and canonical storage:// ref returns null
    storageMocks.sessionUid = null;
    clearAuthSessionState({ clearIdentity: true });
    expect(await resolveStorageSignedUrl(refB)).toBeNull();
    unsub();
  });

  it('keeps pending deletion queues strictly isolated per account and recovers from partial failures', async () => {
    const uidA = '11111111-2222-3333-4444-555555555555';
    const uidB = '22222222-2222-3333-4444-555555555555';
    const store = stubLocalStorage({
      botanical_guardian_pending_photo_deletions: JSON.stringify([
        { ownerUid: uidA, path: `${uidA}/a1.jpg`, failedAt: 1, attempts: 1 },
        { ownerUid: uidA, path: `${uidA}/a2.jpg`, failedAt: 1, attempts: 1 },
        { ownerUid: uidB, path: `${uidB}/b1.jpg`, failedAt: 1, attempts: 1 },
        // Tampered cross-account path claimed under User B must never be removed
        { ownerUid: uidB, path: `${uidA}/tampered.jpg`, failedAt: 1, attempts: 1 },
      ]),
    });

    // Active session is User B: must only delete uidB/b1.jpg, drop tampered entry, preserve User A's queue
    storageMocks.sessionUid = uidB;
    await StorageService.flushPendingPhotoDeletions(uidA); // mismatch ownerUid -> no-op
    expect(storageMocks.removedBatches).toEqual([]);

    await StorageService.flushPendingPhotoDeletions(uidB);
    expect(storageMocks.removedBatches).toEqual([[`${uidB}/b1.jpg`]]);
    expect(getPendingPhotoDeletions(uidB)).toEqual([]);
    expect(getPendingPhotoDeletions(uidA).map((i) => i.path)).toEqual([`${uidA}/a1.jpg`, `${uidA}/a2.jpg`]);

    // Switch to User A with a partial failure on a2.jpg -> a1.jpg clears, a2.jpg stays queued
    storageMocks.sessionUid = uidA;
    storageMocks.failingPaths.add(`${uidA}/a2.jpg`);
    await StorageService.flushPendingPhotoDeletions(uidA);
    expect(getPendingPhotoDeletions(uidA).map((i) => i.path)).toEqual([`${uidA}/a2.jpg`]);

    // Recovery flush completes idempotently and clears queue key
    storageMocks.failingPaths.clear();
    await StorageService.flushPendingPhotoDeletions(uidA);
    expect(getPendingPhotoDeletions()).toEqual([]);
    expect(store.get('botanical_guardian_pending_photo_deletions')).toBeUndefined();
  });

  it('SQL migration drops old public-read policy, locks bucket private, and enforces authenticated folder ownership', () => {
    const initialSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20260909000000_plants_and_storage_rls.sql'),
      'utf8',
    );
    const privateSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261204000000_private_plant_photos.sql'),
      'utf8',
    );
    const verifySql = fs.readFileSync(
      path.resolve(process.cwd(), 'sql/verify_private_plant_photos.sql'),
      'utf8',
    );

    expect(initialSql).toContain('"Public read access for plant photos"');

    // Exact drops (including legacy live-DB policies not in repo) + bucket private + 4 authenticated folder policies + fail-closed assertions
    expect(privateSql).toContain('set public = false');
    expect(privateSql).toContain('drop policy if exists "Public read access for plant photos" on storage.objects;');
    expect(privateSql).toContain('drop policy if exists "Anyone can view plant photos" on storage.objects;');
    expect(privateSql).toContain('drop policy if exists "Authenticated users can upload photos" on storage.objects;');
    expect(privateSql).toContain('create policy "Users can view their own plant photos"');
    expect(privateSql).toContain('create policy "Users can upload their own plant photos"');
    expect(privateSql).toContain('create policy "Users can update their own plant photos"');
    expect(privateSql).toContain('create policy "Users can delete their own plant photos"');
    expect(privateSql).toMatch(/to authenticated[\s\S]+with check \(\s*bucket_id = 'plant-photos'/);
    expect(privateSql).toContain("(storage.foldername(name))[1] = auth.uid()::text");
    expect(privateSql).toContain("'public' = any(roles::text[])");
    expect(privateSql).toContain('if total_count <> 4 then');
    expect(privateSql).toContain('relrowsecurity into rls_enabled');
    expect(privateSql).toContain("not ilike '%bucket_id =%'");

    expect(verifySql).toContain('from storage.buckets');
    expect(verifySql).toContain('from pg_policies');
    expect(verifySql).toMatch(/where schemaname = 'storage'\s+and tablename = 'objects'\s+order by cmd, policyname;/);
    expect(verifySql).toContain('VERIFY_PASS:');
    expect(verifySql).toContain('VERIFY_FAIL:');
  });
});

import { supabase } from '../lib/supabase';
import { onSessionScopeChange } from '../lib/authSession';

export const PLANT_PHOTOS_BUCKET = 'plant-photos';
export const STORAGE_PHOTO_PREFIX = `storage://${PLANT_PHOTOS_BUCKET}/`;

const SIGNED_URL_TTL_SECONDS = 3600;
const SIGNED_URL_REFRESH_BUFFER_MS = 5 * 60_000;
const PENDING_DELETIONS_KEY = 'botanical_guardian_pending_photo_deletions';

interface CachedSignedUrl {
  url: string;
  expiresAt: number;
}

export interface PendingPhotoDeletion {
  ownerUid: string;
  path: string;
  failedAt: number;
  attempts: number;
}

const signedUrlCache = new Map<string, CachedSignedUrl>();
const inflightSignedUrls = new Map<string, Promise<string | null>>();
let activeSignedUrlUid: string | null = null;
const cacheResetListeners = new Set<() => void>();

export function subscribeSignedUrlCacheReset(listener: () => void): () => void {
  cacheResetListeners.add(listener);
  return () => {
    cacheResetListeners.delete(listener);
  };
}

export function clearSignedUrlCache(): void {
  signedUrlCache.clear();
  inflightSignedUrls.clear();
  activeSignedUrlUid = null;
  for (const listener of cacheResetListeners) {
    try {
      listener();
    } catch {}
  }
}

onSessionScopeChange(() => {
  clearSignedUrlCache();
});

export function toCanonicalPhotoRef(objectPath: string): string {
  const clean = objectPath.replace(/^\/+/, '');
  return `${STORAGE_PHOTO_PREFIX}${clean}`;
}

export function extractStorageObjectPath(photoUrl: string | null | undefined): string | null {
  if (!photoUrl || typeof photoUrl !== 'string') return null;
  if (photoUrl.startsWith(STORAGE_PHOTO_PREFIX)) {
    const rel = photoUrl.slice(STORAGE_PHOTO_PREFIX.length).replace(/^\/+/, '');
    return rel || null;
  }
  const match = photoUrl.match(
    /^https?:\/\/[^/]+\/storage\/v1\/object\/(?:public|sign|authenticated)\/plant-photos\/([^?#]+)/i,
  );
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]).replace(/^\/+/, '') || null;
  } catch {
    return match[1].replace(/^\/+/, '') || null;
  }
}

export function isStoragePhotoRef(photoUrl: string | null | undefined): boolean {
  return extractStorageObjectPath(photoUrl) !== null;
}

export async function resolveStorageSignedUrl(
  photoRefOrUrl: string | null | undefined,
  options: { forceRefresh?: boolean } = {},
): Promise<string | null> {
  if (!photoRefOrUrl) return null;
  const objectPath = extractStorageObjectPath(photoRefOrUrl);
  if (!objectPath) return photoRefOrUrl;

  const legacyPublicFallback = /^https?:\/\/[^/]+\/storage\/v1\/object\/public\/plant-photos\//i.test(
    photoRefOrUrl,
  )
    ? photoRefOrUrl
    : null;

  if (!supabase) {
    return legacyPublicFallback;
  }

  let sessionUid: string | null = null;
  try {
    const { data: { session } } = await supabase.auth.getSession();
    sessionUid = session?.user?.id || null;
  } catch {
    return legacyPublicFallback;
  }

  if (!sessionUid) {
    if (activeSignedUrlUid !== null || signedUrlCache.size > 0) {
      clearSignedUrlCache();
    }
    return legacyPublicFallback;
  }

  if (activeSignedUrlUid && activeSignedUrlUid !== sessionUid) {
    clearSignedUrlCache();
  }
  activeSignedUrlUid = sessionUid;

  const cacheKey = `${sessionUid}:${objectPath}`;

  if (!options.forceRefresh) {
    const cached = signedUrlCache.get(cacheKey);
    if (cached && cached.expiresAt - Date.now() > SIGNED_URL_REFRESH_BUFFER_MS) {
      return cached.url;
    }
  } else {
    signedUrlCache.delete(cacheKey);
  }

  const inflightKey = options.forceRefresh ? `${cacheKey}:refresh` : cacheKey;
  const existing = inflightSignedUrls.get(inflightKey);
  if (existing) return existing;

  const task = (async (): Promise<string | null> => {
    try {
      const { data, error } = await supabase.storage
        .from(PLANT_PHOTOS_BUCKET)
        .createSignedUrl(objectPath, SIGNED_URL_TTL_SECONDS);

      if (error || !data?.signedUrl) {
        return legacyPublicFallback;
      }

      // Discard result if user signed out or switched accounts while request was in flight.
      if (activeSignedUrlUid !== sessionUid) {
        return legacyPublicFallback;
      }

      signedUrlCache.set(cacheKey, {
        url: data.signedUrl,
        expiresAt: Date.now() + SIGNED_URL_TTL_SECONDS * 1000,
      });
      return data.signedUrl;
    } catch {
      return legacyPublicFallback;
    } finally {
      inflightSignedUrls.delete(inflightKey);
    }
  })();

  inflightSignedUrls.set(inflightKey, task);
  return task;
}

function readPendingDeletions(): PendingPhotoDeletion[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(PENDING_DELETIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writePendingDeletions(items: PendingPhotoDeletion[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (items.length === 0) {
      localStorage.removeItem(PENDING_DELETIONS_KEY);
    } else {
      localStorage.setItem(PENDING_DELETIONS_KEY, JSON.stringify(items));
    }
  } catch {}
}

export function getPendingPhotoDeletions(ownerUid?: string): PendingPhotoDeletion[] {
  const all = readPendingDeletions();
  return ownerUid ? all.filter((item) => item.ownerUid === ownerUid) : all;
}

export function isOwnedStoragePath(objectPath: string, ownerUid: string): boolean {
  if (!objectPath || !ownerUid) return false;
  const cleanOwner = ownerUid.replace(/^sb_/, '').trim();
  if (!cleanOwner) return false;
  if (objectPath.includes('..') || objectPath.startsWith('/')) return false;
  return objectPath.startsWith(`${cleanOwner}/`) && objectPath.length > cleanOwner.length + 1;
}

function enqueueFailedDeletions(paths: string[], ownerUid: string): void {
  if (paths.length === 0) return;
  const existing = readPendingDeletions();
  const byKey = new Map(existing.map((e) => [`${e.ownerUid}:${e.path}`, e]));
  const now = Date.now();
  for (const path of paths) {
    const key = `${ownerUid}:${path}`;
    const prev = byKey.get(key);
    byKey.set(key, {
      ownerUid,
      path,
      failedAt: now,
      attempts: (prev?.attempts || 0) + 1,
    });
  }
  writePendingDeletions(Array.from(byKey.values()));
}

export const StorageService = {
  /**
   * Uploads a plant photo File or Blob to the private Supabase 'plant-photos' bucket.
   * Requires a live Supabase session so uploads strictly stay in `${auth.uid()}/...`.
   * Returns canonical `storage://plant-photos/<objectPath>` or null if unavailable/failed.
   */
  async uploadPlantPhoto(
    file: File | Blob,
    userId: string,
    fallbackExt = 'jpg'
  ): Promise<string | null> {
    if (!supabase) {
      console.warn('[StorageService] Supabase client is not configured.');
      return null;
    }

    try {
      const { data: { session } } = await supabase.auth.getSession();
      const activeUserId = session?.user?.id || '';
      if (!activeUserId) {
        // Offline / guest / local-only sessions cannot upload to owner-isolated RLS storage.
        return null;
      }

      let fileExt = fallbackExt;
      if (typeof File !== 'undefined' && file instanceof File && file.name) {
        const parts = file.name.split('.');
        if (parts.length > 1) {
          fileExt = parts.pop() || fallbackExt;
        }
      } else if (file.type) {
        const subtype = file.type.split('/')[1];
        if (subtype) {
          fileExt = subtype.replace('+xml', '');
        }
      }

      const cleanExt = fileExt.toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
      const fileName = `${crypto.randomUUID()}.${cleanExt}`;
      const filePath = `${activeUserId}/${fileName}`;
      const contentType = file.type || `image/${cleanExt === 'jpg' ? 'jpeg' : cleanExt}`;

      const { data, error } = await supabase.storage
        .from(PLANT_PHOTOS_BUCKET)
        .upload(filePath, file, {
          contentType,
          cacheControl: '3600',
          upsert: false
        });

      if (error || !data?.path) {
        console.error('[StorageService] Upload failed:', error?.message);
        return null;
      }

      // Silence unused parameter lint while keeping backwards-compatible signature.
      void userId;
      return toCanonicalPhotoRef(data.path);
    } catch (err: any) {
      console.error('[StorageService] Unexpected upload error:', err?.message || err);
      return null;
    }
  },

  /**
   * Helper to upload a base64 Data URL (e.g. from camera/canvas) to Supabase Storage.
   */
  async uploadPlantPhotoFromDataUrl(
    dataUrl: string,
    userId: string
  ): Promise<string | null> {
    if (!dataUrl || !dataUrl.startsWith('data:')) {
      if (dataUrl && (dataUrl.startsWith('http') || isStoragePhotoRef(dataUrl))) return dataUrl;
      return null;
    }

    try {
      const [header, base64] = dataUrl.split(',');
      const mime = header.match(/:(.*?);/)?.[1] || 'image/jpeg';
      const binaryString = atob(base64);
      const len = binaryString.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: mime });
      const ext = mime.split('/')[1] || 'jpg';
      return await this.uploadPlantPhoto(blob, userId, ext);
    } catch (err: any) {
      console.error('[StorageService] Failed to convert data URL to blob:', err?.message || err);
      return null;
    }
  },

  /**
   * Deletes owned object paths from 'plant-photos'. Any failed removals are queued
   * for retry rather than silently dropped, and unowned/traversal paths are skipped.
   */
  async deleteOwnedPhotos(
    objectPaths: string[],
    ownerUid: string,
  ): Promise<{ ok: boolean; deletedCount: number; failedPaths: string[] }> {
    const cleanOwner = ownerUid.replace(/^sb_/, '').trim();
    const uniqueOwned = Array.from(
      new Set(objectPaths.filter((p) => isOwnedStoragePath(p, cleanOwner))),
    );
    if (uniqueOwned.length === 0) {
      return { ok: true, deletedCount: 0, failedPaths: [] };
    }

    for (const p of uniqueOwned) {
      signedUrlCache.delete(`${cleanOwner}:${p}`);
    }

    if (!supabase) {
      enqueueFailedDeletions(uniqueOwned, cleanOwner);
      return { ok: false, deletedCount: 0, failedPaths: uniqueOwned };
    }

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.user?.id || session.user.id !== cleanOwner) {
        enqueueFailedDeletions(uniqueOwned, cleanOwner);
        return { ok: false, deletedCount: 0, failedPaths: uniqueOwned };
      }

      const { error } = await supabase.storage
        .from(PLANT_PHOTOS_BUCKET)
        .remove(uniqueOwned);

      if (error) {
        console.warn('[StorageService] Remote photo cleanup failed:', error.message);
        enqueueFailedDeletions(uniqueOwned, cleanOwner);
        return { ok: false, deletedCount: 0, failedPaths: uniqueOwned };
      }

      return { ok: true, deletedCount: uniqueOwned.length, failedPaths: [] };
    } catch (err: any) {
      console.warn('[StorageService] Remote photo cleanup error:', err?.message || err);
      enqueueFailedDeletions(uniqueOwned, cleanOwner);
      return { ok: false, deletedCount: 0, failedPaths: uniqueOwned };
    }
  },

  /** Retries queued remote photo deletions once a matching Supabase session is active. */
  async flushPendingPhotoDeletions(ownerUid?: string): Promise<void> {
    if (!supabase) return;
    const { data: { session } } = await supabase.auth.getSession();
    const sessionUid = session?.user?.id;
    if (!sessionUid) return;
    if (ownerUid && ownerUid.replace(/^sb_/, '') !== sessionUid) return;

    const initialAll = readPendingDeletions();
    const mine = initialAll.filter((item) => item.ownerUid === sessionUid);
    if (mine.length === 0) return;

    // Re-verify path ownership against the active session UID so tampered or cross-account
    // paths can never be submitted to storage removal.
    const validPaths = Array.from(
      new Set(mine.map((item) => item.path).filter((p) => isOwnedStoragePath(p, sessionUid))),
    );
    const invalidPaths = new Set(
      mine.map((item) => item.path).filter((p) => !isOwnedStoragePath(p, sessionUid)),
    );

    const succeededPaths = new Set<string>();
    const failedPaths: string[] = [];

    if (validPaths.length > 0) {
      try {
        const { error } = await supabase.storage
          .from(PLANT_PHOTOS_BUCKET)
          .remove(validPaths);
        if (!error) {
          for (const p of validPaths) succeededPaths.add(p);
        } else if (validPaths.length > 1) {
          // Isolate partial failures so one bad/stuck object never blocks valid deletions.
          for (const p of validPaths) {
            try {
              const single = await supabase.storage.from(PLANT_PHOTOS_BUCKET).remove([p]);
              if (!single.error) succeededPaths.add(p);
              else failedPaths.push(p);
            } catch {
              failedPaths.push(p);
            }
          }
        } else {
          failedPaths.push(...validPaths);
        }
      } catch {
        failedPaths.push(...validPaths);
      }
    }

    for (const p of succeededPaths) {
      signedUrlCache.delete(`${sessionUid}:${p}`);
    }

    // Re-read current queue before writing so foreign accounts and concurrent additions survive.
    const latestAll = readPendingDeletions().filter(
      (item) =>
        item.ownerUid !== sessionUid ||
        (!succeededPaths.has(item.path) && !invalidPaths.has(item.path)),
    );
    writePendingDeletions(latestAll);
    if (failedPaths.length > 0) {
      enqueueFailedDeletions(failedPaths, sessionUid);
    }
  },
};

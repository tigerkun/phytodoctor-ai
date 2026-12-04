import { serpApiSearch, serpApiStatus } from '../lib/serpApiClient';

/**
 * Species video tutorials (SerpApi youtube engine, Feature 14) — the
 * careGuide discipline applied to a third surface:
 *
 *   - ONE engine call per species per 30 DAYS, shared by every account —
 *     the cheapest surface in the SerpApi budget (care guides are weekly;
 *     video content barely changes month to month).
 *   - Quota exhausted / breaker tripped / SerpApi down: serve a stale cache
 *     entry if one exists, else an honest empty answer. A broken SerpApi
 *     never blocks a PlantDetail render.
 *   - Only REAL fields are returned: view counts and dates appear exactly
 *     as the engine printed them, or not at all.
 */

const CACHE_TTL_MS = 30 * 86_400_000;
const MAX_VIDEOS = 4;

export interface SpeciesVideo {
  title: string;
  url: string;
  thumbnail: string | null;
  channel: string | null;
  /** Display string exactly as the engine returned it ("1.2M views"). */
  views: string | null;
  /** Display string exactly as the engine returned it ("2 years ago"). */
  published: string | null;
  length: string | null;
}

interface CacheRow {
  videos: SpeciesVideo[];
  fetchedAt: number;
}

const cache = new Map<string, CacheRow>();

export function _resetSpeciesVideosCacheForTests(): void {
  cache.clear();
}

export function speciesVideosCacheSize(): number {
  return cache.size;
}

function normalizeSpecies(species: string): string {
  return species.trim().toLowerCase().slice(0, 80);
}

function videoDedupeKey(url: string): string {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = parsed.pathname.slice(1).split('/')[0];
      if (id) return `yt:${id}`;
    }
    if (host.endsWith('youtube.com')) {
      const v = parsed.searchParams.get('v');
      if (v) return `yt:${v}`;
      const shorts = parsed.pathname.match(/^\/shorts\/([^/]+)/);
      if (shorts?.[1]) return `yt:${shorts[1]}`;
    }
    return `${parsed.origin.toLowerCase()}${parsed.pathname.replace(/\/$/, '')}${parsed.search}`;
  } catch {
    return url.trim().toLowerCase();
  }
}

function extractVideos(payload: any): SpeciesVideo[] {
  const raw: any[] = Array.isArray(payload?.video_results)
    ? payload.video_results
    : Array.isArray(payload?.videos)
      ? payload.videos
      : Array.isArray(payload?.organic_results)
        ? payload.organic_results
        : [];
  const out: SpeciesVideo[] = [];
  const seen = new Set<string>();
  for (const v of raw) {
    const title = typeof v?.title === 'string' ? v.title.trim() : '';
    let url = typeof v?.link === 'string' ? v.link : typeof v?.url === 'string' ? v.url : '';
    if (url.startsWith('/watch')) url = `https://www.youtube.com${url}`;
    if (!title || !/^https?:\/\//.test(url)) continue;

    const dedupeKey = videoDedupeKey(url);
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const thumbnail = typeof v?.thumbnail === 'string' && v.thumbnail
      ? v.thumbnail
      : typeof v?.thumbnail?.static === 'string' && v.thumbnail.static
        ? v.thumbnail.static
        : typeof v?.thumbnails?.[0]?.url === 'string' && v.thumbnails[0].url
          ? v.thumbnails[0].url
          : null;

    const channel = typeof v?.channel === 'string' && v.channel
      ? v.channel
      : typeof v?.channel?.name === 'string' && v.channel.name
        ? v.channel.name
        : null;

    out.push({
      title: title.slice(0, 140),
      url,
      thumbnail,
      channel,
      views: typeof v?.views === 'string' && v.views ? v.views : null,
      published: typeof v?.published_date === 'string' && v.published_date ? v.published_date : null,
      length: typeof v?.length === 'string' && v.length ? v.length : null,
    });
    if (out.length >= MAX_VIDEOS) break;
  }
  return out;
}

export async function getSpeciesVideos(species: string, now: number = Date.now()): Promise<{
  videos: SpeciesVideo[];
  cached: boolean;
  fetchedAt: string | null;
  note: string | null;
}> {
  const key = normalizeSpecies(species);
  if (!key) return { videos: [], cached: false, fetchedAt: null, note: null };

  const hit = cache.get(key);
  if (hit && now - hit.fetchedAt < CACHE_TTL_MS) {
    return { videos: hit.videos, cached: true, fetchedAt: new Date(hit.fetchedAt).toISOString(), note: null };
  }

  const status = serpApiStatus();
  if (!status.enabled) {
    return {
      videos: hit?.videos ?? [],
      cached: !!hit,
      fetchedAt: hit ? new Date(hit.fetchedAt).toISOString() : null,
      note: hit ? 'Video lookup unavailable — showing the last cached results.' : 'Video lookup is unavailable right now.',
    };
  }

  // Build a query optimized for video tutorials:
  // Short common names ("monstera", "pothos") need query expansion so YouTube
  // returns tutorials rather than returning an empty video shelf.
  const queryWords = key.split(/\s+/);
  const videoQuery = queryWords.length === 1 && !key.includes('plant')
    ? `${key} plant care guide`
    : key.includes('care')
      ? `${key} tips`
      : `${key} houseplant care tips`;

  let payload = await serpApiSearch('youtube', {
    search_query: videoQuery,
  });

  let videos = payload ? extractVideos(payload) : [];
  if (videos.length === 0 && queryWords.length === 1) {
    payload = await serpApiSearch('youtube', {
      search_query: `${key} plant care`,
    });
    if (payload) videos = extractVideos(payload);
  }

  if (videos.length > 0) {
    cache.set(key, { videos, fetchedAt: now });
    return { videos, cached: false, fetchedAt: new Date(now).toISOString(), note: null };
  }

  // Empty result: keep any stale entry visible rather than wiping it.
  return {
    videos: hit?.videos ?? [],
    cached: !!hit,
    fetchedAt: hit ? new Date(hit.fetchedAt).toISOString() : null,
    note: !hit ? 'No videos found for this species.' : null,
  };
}

export function registerSpeciesVideosRoute(app: any, middlewares: any[] = []): void {
  app.get('/api/library/videos', ...middlewares, async (req: any, res: any) => {
    const species = String(req.query.species ?? '');
    if (!species.trim()) return res.status(400).json({ error: 'species query parameter is required' });
    try {
      res.json({ species, ...(await getSpeciesVideos(species)) });
    } catch (err: any) {
      // Videos are a garnish on PlantDetail — a failure degrades to empty,
      // never a 500 that breaks the page.
      res.json({ species, videos: [], cached: false, fetchedAt: null, note: 'Video lookup failed.' });
    }
  });
}

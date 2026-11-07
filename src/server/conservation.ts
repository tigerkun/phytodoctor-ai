import { serpApiSearch, serpApiStatus } from '../lib/serpApiClient';

/**
 * Rare species conservation status (SerpApi, Feature 16) — the careGuide
 * discipline applied to a seventh surface:
 *
 *   - ONE engine call per species per 180 DAYS, shared by every account —
 *     conservation status changes slowly (years, not months).
 *   - Quota exhausted / breaker tripped / SerpApi down: serve a stale cache
 *     entry if one exists, else an honest empty answer. A broken SerpApi
 *     never blocks a PlantDetail render.
 *   - Organic results only — we search for "[species] IUCN status endangered
 *     protected" to get authoritative conservation data.
 */

const CACHE_TTL_MS = 180 * 86_400_000;
const MAX_RESULTS = 3;

export interface ConservationStatus {
  species: string;
  status: string | null;
  protected: boolean;
  citesListed: boolean;
  description: string | null;
  source: string;
  url: string;
  lastUpdated: string | null;
}

interface CacheRow {
  status: ConservationStatus;
  fetchedAt: number;
}

const cache = new Map<string, CacheRow>();

export function _resetConservationCacheForTests(): void {
  cache.clear();
}

export function conservationCacheSize(): number {
  return cache.size;
}

function normalizeSpecies(species: string): string {
  return species.trim().toLowerCase().slice(0, 80);
}

function extractConservationStatus(payload: any, species: string): ConservationStatus {
  const organic: any[] = Array.isArray(payload?.organic_results) ? payload.organic_results : [];

  // Key tokens for relevance verification — prevents generic listicles (e.g. "1701
  // critically endangered species" tables) from falsely misclassifying common plants.
  const speciesTokens = species
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .split(/\s+/)
    .filter((tok) => tok.length >= 3);

  // Status regex prioritizing multi-word and specific phrases first:
  // "critically endangered" before "endangered", "extinct in the wild" before "extinct".
  const STATUS_PATTERN = /\b(critically\s+endangered|extinct\s+in\s+(?:the\s+)?wild|near\s+threatened|least\s+concern|data\s+deficient|extinct|endangered|vulnerable)\b/i;
  const EXPLICIT_PATTERN = /(?:iucn(?:\s+red\s+list)?(?:\s+status)?|conservation\s+status|assessed\s+as|classified\s+as|categorized\s+as|listed\s+as|status\s*:\s*)\s*[:\-—]?\s*(critically\s+endangered|extinct\s+in\s+(?:the\s+)?wild|near\s+threatened|least\s+concern|data\s+deficient|extinct|endangered|vulnerable)/i;

  let bestMatch: ConservationStatus | null = null;

  for (const r of organic) {
    const title = String(r?.title ?? '');
    const snippet = String(r?.snippet ?? '');
    const source = String(r?.source ?? '');
    const url = String(r?.link ?? '');
    const combined = `${title} ${snippet}`;
    const combinedLower = combined.toLowerCase();

    // 1. Relevance: result MUST reference the species genus or epithet.
    const mentionsSpecies = speciesTokens.length === 0 || speciesTokens.some((tok) => combinedLower.includes(tok));
    if (!mentionsSpecies) continue;

    // 2. Reject generic multi-species listicles
    if (/\b(?:1701|\d{3,})\s+critically\s+endangered\b/i.test(combined)) continue;

    // 3. Match conservation status
    let status: string | null = null;
    const explicit = combined.match(EXPLICIT_PATTERN);
    if (explicit) {
      status = explicit[1].toLowerCase().replace(/\s+/g, ' ');
    } else {
      const match = combined.match(STATUS_PATTERN);
      if (match && /(?:iucn|red\s+list|conservation|cites|wild|threatened|species)/i.test(combined)) {
        status = match[1].toLowerCase().replace(/\s+/g, ' ');
      }
    }

    if (!status) continue;

    // Check for protected/CITES mentions
    const protectedMatch = combined.match(/(protected|cites|appendix|listed|regulated)/i);
    const protected_ = !!protectedMatch;

    const citesMatch = combined.match(/cites/i);
    const citesListed = !!citesMatch;

    // Extract description
    const descriptionMatch = snippet.match(/([^.!?]+[.!?])/);
    const description = descriptionMatch ? descriptionMatch[1].slice(0, 200) : snippet.slice(0, 200) || null;

    // Extract last updated if available
    const dateMatch = snippet.match(/(\d{4}|\d{1,2}\/\d{1,2}\/\d{2,4})/);
    const lastUpdated = dateMatch ? dateMatch[1] : null;

    bestMatch = {
      species,
      status,
      protected: protected_,
      citesListed,
      description,
      source,
      url,
      lastUpdated,
    };
    break;
  }

  return bestMatch ?? {
    species,
    status: null,
    protected: false,
    citesListed: false,
    description: null,
    source: '',
    url: '',
    lastUpdated: null,
  };
}

export function registerConservationRoute(app: any): void {
  app.get('/api/library/conservation', async (req: any, res: any) => {
    try {
      const species = req.query.species as string;

      if (!species) {
        return res.status(400).json({ error: 'species is required' });
      }

      const normalizedSpecies = normalizeSpecies(species);
      const cacheKey = normalizedSpecies;

      // Check cache first
      const cached = cache.get(cacheKey);
      if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
        return res.json({ status: cached.status, fetchedAt: cached.fetchedAt });
      }

      // Check SerpApi status
      const status = serpApiStatus();
      if (!status.enabled) {
        // Serve stale cache if available
        if (cached) {
          return res.json({ status: cached.status, fetchedAt: cached.fetchedAt, stale: true });
        }
        return res.json({ status: null, fetchedAt: null, error: 'SerpApi unavailable' });
      }

      // Fetch from SerpApi
      const query = `${normalizedSpecies} IUCN status endangered protected CITES`;
      const payload = await serpApiSearch('google', {
        q: query,
        num: String(MAX_RESULTS),
        gl: 'us',
        hl: 'en',
      });

      const conservationStatus = extractConservationStatus(payload, normalizedSpecies);

      // Stale-over-empty: the extractor ALWAYS returns an object, so the
      // cacheable verdict is a real status string — a "nothing matched"
      // object must not freeze a null verdict in for 180 days.
      if (conservationStatus?.status) {
        cache.set(cacheKey, { status: conservationStatus, fetchedAt: Date.now() });
      }

      res.json({ status: conservationStatus, fetchedAt: conservationStatus?.status ? Date.now() : cached?.fetchedAt ?? null });
    } catch (err) {
      // The response below carries the failure; no console noise needed.
      const species = req.query.species as string;
      const cacheKey = normalizeSpecies(species);
      const cached = cache.get(cacheKey);
      if (cached) {
        return res.json({ status: cached.status, fetchedAt: cached.fetchedAt, stale: true });
      }
      res.status(500).json({ error: 'Failed to fetch conservation status' });
    }
  });
}

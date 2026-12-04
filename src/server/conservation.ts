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

export function extractConservationStatus(payload: any, species: string): ConservationStatus {
  const organic: any[] = Array.isArray(payload?.organic_results) ? payload.organic_results : [];

  // Key tokens for relevance verification — prevents generic listicles, blogs
  // about unrelated plants, and congeners from falsely misclassifying a taxon.
  const speciesTokens = species
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .split(/\s+/)
    .filter((tok) => tok.length >= 3);

  const AUTH_DOMAINS = /(iucnredlist\.org|wikipedia\.org|cites\.org|speciesplus\.net|kew\.org|gbif\.org|ntbg\.org|pfaf\.org|\.gov\b|\.edu\b)/i;
  const prioritized = [...organic].sort(
    (a, b) => Number(AUTH_DOMAINS.test(String(b?.link ?? ''))) - Number(AUTH_DOMAINS.test(String(a?.link ?? '')))
  );

  // Multi-word IUCN categories are unambiguous; single words (endangered,
  // vulnerable, extinct) require an explicit status label so prose like
  // "vulnerable to root rot" cannot trigger a false conservation alarm.
  const SPECIFIC_STATUS_PATTERN = /\b(critically\s+endangered|extinct\s+in\s+(?:the\s+)?wild|near\s+threatened|least\s+concern|data\s+deficient|not\s+evaluated)\b/i;
  const EXPLICIT_PATTERN = /(?:iucn(?:\s+red\s+list)?(?:\s+category|\s+status)?|red\s+list\s+category(?:\s*&\s*criteria)?|conservation\s+status|assessed\s+as|classified\s+as|categorized\s+as|listed\s+as|status\s*:)\s*[:\-—]?\s*(critically\s+endangered|extinct\s+in\s+(?:the\s+)?wild|near\s+threatened|least\s+concern|data\s+deficient|not\s+evaluated|extinct|endangered|vulnerable)/i;
  const ALL_CATEGORIES_PATTERN = /\b(critically\s+endangered|extinct\s+in\s+(?:the\s+)?wild|near\s+threatened|least\s+concern|data\s+deficient|not\s+evaluated|extinct|endangered|vulnerable)\b/gi;

  let bestMatch: ConservationStatus | null = null;

  for (const r of prioritized) {
    const title = String(r?.title ?? '');
    const snippet = String(r?.snippet ?? '');
    const source = String(r?.source ?? '');
    const url = String(r?.link ?? '');
    const titleLower = title.toLowerCase();
    const combined = `${title} ${snippet}`;

    // 1. Title relevance: the page itself must be about this species, not an
    //    unrelated blog post (e.g. a Ponytail Palm article linking Monstera in nav).
    const titleMatchesSpecies =
      speciesTokens.length === 0 ||
      (speciesTokens.length >= 2
        ? speciesTokens.every((tok) => titleLower.includes(tok))
        : titleLower.includes(speciesTokens[0]));
    if (!titleMatchesSpecies) continue;

    // 2. Reject generic multi-species listicles and NatureServe UI nav chrome
    if (/\b(?:1701|\d{3,})\s+critically\s+endangered\b/i.test(combined)) continue;
    if (/on\s+off\s+State\/Provincial|Documented\s+Distribution\s*\(No\s+Data/i.test(combined)) continue;

    // Skip category legends listing multiple distinct statuses unless there is an explicit label
    const distinctStatuses = new Set(
      (combined.match(ALL_CATEGORIES_PATTERN) ?? []).map((s) => s.toLowerCase().replace(/\s+/g, ' '))
    );

    // 3. Match conservation status (skip negated phrases like "not listed as endangered")
    let status: string | null = null;
    const explicit = combined.match(EXPLICIT_PATTERN);
    if (explicit && explicit.index !== undefined) {
      const prefix = combined.slice(Math.max(0, explicit.index - 24), explicit.index);
      if (!/\b(?:not|never|no\s+longer)\s*$/i.test(prefix)) {
        status = explicit[1].toLowerCase().replace(/\s+/g, ' ');
      }
    } else if (distinctStatuses.size <= 1) {
      const match = combined.match(SPECIFIC_STATUS_PATTERN);
      if (match && match.index !== undefined && /(?:iucn|red\s+list|conservation)/i.test(combined)) {
        const prefix = combined.slice(Math.max(0, match.index - 24), match.index);
        if (!/\b(?:not|never|no\s+longer)\s*$/i.test(prefix)) {
          status = match[1].toLowerCase().replace(/\s+/g, ' ');
        }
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

    // Extract assessment year/date only from assessment-specific context so article
    // publication dates (e.g. "Published 2024") are never misattributed as assessment years.
    const assessmentDateMatch =
      snippet.match(/(?:last\s+)?(?:assessed|evaluated|reassessed|assessment\s+(?:year|date)|date\s+assessed)(?:\s+(?:for|on|in|as\s+of|under)\b[^.!?\d]{0,60}|[^.!?\d]{0,20}?)\b((?:19|20)\d{2}|\d{1,2}\/\d{1,2}\/\d{2,4})\b/i) ??
      snippet.match(/\b((?:19|20)\d{2})\s+(?:iucn\s+)?(?:red\s+list\s+)?assessment\b/i) ??
      snippet.match(/\b(?:iucn(?:\s+red\s+list)?|red\s+list)\s*(?:\d+\.\d+\s*)?\(\s*((?:19|20)\d{2})\s*\)/i);
    const lastUpdated = assessmentDateMatch ? assessmentDateMatch[1] : null;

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
      const query = `${normalizedSpecies} conservation status IUCN CITES`;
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

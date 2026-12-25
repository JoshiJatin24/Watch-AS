import type {
  MediaType,
  RecommendationBadgeKind,
  ScoredRecommendation,
  TmdbDetailedMetadata,
  TmdbMediaItem,
  WatchedUniqueTitle,
} from '../types';
import {
  discoverMedia,
  fetchMediaDetailedMetadata,
  fetchPersonCombinedCredits,
  fetchRecommendationsPage,
  fetchSimilarPage,
  getCachedMediaMetadata,
} from './tmdb';
import { toTitleCase } from './format';

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'when', 'where',
  'what', 'which', 'while', 'about', 'after', 'before', 'over', 'under', 'their',
  'them', 'they', 'been', 'have', 'will', 'would', 'could', 'should', 'your',
  'his', 'her', 'its', 'our', 'who', 'whom', 'whose', 'also', 'only', 'just',
  'more', 'most', 'very', 'some', 'many', 'much', 'such', 'like', 'than', 'then',
  'there', 'here', 'life', 'world', 'story', 'young', 'film', 'movie', 'series',
  'show', 'one', 'two', 'three', 'new', 'years', 'year', 'time', 'man', 'woman',
  'find', 'finds', 'must', 'become', 'becomes', 'against', 'between', 'through',
]);

// Ultra-broad genres get a gentle saturation damping factor so distinctive taste shines through
const BROAD_GENRE_DAMPING: Record<number, number> = {
  18: 0.78, // Drama
  28: 0.84, // Action
  35: 0.84, // Comedy
  10751: 0.88, // Family
  10759: 0.86, // Action & Adventure
};

export function mediaKey(mediaType: MediaType, id: number): string {
  return `${mediaType}:${id}`;
}

// Regional country clusters for dynamic cinema-industry grouping (never hardcodes titles)
const COUNTRY_REGION_MAP: Record<string, string> = {
  US: 'english_major',
  GB: 'english_major',
  CA: 'english_major',
  AU: 'english_major',
  NZ: 'english_major',
  IE: 'english_major',
  IN: 'south_asia',
  PK: 'south_asia',
  BD: 'south_asia',
  LK: 'south_asia',
  KR: 'east_asia_kr',
  JP: 'east_asia_jp',
  CN: 'east_asia_cn',
  HK: 'east_asia_cn',
  TW: 'east_asia_cn',
};

const INDIAN_LANGUAGES = new Set(['hi', 'ta', 'te', 'ml', 'kn', 'bn', 'mr', 'pa', 'gu', 'or']);

function getLanguageDisplayName(code: string | undefined): string {
  if (!code) return '';
  try {
    const dn = new Intl.DisplayNames(['en'], { type: 'language' });
    return dn.of(code) || code.toUpperCase();
  } catch {
    return code.toUpperCase();
  }
}

function getCountryDisplayName(code: string | undefined): string {
  if (!code) return '';
  try {
    const dn = new Intl.DisplayNames(['en'], { type: 'region' });
    return dn.of(code) || code.toUpperCase();
  } catch {
    return code.toUpperCase();
  }
}

function computeIndustryAffinity(
  seedLang: string,
  seedCountries: string[],
  candLang: string,
  candCountries: string[]
): { score: number; sameLanguage: boolean; sameCountry: boolean; sameRegion: boolean; penalty: number } {
  const seedLangNorm = (seedLang || '').toLowerCase();
  const candLangNorm = (candLang || '').toLowerCase();
  const sameLanguage = Boolean(seedLangNorm && candLangNorm && seedLangNorm === candLangNorm);

  const seedCountrySet = new Set(seedCountries.map((c) => c.toUpperCase()));
  const candCountryUpper = candCountries.map((c) => c.toUpperCase());
  const sameCountry = candCountryUpper.some((c) => seedCountrySet.has(c));

  const bothIndianLang =
    INDIAN_LANGUAGES.has(seedLangNorm) && INDIAN_LANGUAGES.has(candLangNorm);

  const seedRegions = new Set(
    seedCountries.map((c) => COUNTRY_REGION_MAP[c.toUpperCase()]).filter(Boolean)
  );
  const sameRegion =
    bothIndianLang ||
    candCountryUpper.some((c) => {
      const r = COUNTRY_REGION_MAP[c];
      return Boolean(r && seedRegions.has(r));
    });

  if (sameLanguage && sameCountry) {
    return { score: 1.0, sameLanguage, sameCountry, sameRegion: true, penalty: 0 };
  }
  if (sameLanguage) {
    return { score: 0.85, sameLanguage, sameCountry, sameRegion, penalty: 0 };
  }
  if (sameCountry || bothIndianLang) {
    return { score: 0.72, sameLanguage, sameCountry, sameRegion: true, penalty: 0 };
  }
  if (sameRegion) {
    return { score: 0.5, sameLanguage, sameCountry, sameRegion: true, penalty: 0.04 };
  }
  // Cross-industry titles are still allowed, just ranked gently lower so the seed's industry leads
  return { score: 0.05, sameLanguage: false, sameCountry: false, sameRegion: false, penalty: 0.14 };
}

function tokenizeOverview(text: string | undefined): Set<string> {
  if (!text) return new Set();
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w));
  return new Set(tokens);
}

function normalizeTitleRoot(title: string): string {
  return title
    .toLowerCase()
    .replace(/[:\-–—].*$/, '')
    .replace(/\b(part|chapter|season|volume|vol|episode|ii|iii|iv|v|\d+)\b/g, '')
    .replace(/[^a-z0-9\s]/g, '')
    .trim();
}

function jaccardSet<T>(a: Set<T>, b: Set<T>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const item of a) {
    if (b.has(item)) inter += 1;
  }
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}

function bayesianQuality(item: TmdbMediaItem, isRegional = false): number {
  const isTv = item.media_type === 'tv';
  const m = isRegional ? (isTv ? 25 : 45) : isTv ? 100 : 250;
  const C = isRegional ? 6.2 : isTv ? 7.0 : 6.8;
  const v = Math.max(0, item.vote_count || 0);
  const R = Math.max(0, Math.min(10, item.vote_average || 0));
  const weighted = (v / (v + m)) * R + (m / (v + m)) * C;
  // Map roughly [5.0 .. 9.0] -> [0 .. 1]
  return Math.max(0, Math.min(1, (weighted - 5.0) / 4.0));
}

function popularityNorm(pop: number): number {
  if (!pop || pop <= 0) return 0.25;
  return Math.max(0, Math.min(1, Math.log10(pop + 1) / 2.4));
}

function releaseDecade(dateStr: string | null | undefined): string | null {
  const m = dateStr?.match(/^(\d{4})/);
  if (!m) return null;
  const y = Number(m[1]);
  if (!Number.isFinite(y) || y < 1880 || y > 2100) return null;
  return `${Math.floor(y / 10) * 10}s`;
}

function releaseYearNum(dateStr: string | null | undefined): number | null {
  const m = dateStr?.match(/^(\d{4})/);
  if (!m) return null;
  const y = Number(m[1]);
  return Number.isFinite(y) ? y : null;
}

export interface TasteProfile {
  watchedCount: number;
  confidence: number; // 0..1 smoothly scaled by number of watched titles
  genreWeights: Map<number, number>;
  rawGenreCounts: Map<number, number>;
  genreNames: Map<number, string>;
  genreToTitles: Map<number, string[]>;
  keywordWeights: Map<number, number>;
  keywordNames: Map<number, string>;
  keywordToTitles: Map<number, string[]>;
  castWeights: Map<number, number>;
  castNames: Map<number, string>;
  castToTitles: Map<number, string[]>;
  directorWeights: Map<number, number>;
  directorNames: Map<number, string>;
  directorToTitles: Map<number, string[]>;
  writerWeights: Map<number, number>;
  writerNames: Map<number, string>;
  writerToTitles: Map<number, string[]>;
  languageWeights: Map<string, number>;
  countryWeights: Map<string, number>;
  decadeWeights: Map<string, number>;
  movieShare: number;
  tvShare: number;
  topGenreIds: number[];
  topKeywords: Array<{ id: number; name: string; weight: number }>;
  topDirectors: Array<{ id: number; name: string; weight: number }>;
}

function bumpMap(map: Map<number, number>, key: number, amount = 1): void {
  map.set(key, (map.get(key) || 0) + amount);
}

function bumpStrMap(map: Map<string, number>, key: string, amount = 1): void {
  map.set(key, (map.get(key) || 0) + amount);
}

function pushTitle(map: Map<number, string[]>, key: number, title: string): void {
  const list = map.get(key) || [];
  if (!list.includes(title)) list.push(title);
  map.set(key, list);
}

export function buildTasteProfile(
  watchedTitles: WatchedUniqueTitle[],
  metadataMap: Record<string, TmdbDetailedMetadata>
): TasteProfile {
  const rawGenreCounts = new Map<number, number>();
  const genreNames = new Map<number, string>();
  const genreToTitles = new Map<number, string[]>();

  const rawKeywordCounts = new Map<number, number>();
  const keywordNames = new Map<number, string>();
  const keywordToTitles = new Map<number, string[]>();

  const rawCastCounts = new Map<number, number>();
  const castNames = new Map<number, string>();
  const castToTitles = new Map<number, string[]>();

  const rawDirectorCounts = new Map<number, number>();
  const directorNames = new Map<number, string>();
  const directorToTitles = new Map<number, string[]>();

  const rawWriterCounts = new Map<number, number>();
  const writerNames = new Map<number, string>();
  const writerToTitles = new Map<number, string[]>();

  const languageCounts = new Map<string, number>();
  const countryCounts = new Map<string, number>();
  const decadeCounts = new Map<string, number>();

  let movies = 0;
  let tv = 0;

  for (const w of watchedTitles) {
    if (w.media_type === 'movie') movies += 1;
    else tv += 1;

    const decade = releaseDecade(w.release_date);
    if (decade) bumpStrMap(decadeCounts, decade, 1);

    const meta = metadataMap[w.key];
    if (!meta) continue;

    if (meta.original_language) {
      bumpStrMap(languageCounts, meta.original_language, 1);
    }

    for (const c of meta.production_countries || []) {
      bumpStrMap(countryCounts, c.iso_3166_1, 1);
    }

    for (const g of meta.genres || []) {
      bumpMap(rawGenreCounts, g.id, 1);
      genreNames.set(g.id, g.name);
      pushTitle(genreToTitles, g.id, w.title);
    }

    // Keywords are weighted heavily because themes distinguish taste far better than broad genres
    for (const kw of meta.keywords || []) {
      bumpMap(rawKeywordCounts, kw.id, 1);
      keywordNames.set(kw.id, kw.name);
      pushTitle(keywordToTitles, kw.id, w.title);
    }

    for (let i = 0; i < (meta.cast || []).length; i += 1) {
      const person = meta.cast[i];
      // Give top-billed actors slightly higher signal
      const weight = i < 3 ? 1.0 : i < 6 ? 0.7 : 0.45;
      bumpMap(rawCastCounts, person.id, weight);
      castNames.set(person.id, person.name);
      pushTitle(castToTitles, person.id, w.title);
    }

    for (const person of meta.directors || []) {
      bumpMap(rawDirectorCounts, person.id, 1.25);
      directorNames.set(person.id, person.name);
      pushTitle(directorToTitles, person.id, w.title);
    }

    for (const person of meta.writers || []) {
      bumpMap(rawWriterCounts, person.id, 1.0);
      writerNames.set(person.id, person.name);
      pushTitle(writerToTitles, person.id, w.title);
    }
  }

  // Apply log1p saturation damping so repeated generic genres don't drown out subtle patterns
  const normalizeNumMap = (
    raw: Map<number, number>,
    damping?: Record<number, number>
  ): Map<number, number> => {
    const damped = new Map<number, number>();
    let maxVal = 0;
    for (const [k, v] of raw.entries()) {
      const d = damping?.[k] ?? 1.0;
      const val = Math.log1p(v) * d;
      damped.set(k, val);
      if (val > maxVal) maxVal = val;
    }
    const norm = new Map<number, number>();
    if (maxVal > 0) {
      for (const [k, v] of damped.entries()) {
        norm.set(k, v / maxVal);
      }
    }
    return norm;
  };

  const normalizeStrMap = (raw: Map<string, number>): Map<string, number> => {
    const damped = new Map<string, number>();
    let maxVal = 0;
    for (const [k, v] of raw.entries()) {
      const val = Math.log1p(v);
      damped.set(k, val);
      if (val > maxVal) maxVal = val;
    }
    const norm = new Map<string, number>();
    if (maxVal > 0) {
      for (const [k, v] of damped.entries()) {
        norm.set(k, v / maxVal);
      }
    }
    return norm;
  };

  const genreWeights = normalizeNumMap(rawGenreCounts, BROAD_GENRE_DAMPING);
  const keywordWeights = normalizeNumMap(rawKeywordCounts);
  const castWeights = normalizeNumMap(rawCastCounts);
  const directorWeights = normalizeNumMap(rawDirectorCounts);
  const writerWeights = normalizeNumMap(rawWriterCounts);

  const total = watchedTitles.length;
  const topGenreIds = Array.from(genreWeights.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([id]) => id);

  const topKeywords = Array.from(keywordWeights.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([id, weight]) => ({ id, name: keywordNames.get(id) || '', weight }));

  const topDirectors = Array.from(directorWeights.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([id, weight]) => ({ id, name: directorNames.get(id) || '', weight }));

  return {
    watchedCount: total,
    confidence: Math.min(1, total / 6),
    genreWeights,
    rawGenreCounts,
    genreNames,
    genreToTitles,
    keywordWeights,
    keywordNames,
    keywordToTitles,
    castWeights,
    castNames,
    castToTitles,
    directorWeights,
    directorNames,
    directorToTitles,
    writerWeights,
    writerNames,
    writerToTitles,
    languageWeights: normalizeStrMap(languageCounts),
    countryWeights: normalizeStrMap(countryCounts),
    decadeWeights: normalizeStrMap(decadeCounts),
    movieShare: total > 0 ? movies / total : 0.5,
    tvShare: total > 0 ? tv / total : 0.5,
    topGenreIds,
    topKeywords,
    topDirectors,
  };
}

interface CandidateBucket {
  item: TmdbMediaItem;
  sources: Set<string>;
  seedRecRank: number | null; // lower = higher from TMDB recs
  fromSimilar: boolean;
  fromBridgeTitle: string | null;
  fromDiscover: boolean;
}

function findBridgeTitles(
  seed: TmdbMediaItem,
  seedMeta: TmdbDetailedMetadata | null,
  watchedTitles: WatchedUniqueTitle[],
  metadataMap: Record<string, TmdbDetailedMetadata>,
  maxCount = 2
): WatchedUniqueTitle[] {
  const seedKey = mediaKey(seed.media_type, seed.id);
  const seedGenres = new Set(seedMeta?.genres.map((g) => g.id) ?? seed.genre_ids ?? []);
  const seedKeywords = new Set(seedMeta?.keywords.map((k) => k.id) ?? []);
  const seedDirectors = new Set(seedMeta?.directors.map((p) => p.id) ?? []);
  const seedCast = new Set(seedMeta?.cast.map((p) => p.id) ?? []);
  const seedTokens = tokenizeOverview(seedMeta?.overview ?? seed.overview);

  const scored = watchedTitles
    .filter((w) => w.key !== seedKey)
    .map((w) => {
      const m = metadataMap[w.key];
      let s = 0;
      if (m) {
        s += 0.32 * jaccardSet(seedGenres, new Set(m.genres.map((g) => g.id)));
        s += 0.36 * jaccardSet(seedKeywords, new Set(m.keywords.map((k) => k.id)));
        s += 0.14 * jaccardSet(seedDirectors, new Set(m.directors.map((p) => p.id)));
        s += 0.08 * jaccardSet(seedCast, new Set(m.cast.map((p) => p.id)));
        s += 0.10 * jaccardSet(seedTokens, tokenizeOverview(m.overview));
      }
      if (w.media_type === seed.media_type) s += 0.04;
      return { w, s };
    })
    .filter((entry) => entry.s > 0.06)
    .sort((a, b) => b.s - a.s);

  return scored.slice(0, maxCount).map((e) => e.w);
}

export interface HybridEngineOptions {
  seed: TmdbMediaItem;
  seedMeta: TmdbDetailedMetadata | null;
  watchedTitles: WatchedUniqueTitle[];
  metadataMap: Record<string, TmdbDetailedMetadata>;
  excludeKeys?: Set<string>;
  bypassCache?: boolean;
  signal?: AbortSignal;
  targetCount?: number;
  onProgress?: (stage: string) => void;
}

export interface HybridEngineOutput {
  recommendations: ScoredRecommendation[];
  tasteProfile: TasteProfile;
  bridgeTitlesUsed: string[];
  candidatePoolSize: number;
  enrichedCount: number;
}

export async function generateHybridRecommendations(
  opts: HybridEngineOptions
): Promise<HybridEngineOutput> {
  const {
    seed,
    seedMeta,
    watchedTitles,
    metadataMap,
    excludeKeys = new Set<string>(),
    bypassCache = false,
    signal,
    targetCount = 16,
    onProgress,
  } = opts;

  const seedKey = mediaKey(seed.media_type, seed.id);
  const watchedKeys = new Set(watchedTitles.map((w) => w.key));
  const blockedKeys = new Set<string>([seedKey, ...watchedKeys, ...excludeKeys]);

  // 1. Ensure we have full seed metadata (keywords, credits, genres, directors)
  onProgress?.('Analyzing Starting Title Metadata...');
  let resolvedSeedMeta = seedMeta;
  if (!resolvedSeedMeta) {
    try {
      resolvedSeedMeta = await fetchMediaDetailedMetadata(seed.id, seed.media_type, signal);
    } catch {
      resolvedSeedMeta = null;
    }
  }

  // 2. Build taste profile from watched playlist titles (single source of truth)
  onProgress?.('Profiling Your Watched Watchlist Preferences...');
  const tasteProfile = buildTasteProfile(watchedTitles, metadataMap);
  const bridgeTitles = findBridgeTitles(seed, resolvedSeedMeta, watchedTitles, metadataMap, 2);

  // 3. Multi-source candidate pool generation
  onProgress?.('Gathering Candidates From TMDB...');
  const pool = new Map<string, CandidateBucket>();

  const register = (
    item: TmdbMediaItem,
    sourceLabel: string,
    extra?: { seedRecRank?: number; fromSimilar?: boolean; bridgeTitle?: string; fromDiscover?: boolean }
  ) => {
    const key = mediaKey(item.media_type, item.id);
    if (blockedKeys.has(key)) return;
    const existing = pool.get(key);
    if (existing) {
      existing.sources.add(sourceLabel);
      if (extra?.seedRecRank !== undefined) {
        existing.seedRecRank =
          existing.seedRecRank === null
            ? extra.seedRecRank
            : Math.min(existing.seedRecRank, extra.seedRecRank);
      }
      if (extra?.fromSimilar) existing.fromSimilar = true;
      if (extra?.bridgeTitle && !existing.fromBridgeTitle) {
        existing.fromBridgeTitle = extra.bridgeTitle;
      }
      if (extra?.fromDiscover) existing.fromDiscover = true;
    } else {
      pool.set(key, {
        item,
        sources: new Set([sourceLabel]),
        seedRecRank: extra?.seedRecRank ?? null,
        fromSimilar: Boolean(extra?.fromSimilar),
        fromBridgeTitle: extra?.bridgeTitle ?? null,
        fromDiscover: Boolean(extra?.fromDiscover),
      });
    }
  };

  const seedGenreIds =
    resolvedSeedMeta?.genres.map((g) => g.id) ?? seed.genre_ids ?? [];
  const primarySeedGenreId = seedGenreIds[0];
  const seedTopKeywordIds =
    resolvedSeedMeta?.keywords.slice(0, 3).map((k) => k.id) ?? [];
  const seedLangCode = (
    resolvedSeedMeta?.original_language ??
    seed.original_language ??
    ''
  ).toLowerCase();
  const seedCountryCodes = (resolvedSeedMeta?.production_countries ?? []).map(
    (c) => c.iso_3166_1
  );
  const primarySeedCountry = seedCountryCodes[0] || '';
  const isNonEnglishSeed = Boolean(seedLangCode && seedLangCode !== 'en');

  const tasks: Array<Promise<void>> = [
    // Source A: Seed Recommendations page 1 & 2
    fetchRecommendationsPage(seed.id, seed.media_type, 1, signal, bypassCache)
      .then((res) => {
        res.items.forEach((item, idx) =>
          register(item, 'seed_rec', { seedRecRank: idx })
        );
      })
      .catch(() => undefined),

    fetchRecommendationsPage(seed.id, seed.media_type, 2, signal, bypassCache)
      .then((res) => {
        res.items.forEach((item, idx) =>
          register(item, 'seed_rec', { seedRecRank: 20 + idx })
        );
      })
      .catch(() => undefined),

    // Source B: Seed Similar titles page 1
    fetchSimilarPage(seed.id, seed.media_type, 1, signal, bypassCache)
      .then((res) => {
        res.items.forEach((item) => register(item, 'seed_sim', { fromSimilar: true }));
      })
      .catch(() => undefined),
  ];

  // Source P1: SEED DIRECTOR'S / CREATOR'S FILMOGRAPHY (dynamic ensemble & style signal!)
  for (const dir of (resolvedSeedMeta?.directors || []).slice(0, 2)) {
    tasks.push(
      fetchPersonCombinedCredits(dir.id, signal)
        .then((credits) => {
          credits
            .filter(
              (c) =>
                c.item.media_type === seed.media_type &&
                c.roles.some((r) => r === 'director' || r === 'creator')
            )
            .slice(0, 18)
            .forEach((c) =>
              register(c.item, `seed_director:${dir.name}`, { fromDiscover: false })
            );
        })
        .catch(() => undefined)
    );
  }

  // Source P2: TOP 3 LEAD CAST FILMOGRAPHIES (catches ensemble comedies & iconic pairings like Akshay/Paresh/Priyadarshan!)
  for (const actor of (resolvedSeedMeta?.cast || []).slice(0, 3)) {
    tasks.push(
      fetchPersonCombinedCredits(actor.id, signal)
        .then((credits) => {
          credits
            .filter((c) => c.item.media_type === seed.media_type)
            .slice(0, 18)
            .forEach((c) =>
              register(c.item, `seed_cast:${actor.name}`, { fromDiscover: false })
            );
        })
        .catch(() => undefined)
    );
  }

  // Source C0: PRIMARY GENRE + EXACT LANGUAGE (popularity & vote_count find iconic crowd-pleasers like Hera Pheri, Welcome, Hungama!)
  if (seedLangCode && primarySeedGenreId) {
    tasks.push(
      discoverMedia(
        seed.media_type,
        {
          with_original_language: seedLangCode,
          with_genres: String(primarySeedGenreId),
          sort_by: 'vote_count.desc',
          vote_count_gte: isNonEnglishSeed ? 10 : 150,
          vote_average_gte: isNonEnglishSeed ? 5.6 : 6.2,
          page: 1,
        },
        signal,
        bypassCache
      )
        .then((items) => {
          items.forEach((item) =>
            register(item, 'discover_industry_lang', { fromDiscover: true })
          );
        })
        .catch(() => undefined)
    );

    tasks.push(
      discoverMedia(
        seed.media_type,
        {
          with_original_language: seedLangCode,
          with_genres: seedGenreIds.slice(0, 2).join(',') || String(primarySeedGenreId),
          sort_by: 'popularity.desc',
          vote_count_gte: isNonEnglishSeed ? 5 : 100,
          vote_average_gte: isNonEnglishSeed ? 5.4 : 6.0,
          page: 1,
        },
        signal,
        bypassCache
      )
        .then((items) => {
          items.forEach((item) =>
            register(item, 'discover_industry_quality', { fromDiscover: true })
          );
        })
        .catch(() => undefined)
    );
  } else if (seedLangCode) {
    tasks.push(
      discoverMedia(
        seed.media_type,
        {
          with_original_language: seedLangCode,
          sort_by: 'popularity.desc',
          vote_count_gte: isNonEnglishSeed ? 10 : 150,
          vote_average_gte: isNonEnglishSeed ? 5.8 : 6.2,
          page: 1,
        },
        signal,
        bypassCache
      )
        .then((items) => {
          items.forEach((item) =>
            register(item, 'discover_industry_lang', { fromDiscover: true })
          );
        })
        .catch(() => undefined)
    );
  }

  // Source C1: Country-wide same-primary-genre discover (e.g. Hindi comedy also discovers acclaimed regional Indian comedies)
  if (primarySeedCountry && primarySeedGenreId) {
    tasks.push(
      discoverMedia(
        seed.media_type,
        {
          with_origin_country: primarySeedCountry,
          with_genres: String(primarySeedGenreId),
          sort_by: 'vote_count.desc',
          vote_count_gte: isNonEnglishSeed ? 15 : 220,
          vote_average_gte: isNonEnglishSeed ? 6.0 : 6.4,
          page: 1,
        },
        signal,
        bypassCache
      )
        .then((items) => {
          items.forEach((item) =>
            register(item, 'discover_industry_country', { fromDiscover: true })
          );
        })
        .catch(() => undefined)
    );
  }

  // Source C2: Keyword/theme discover aligned to the seed's language
  if (seedTopKeywordIds.length > 0) {
    tasks.push(
      discoverMedia(
        seed.media_type,
        {
          with_keywords: seedTopKeywordIds.join('|'),
          with_original_language: seedLangCode || undefined,
          sort_by: 'vote_average.desc',
          vote_count_gte: isNonEnglishSeed ? 8 : 100,
          vote_average_gte: isNonEnglishSeed ? 5.8 : 6.5,
          page: 1,
        },
        signal,
        bypassCache
      )
        .then((items) => {
          items.forEach((item) => register(item, 'discover_theme', { fromDiscover: true }));
        })
        .catch(() => undefined)
    );
  }

  // Source E: Recommendations from up to 2 most compatible watched bridge titles
  for (const bridge of bridgeTitles) {
    tasks.push(
      fetchRecommendationsPage(bridge.tmdb_id, bridge.media_type, 1, signal, bypassCache)
        .then((res) => {
          res.items.slice(0, 14).forEach((item) =>
            register(item, `bridge:${bridge.title}`, { bridgeTitle: bridge.title })
          );
        })
        .catch(() => undefined)
    );
  }

  await Promise.allSettled(tasks);

  const rawCandidates = Array.from(pool.values());
  const viable =
    rawCandidates.length > 18
      ? rawCandidates.filter(
          (c) =>
            c.item.vote_count >= (isNonEnglishSeed ? 5 : 15) ||
            c.sources.size >= 2
        )
      : rawCandidates;

  // Count how many strong same-industry candidates we have so we can rank strictly when abundant
  const sameLangPoolCount = viable.filter(
    (c) =>
      seedLangCode &&
      (c.item.original_language || '').toLowerCase() === seedLangCode
  ).length;
  const strongIndustryPool = sameLangPoolCount >= 10;

  // Pre-score cheaply to pick the best ~40 candidates for deep metadata enrichment
  const seedGenreSet = new Set(seedGenreIds);
  const seedTokens = tokenizeOverview(resolvedSeedMeta?.overview ?? seed.overview);

  const preRanked = viable
    .map((bucket) => {
      const cGenres = new Set(bucket.item.genre_ids || []);
      const hasPrimaryGenre =
        primarySeedGenreId !== undefined && cGenres.has(primarySeedGenreId);
      const genreOverlap = jaccardSet(seedGenreSet, cGenres);
      const overviewOverlap = jaccardSet(seedTokens, tokenizeOverview(bucket.item.overview));
      const candLang = (bucket.item.original_language || '').toLowerCase();
      const candIsRegional = Boolean(candLang && candLang !== 'en');
      const qual = bayesianQuality(bucket.item, candIsRegional);

      const hasSeedDirSource = Array.from(bucket.sources).some((s) =>
        s.startsWith('seed_director:')
      );
      const castSourceHits = Array.from(bucket.sources).filter((s) =>
        s.startsWith('seed_cast:')
      ).length;
      const sourceBoost = Math.min(1, (bucket.sources.size - 1) * 0.28);
      const rankBoost =
        bucket.seedRecRank !== null ? Math.max(0, 1 - bucket.seedRecRank / 35) : 0;

      const langPreBoost =
        seedLangCode && candLang === seedLangCode
          ? 0.34
          : INDIAN_LANGUAGES.has(seedLangCode) && INDIAN_LANGUAGES.has(candLang)
            ? 0.18
            : bucket.sources.has('discover_industry_country')
              ? 0.2
              : 0;

      const pre =
        0.18 * rankBoost +
        0.16 * genreOverlap +
        (hasPrimaryGenre ? 0.18 : -0.1) +
        (hasSeedDirSource ? 0.22 : 0) +
        Math.min(0.24, castSourceHits * 0.11) +
        0.06 * overviewOverlap +
        0.14 * qual +
        0.1 * sourceBoost +
        langPreBoost;
      return { bucket, pre };
    })
    .sort((a, b) => b.pre - a.pre)
    .slice(0, 40);

  // 4. Deep metadata enrichment (keywords, cast, directors, writers, countries) — bounded concurrency & cached
  onProgress?.('Scoring Themes, Cast, And Taste Compatibility...');
  const enrichedMeta = new Map<string, TmdbDetailedMetadata | null>();
  let enrichedCount = 0;

  const toFetch: CandidateBucket[] = [];
  for (const { bucket } of preRanked) {
    const key = mediaKey(bucket.item.media_type, bucket.item.id);
    const cached = getCachedMediaMetadata(bucket.item.id, bucket.item.media_type);
    if (cached && Array.isArray(cached.keywords) && Array.isArray(cached.directors)) {
      enrichedMeta.set(key, cached);
    } else {
      toFetch.push(bucket);
    }
  }

  const CONCURRENCY = 4;
  for (let i = 0; i < toFetch.length; i += CONCURRENCY) {
    if (signal?.aborted) break;
    const chunk = toFetch.slice(i, i + CONCURRENCY);
    const results = await Promise.allSettled(
      chunk.map((b) => fetchMediaDetailedMetadata(b.item.id, b.item.media_type, signal))
    );
    results.forEach((res, idx) => {
      const b = chunk[idx];
      const key = mediaKey(b.item.media_type, b.item.id);
      if (res.status === 'fulfilled') {
        enrichedMeta.set(key, res.value);
        enrichedCount += 1;
      } else {
        enrichedMeta.set(key, null);
      }
    });
  }

  // 5. Full Weighted Hybrid Scoring + Grounded Explanations
  const seedKeywords = new Set(resolvedSeedMeta?.keywords.map((k) => k.id) ?? []);
  const seedKeywordNames = new Map(
    (resolvedSeedMeta?.keywords ?? []).map((k) => [k.id, k.name])
  );
  const seedDirectors = new Set(resolvedSeedMeta?.directors.map((p) => p.id) ?? []);
  const seedCast = new Set(resolvedSeedMeta?.cast.map((p) => p.id) ?? []);
  const seedWriters = new Set(resolvedSeedMeta?.writers.map((p) => p.id) ?? []);
  const seedYear = releaseYearNum(resolvedSeedMeta?.release_date ?? seed.release_date);
  const seedLang = resolvedSeedMeta?.original_language ?? seed.original_language;
  const seedCountries = (resolvedSeedMeta?.production_countries ?? []).map(
    (c) => c.iso_3166_1
  );

  const conf = tasteProfile.confidence;
  const wIndustry = 0.24; // Dynamic film industry / country / language alignment
  const wTaste = 0.22 * conf;
  const wSeed = 0.34 - 0.08 * conf;
  const wQuality = 0.14;
  const wPop = 0.06;
  const wSum = wIndustry + wSeed + wTaste + wQuality + wPop;

  const scoredAll: ScoredRecommendation[] = preRanked.map(({ bucket }) => {
    const item = bucket.item;
    const key = mediaKey(item.media_type, item.id);
    const meta = enrichedMeta.get(key) ?? null;

    const cGenres = meta ? meta.genres.map((g) => g.id) : item.genre_ids || [];
    const cGenreSet = new Set(cGenres);
    const cKeywords = new Set(meta?.keywords.map((k) => k.id) ?? []);
    const cDirectors = new Set(meta?.directors.map((p) => p.id) ?? []);
    const cCast = new Set(meta?.cast.map((p) => p.id) ?? []);
    const cWriters = new Set(meta?.writers.map((p) => p.id) ?? []);
    const cTokens = tokenizeOverview(meta?.overview ?? item.overview);
    const cLang = meta?.original_language ?? item.original_language;
    const cDecade = releaseDecade(meta?.release_date ?? item.release_date);
    const cYear = releaseYearNum(meta?.release_date ?? item.release_date);

    // ---- Seed Similarity [0..1] ----
    const recSignal =
      bucket.seedRecRank !== null ? Math.max(0, 1 - bucket.seedRecRank / 38) : 0;
    const simSignal = bucket.fromSimilar ? 0.5 : 0;
    const tmdbSeedLink = Math.max(recSignal, simSignal);
    const hasPrimaryGenre =
      primarySeedGenreId !== undefined && cGenreSet.has(primarySeedGenreId);
    const genreSim = jaccardSet(seedGenreSet, cGenreSet);
    const kwSim = jaccardSet(seedKeywords, cKeywords);

    let sharedCastNames: string[] = [];
    if (meta?.cast) {
      sharedCastNames = meta.cast
        .filter((p) => seedCast.has(p.id))
        .map((p) => p.name);
    }
    const sharedDirectorNames: string[] = [];
    if (meta?.directors) {
      for (const d of meta.directors) {
        if (seedDirectors.has(d.id)) sharedDirectorNames.push(d.name);
      }
    }

    const directorMatch = sharedDirectorNames.length > 0 ? 1 : 0;
    // Ensemble synergy: 2+ shared cast members is a MASSIVE real indicator (e.g. Hera Pheri / Bhagam Bhag / Welcome)
    const castSynergy =
      sharedCastNames.length >= 3
        ? 1.0
        : sharedCastNames.length === 2
          ? 0.78
          : sharedCastNames.length === 1
            ? 0.34
            : 0;
    const writerSim = jaccardSet(seedWriters, cWriters);
    const tokenSim = jaccardSet(seedTokens, cTokens);
    const eraMatch =
      seedYear && cYear ? Math.max(0, 1 - Math.abs(seedYear - cYear) / 28) : 0.4;

    const seedScore = Math.min(
      1,
      0.22 * tmdbSeedLink +
        0.18 * genreSim +
        (hasPrimaryGenre ? 0.14 : 0) +
        0.16 * directorMatch +
        0.15 * castSynergy +
        0.09 * kwSim +
        0.03 * writerSim +
        0.03 * tokenSim +
        0.02 * eraMatch
    );

    // ---- Personal Taste Compatibility [0..1] ----
    let tasteScore = 0;
    let matchedTasteGenreNames: string[] = [];
    let matchedTasteKeywords: Array<{ name: string; title: string; weight: number }> = [];
    let matchedTasteDirectors: Array<{ name: string; title: string }> = [];
    let matchedTasteCast: Array<{ name: string; title: string }> = [];

    if (tasteProfile.watchedCount > 0) {
      const gAffVals = cGenres
        .map((id) => ({ id, w: tasteProfile.genreWeights.get(id) || 0 }))
        .filter((x) => x.w > 0)
        .sort((a, b) => b.w - a.w);
      const genreAff =
        gAffVals.length > 0
          ? gAffVals.slice(0, 3).reduce((s, x) => s + x.w, 0) /
            Math.min(3, Math.max(1, cGenres.length))
          : 0;
      matchedTasteGenreNames = gAffVals
        .slice(0, 2)
        .map((x) => tasteProfile.genreNames.get(x.id) || '')
        .filter(Boolean);

      const kwAffVals: Array<{ id: number; w: number }> = [];
      for (const kwId of cKeywords) {
        const w = tasteProfile.keywordWeights.get(kwId) || 0;
        if (w > 0) kwAffVals.push({ id: kwId, w });
      }
      kwAffVals.sort((a, b) => b.w - a.w);
      const kwAff =
        kwAffVals.length > 0
          ? Math.min(1, kwAffVals.slice(0, 4).reduce((s, x) => s + x.w, 0) / 2.2)
          : 0;
      matchedTasteKeywords = kwAffVals.slice(0, 2).map((x) => ({
        name: tasteProfile.keywordNames.get(x.id) || '',
        title: tasteProfile.keywordToTitles.get(x.id)?.[0] || '',
        weight: x.w,
      }));

      for (const dId of cDirectors) {
        if ((tasteProfile.directorWeights.get(dId) || 0) > 0) {
          matchedTasteDirectors.push({
            name: tasteProfile.directorNames.get(dId) || '',
            title: tasteProfile.directorToTitles.get(dId)?.[0] || '',
          });
        }
      }

      for (const actorId of cCast) {
        if ((tasteProfile.castWeights.get(actorId) || 0) > 0) {
          matchedTasteCast.push({
            name: tasteProfile.castNames.get(actorId) || '',
            title: tasteProfile.castToTitles.get(actorId)?.[0] || '',
          });
        }
      }

      const dirAff = matchedTasteDirectors.length > 0 ? 1 : 0;
      const castAff = Math.min(1, matchedTasteCast.length * 0.55);
      const langAff = cLang ? tasteProfile.languageWeights.get(cLang) || 0 : 0;
      const countryAff =
        meta?.production_countries?.reduce(
          (best, c) => Math.max(best, tasteProfile.countryWeights.get(c.iso_3166_1) || 0),
          0
        ) || 0;
      const decAff = cDecade ? tasteProfile.decadeWeights.get(cDecade) || 0 : 0;
      const bridgeBonus = bucket.fromBridgeTitle ? 0.85 : 0;

      tasteScore = Math.min(
        1,
        0.24 * genreAff +
          0.26 * kwAff +
          0.14 * dirAff +
          0.09 * castAff +
          0.06 * langAff +
          0.04 * countryAff +
          0.05 * decAff +
          0.12 * bridgeBonus
      );
    }

    const candIsRegional = Boolean(cLang && cLang.toLowerCase() !== 'en');
    const qualityScore = bayesianQuality(item, candIsRegional);
    const popScore = popularityNorm(meta?.popularity ?? 0);
    const candCountries = (meta?.production_countries ?? []).map((c) => c.iso_3166_1);
    const industry = computeIndustryAffinity(
      seedLang,
      seedCountries,
      cLang,
      candCountries
    );

    // Dynamic penalty if unrelated industry/language OR missing the seed's primary genre
    const industryPenalty = strongIndustryPool
      ? industry.sameLanguage
        ? 0
        : industry.sameCountry
          ? 0.06
          : industry.sameRegion
            ? 0.14
            : 0.28
      : industry.penalty;
    const primaryGenrePenalty = hasPrimaryGenre ? 0 : 0.16;

    const rawCombined =
      (wIndustry * industry.score +
        wSeed * seedScore +
        wTaste * tasteScore +
        wQuality * qualityScore +
        wPop * popScore) /
      wSum;
    const combined = Math.max(0.05, rawCombined - industryPenalty - primaryGenrePenalty);

    // ---- Grounded Explanations (strictly based on real matched metadata) ----
    const reasons: string[] = [];

    // 0. Industry / Country / Language alignment explanation
    const seedCountryLabel = getCountryDisplayName(seedCountries[0]);
    const candLangLabel = getLanguageDisplayName(cLang);
    if (industry.sameLanguage && industry.sameCountry && seedCountryLabel) {
      reasons.push(
        `Same ${seedCountryLabel} ${candLangLabel} Industry As ${seed.title}`
      );
    } else if (industry.sameCountry && seedCountryLabel) {
      reasons.push(
        `From ${seedCountryLabel} Cinema${candLangLabel ? ` (${candLangLabel})` : ''}`
      );
    } else if (industry.sameLanguage && candLangLabel) {
      reasons.push(
        `Same ${candLangLabel}-Language Storytelling As ${seed.title}`
      );
    }

    // 1. Seed director / creator match
    if (sharedDirectorNames.length > 0 && reasons.length < 3) {
      reasons.push(
        `${item.media_type === 'tv' ? 'Created By' : 'Directed By'} ${sharedDirectorNames[0]} (Same As ${seed.title})`
      );
    }

    // 2. Seed ensemble cast synergy
    if (sharedCastNames.length >= 2 && reasons.length < 3) {
      reasons.push(
        `Shares ${sharedCastNames.length} Cast Members (${sharedCastNames.slice(0, 2).join(', ')})`
      );
    } else if (sharedCastNames.length === 1 && reasons.length < 3 && directorMatch === 0) {
      reasons.push(`Features ${sharedCastNames[0]} From ${seed.title}`);
    }

    // 3. Seed keyword/theme overlap (Title Case!)
    const sharedSeedKwNames: string[] = [];
    for (const kwId of cKeywords) {
      if (seedKeywords.has(kwId)) {
        const name = seedKeywordNames.get(kwId);
        if (name) sharedSeedKwNames.push(toTitleCase(name));
      }
      if (sharedSeedKwNames.length >= 2) break;
    }

    if (matchedTasteDirectors.length > 0 && matchedTasteDirectors[0].name && reasons.length < 3) {
      const d = matchedTasteDirectors[0];
      if (!sharedDirectorNames.includes(d.name)) {
        reasons.push(
          `${item.media_type === 'tv' ? 'Created By' : 'Directed By'} ${d.name}${
            d.title ? ` (${d.title} In Your Watched Lists)` : ''
          }`
        );
      }
    }

    if (sharedSeedKwNames.length > 0 && reasons.length < 3) {
      reasons.push(
        `Shares Themes (${sharedSeedKwNames.join(', ')}) With ${seed.title}`
      );
    } else if (bucket.seedRecRank !== null && bucket.seedRecRank < 12 && reasons.length < 3) {
      reasons.push(
        `Strong TMDB Viewer Overlap With ${seed.title}`
      );
    }

    if (matchedTasteKeywords.length > 0 && matchedTasteKeywords[0].name && reasons.length < 3) {
      const tkName = toTitleCase(matchedTasteKeywords[0].name);
      if (!sharedSeedKwNames.includes(tkName)) {
        reasons.push(
          `Echoes "${tkName}" Themes You Watched${
            matchedTasteKeywords[0].title ? ` In ${matchedTasteKeywords[0].title}` : ''
          }`
        );
      }
    }

    if (matchedTasteCast.length > 0 && matchedTasteCast[0].name && reasons.length < 3) {
      const actor = matchedTasteCast[0];
      if (!sharedCastNames.includes(actor.name)) {
        reasons.push(
          `Features ${actor.name}${actor.title ? ` (From ${actor.title})` : ''}`
        );
      }
    }

    if (bucket.fromBridgeTitle && reasons.length < 3) {
      reasons.push(
        `Bridges ${seed.title} With ${bucket.fromBridgeTitle}`
      );
    }

    if (matchedTasteGenreNames.length > 0 && reasons.length < 2) {
      reasons.push(
        `Matches Your Affinity For ${matchedTasteGenreNames.join(' & ')}`
      );
    }

    if (reasons.length < 2 && item.vote_average >= 7.0 && item.vote_count >= 120) {
      reasons.push(
        `Community Rating: ${item.vote_average.toFixed(1)}/10 (${item.vote_count.toLocaleString()} Votes)`
      );
    }

    if (reasons.length === 0) {
      reasons.push(
        bucket.fromSimilar
          ? `Similar Genre And Tone Profile To ${seed.title}`
          : `Curated TMDB Discovery Aligned With ${seed.title}`
      );
    }

    // Badge classification
    let badge: RecommendationBadgeKind = 'seed';
    if (tasteProfile.watchedCount >= 1 && seedScore >= 0.36 && tasteScore >= 0.32) {
      badge = 'hybrid';
    } else if (tasteProfile.watchedCount >= 1 && tasteScore > seedScore + 0.08) {
      badge = 'taste';
    } else if (bucket.fromDiscover && popScore < 0.72) {
      badge = 'discovery';
    }

    return {
      item,
      meta,
      score: Math.round(Math.max(1, Math.min(99, combined * 100))),
      seedScore,
      tasteScore,
      qualityScore,
      badge,
      reasons: reasons.slice(0, 3),
      sources: Array.from(bucket.sources),
    };
  });

  // 6. Diversity Re-Ranking (MMR-lite): pick top quality diverse set
  scoredAll.sort((a, b) => b.score - a.score);
  const selected: ScoredRecommendation[] = [];
  const remaining = [...scoredAll];
  const seenTitleRoots = new Map<string, number>();
  const seenPrimaryGenre = new Map<number, number>();
  const seenDirector = new Map<number, number>();

  while (selected.length < targetCount && remaining.length > 0) {
    let bestIdx = 0;
    let bestAdjusted = -Infinity;

    for (let i = 0; i < remaining.length; i += 1) {
      const cand = remaining[i];
      let penalty = 0;

      const root = normalizeTitleRoot(cand.item.title);
      if (root.length >= 4 && (seenTitleRoots.get(root) || 0) >= 1) {
        penalty += 14; // Avoid franchise flooding
      }

      const primaryGenre = cand.meta?.genres[0]?.id ?? cand.item.genre_ids[0];
      if (primaryGenre !== undefined) {
        const gCount = seenPrimaryGenre.get(primaryGenre) || 0;
        if (gCount >= 4) penalty += (gCount - 3) * 4.5;
      }

      const leadDir = cand.meta?.directors[0]?.id;
      if (leadDir !== undefined) {
        const dCount = seenDirector.get(leadDir) || 0;
        const isSeedDir = seedDirectors.has(leadDir);
        // Let the starting title's own director shine across up to 4 signature picks before diversifying
        if (isSeedDir ? dCount >= 4 : dCount >= 2) {
          penalty += (dCount - (isSeedDir ? 3 : 1)) * 3.5;
        }
      }

      const adjusted = cand.score - penalty;
      if (adjusted > bestAdjusted) {
        bestAdjusted = adjusted;
        bestIdx = i;
      }
    }

    const [picked] = remaining.splice(bestIdx, 1);
    selected.push(picked);

    const root = normalizeTitleRoot(picked.item.title);
    if (root.length >= 4) {
      seenTitleRoots.set(root, (seenTitleRoots.get(root) || 0) + 1);
    }
    const primaryGenre = picked.meta?.genres[0]?.id ?? picked.item.genre_ids[0];
    if (primaryGenre !== undefined) {
      seenPrimaryGenre.set(primaryGenre, (seenPrimaryGenre.get(primaryGenre) || 0) + 1);
    }
    const leadDir = picked.meta?.directors[0]?.id;
    if (leadDir !== undefined) {
      seenDirector.set(leadDir, (seenDirector.get(leadDir) || 0) + 1);
    }
  }

  return {
    recommendations: selected,
    tasteProfile,
    bridgeTitlesUsed: bridgeTitles.map((b) => b.title),
    candidatePoolSize: rawCandidates.length,
    enrichedCount,
  };
}

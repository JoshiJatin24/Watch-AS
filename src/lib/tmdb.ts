import type {
  MediaType,
  PersonCreditItem,
  TmdbCountryRef,
  TmdbDetailedMetadata,
  TmdbEpisodeDetail,
  TmdbGenre,
  TmdbKeyword,
  TmdbMediaItem,
  TmdbPersonDetails,
  TmdbPersonRef,
  TmdbPersonSearchItem,
  TmdbSeasonDetails,
  TmdbSeasonSummary,
  TmdbTrailerItem,
} from '../types';
import { getTodayIstIso } from './dateTz';
import { isSupabaseConfigured, supabase } from './supabase';

const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p';
const PROXY_TIMEOUT_MS = 15000;
const MEMORY_CACHE_TTL_MS = 5 * 60 * 1000;
const META_STORAGE_KEY = 'watch_as_tmdb_meta_v2';
const META_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const memoryCache = new Map<string, { expiresAt: number; value: unknown }>();

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim().replace(/\/+$/, '') || '';
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || '';
const customProxyUrl = (import.meta.env.VITE_TMDB_PROXY_URL as string | undefined)?.trim().replace(/\/+$/, '') || '';

const TMDB_PROXY_URL =
  customProxyUrl ||
  (import.meta.env.DEV && typeof window !== 'undefined'
    ? `${window.location.origin}/__tmdb-proxy`
    : supabaseUrl
      ? `${supabaseUrl}/functions/v1/tmdb-proxy`
      : '');

export const isTmdbConfigured: boolean = isSupabaseConfigured && TMDB_PROXY_URL.length > 0;

export function getTmdbConfigMessage(): string {
  return 'TMDB proxy is not configured yet. Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env, store TMDB_READ_TOKEN in Supabase Edge Function secrets, and deploy supabase/functions/tmdb-proxy.';
}

export function getPosterUrl(
  path: string | null | undefined,
  size: 'w185' | 'w342' | 'w500' | 'w780' = 'w500'
): string | null {
  if (!path) return null;
  return `${TMDB_IMAGE_BASE}/${size}${path}`;
}

export function getBackdropUrl(
  path: string | null | undefined,
  size: 'w780' | 'w1280' | 'original' = 'w1280'
): string | null {
  if (!path) return null;
  return `${TMDB_IMAGE_BASE}/${size}${path}`;
}

export function getStillUrl(
  path: string | null | undefined,
  size: 'w185' | 'w300' | 'w500' = 'w300'
): string | null {
  if (!path) return null;
  return `${TMDB_IMAGE_BASE}/${size}${path}`;
}

export type TmdbErrorKind = 'config' | 'auth' | 'timeout' | 'http' | 'network' | 'invalid_response';

interface ProxyErrorBody {
  error?: string;
  code?: string;
  upstream_status?: number;
  status_message?: string;
}

export class TmdbApiError extends Error {
  status: number;
  kind: TmdbErrorKind;
  code?: string;

  constructor(message: string, status: number, kind: TmdbErrorKind, code?: string) {
    super(message);
    this.name = 'TmdbApiError';
    this.status = status;
    this.kind = kind;
    this.code = code;
  }
}

function logProxyDiagnostic(details: {
  endpoint: string;
  proxyUrl: string;
  status: number | null;
  kind: TmdbErrorKind;
  code?: string;
  errorName: string;
  errorMessage: string;
  elapsedMs: number;
  timedOut: boolean;
  aborted: boolean;
}): void {
  console.error('[WATCH AS][TMDB proxy]', details);
}

async function getAccessToken(): Promise<string> {
  if (!supabase) {
    throw new TmdbApiError(getTmdbConfigMessage(), 0, 'config', 'SUPABASE_UNCONFIGURED');
  }
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    throw new TmdbApiError(
      `Authentication error while preparing TMDB request: ${error.message}`,
      401,
      'auth',
      'SESSION_ERROR'
    );
  }
  const token = data.session?.access_token;
  if (!token) {
    throw new TmdbApiError(
      'Sign in required: no active Supabase session token available for tmdb-proxy.',
      401,
      'auth',
      'AUTH_REQUIRED'
    );
  }
  return token;
}

async function tmdbFetch<T>(
  endpoint: string,
  params: Record<string, string | number | boolean | undefined> = {},
  signal?: AbortSignal
): Promise<T> {
  if (!isTmdbConfigured) {
    throw new TmdbApiError(getTmdbConfigMessage(), 0, 'config', 'PROXY_UNCONFIGURED');
  }

  const accessToken = await getAccessToken();

  const url = new URL(TMDB_PROXY_URL);
  url.searchParams.set('path', endpoint);
  Object.entries(params).forEach(([key, value]) => {
    if (key === 'api_key') return; // Never send TMDB credentials from browser
    if (value !== undefined && value !== '') {
      url.searchParams.set(key, String(value));
    }
  });

  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${accessToken}`,
    apikey: supabaseAnonKey,
  };

  const startedAt = performance.now();
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      controller.abort();
    } else {
      signal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timeoutId = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, PROXY_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(url.toString(), {
      method: 'GET',
      headers,
      signal: controller.signal,
    });
  } catch (err) {
    const elapsedMs = Math.round(performance.now() - startedAt);
    const errorName = err instanceof Error ? err.name : 'UnknownError';
    const errorMessage = err instanceof Error ? err.message : String(err);

    if (timedOut) {
      const msg = `TMDB proxy request timed out after ${elapsedMs}ms on ${endpoint} (${errorName}: ${errorMessage}).`;
      logProxyDiagnostic({
        endpoint,
        proxyUrl: TMDB_PROXY_URL,
        status: 408,
        kind: 'timeout',
        code: 'CLIENT_TIMEOUT',
        errorName,
        errorMessage,
        elapsedMs,
        timedOut: true,
        aborted: true,
      });
      throw new TmdbApiError(msg, 408, 'timeout', 'CLIENT_TIMEOUT');
    }

    if (signal?.aborted) {
      throw err;
    }

    const msg = `Network error reaching TMDB proxy (${errorName}: ${errorMessage}) after ${elapsedMs}ms on ${endpoint}. Verify the Supabase Edge Function "tmdb-proxy" is deployed and CORS allows this origin.`;
    logProxyDiagnostic({
      endpoint,
      proxyUrl: TMDB_PROXY_URL,
      status: null,
      kind: 'network',
      code: 'NETWORK_ERROR',
      errorName,
      errorMessage,
      elapsedMs,
      timedOut: false,
      aborted: controller.signal.aborted,
    });
    throw new TmdbApiError(msg, 0, 'network', 'NETWORK_ERROR');
  } finally {
    globalThis.clearTimeout(timeoutId);
    if (signal) {
      signal.removeEventListener('abort', onExternalAbort);
    }
  }

  const elapsedMs = Math.round(performance.now() - startedAt);
  const rawText = await response.text();
  let parsed: unknown = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      const msg = `Invalid JSON response from TMDB proxy (HTTP ${response.status}) on ${endpoint}.`;
      logProxyDiagnostic({
        endpoint,
        proxyUrl: TMDB_PROXY_URL,
        status: response.status,
        kind: 'invalid_response',
        code: 'INVALID_JSON',
        errorName: 'SyntaxError',
        errorMessage: msg,
        elapsedMs,
        timedOut: false,
        aborted: false,
      });
      throw new TmdbApiError(msg, response.status, 'invalid_response', 'INVALID_JSON');
    }
  }

  if (!response.ok) {
    const errBody = (parsed && typeof parsed === 'object' ? parsed : {}) as ProxyErrorBody;
    const code = errBody.code;
    const detail = errBody.error || errBody.status_message || `HTTP ${response.status}`;

    let kind: TmdbErrorKind = 'http';
    if (response.status === 401 || response.status === 403 || code === 'TMDB_AUTH_FAILED' || code === 'UNAUTHORIZED') {
      kind = 'auth';
    } else if (response.status === 504 || response.status === 408 || code === 'TMDB_TIMEOUT') {
      kind = 'timeout';
    }

    const msg =
      response.status === 404 && !code
        ? `TMDB proxy Edge Function not found (HTTP 404) at ${TMDB_PROXY_URL}. Deploy it with: npx supabase functions deploy tmdb-proxy`
        : `TMDB proxy error (HTTP ${response.status}${code ? ` / ${code}` : ''}) on ${endpoint}: ${detail}`;

    logProxyDiagnostic({
      endpoint,
      proxyUrl: TMDB_PROXY_URL,
      status: response.status,
      kind,
      code,
      errorName: 'TmdbProxyHttpError',
      errorMessage: detail,
      elapsedMs,
      timedOut: kind === 'timeout',
      aborted: false,
    });

    throw new TmdbApiError(msg, response.status, kind, code);
  }

  if (parsed === null || typeof parsed !== 'object') {
    throw new TmdbApiError(
      `Empty or unexpected response from TMDB proxy on ${endpoint}.`,
      response.status,
      'invalid_response',
      'EMPTY_BODY'
    );
  }

  return parsed as T;
}

interface RawMovieResult {
  id: number;
  title?: string;
  original_title?: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  release_date?: string | null;
  vote_average?: number;
  vote_count?: number;
  original_language?: string;
  genre_ids?: number[];
}

interface RawTvResult {
  id: number;
  name?: string;
  original_name?: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  first_air_date?: string | null;
  vote_average?: number;
  vote_count?: number;
  original_language?: string;
  genre_ids?: number[];
}

interface RawMultiResult extends RawMovieResult, RawTvResult {
  media_type?: string;
}

interface RawPagedResponse<T> {
  page: number;
  results: T[];
  total_pages: number;
  total_results: number;
}

function normalizeMovie(raw: RawMovieResult): TmdbMediaItem {
  return {
    id: raw.id,
    media_type: 'movie',
    title: raw.title || raw.original_title || 'Untitled Movie',
    original_title: raw.original_title,
    overview: raw.overview || '',
    poster_path: raw.poster_path ?? null,
    backdrop_path: raw.backdrop_path ?? null,
    release_date: raw.release_date || null,
    vote_average: typeof raw.vote_average === 'number' ? raw.vote_average : 0,
    vote_count: typeof raw.vote_count === 'number' ? raw.vote_count : 0,
    original_language: raw.original_language || '',
    genre_ids: raw.genre_ids || [],
  };
}

function normalizeTv(raw: RawTvResult): TmdbMediaItem {
  return {
    id: raw.id,
    media_type: 'tv',
    title: raw.name || raw.original_name || 'Untitled Series',
    original_title: raw.original_name,
    overview: raw.overview || '',
    poster_path: raw.poster_path ?? null,
    backdrop_path: raw.backdrop_path ?? null,
    release_date: raw.first_air_date || null,
    vote_average: typeof raw.vote_average === 'number' ? raw.vote_average : 0,
    vote_count: typeof raw.vote_count === 'number' ? raw.vote_count : 0,
    original_language: raw.original_language || '',
    genre_ids: raw.genre_ids || [],
  };
}

function todayIsoDate(): string {
  return getTodayIstIso();
}

function monthsFromNowIso(months: number): string {
  const d = new Date();
  d.setMonth(d.getMonth() + months);
  return d.toISOString().slice(0, 10);
}

export interface PagedMediaResult {
  items: TmdbMediaItem[];
  page: number;
  totalPages: number;
}

export function sortByRatingDesc(items: TmdbMediaItem[]): TmdbMediaItem[] {
  return [...items].sort((a, b) => {
    const ratingDiff = b.vote_average - a.vote_average;
    if (ratingDiff !== 0) return ratingDiff;
    return b.vote_count - a.vote_count;
  });
}

export function mergeUniqueSortedByRating(
  existing: TmdbMediaItem[],
  incoming: TmdbMediaItem[]
): TmdbMediaItem[] {
  const byId = new Map<number, TmdbMediaItem>();
  for (const item of existing) byId.set(item.id, item);
  for (const item of incoming) {
    if (!byId.has(item.id)) byId.set(item.id, item);
  }
  return sortByRatingDesc(Array.from(byId.values()));
}

export async function fetchTopMoviesPage(
  page = 1,
  signal?: AbortSignal
): Promise<PagedMediaResult> {
  const cacheKey = `top:movies:p${page}`;
  const cached = getCached<PagedMediaResult>(cacheKey);
  if (cached) return cached;

  const data = await tmdbFetch<RawPagedResponse<RawMovieResult>>(
    '/movie/top_rated',
    { language: 'en-US', page },
    signal
  );

  const items = (data.results || []).map(normalizeMovie);
  const seen = new Set<number>();
  const unique = items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });

  const result: PagedMediaResult = {
    items: sortByRatingDesc(unique),
    page: data.page || page,
    totalPages: Math.min(data.total_pages || page, 500),
  };
  setCached(cacheKey, result);
  return result;
}

export async function fetchTopMovies(
  signal?: AbortSignal,
  page = 1
): Promise<TmdbMediaItem[]> {
  const res = await fetchTopMoviesPage(page, signal);
  return res.items;
}

export async function fetchTopTvSeriesPage(
  page = 1,
  signal?: AbortSignal
): Promise<PagedMediaResult> {
  const cacheKey = `top:tv:p${page}`;
  const cached = getCached<PagedMediaResult>(cacheKey);
  if (cached) return cached;

  const data = await tmdbFetch<RawPagedResponse<RawTvResult>>(
    '/tv/top_rated',
    { language: 'en-US', page },
    signal
  );

  const items = (data.results || []).map(normalizeTv);
  const seen = new Set<number>();
  const unique = items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });

  const result: PagedMediaResult = {
    items: sortByRatingDesc(unique),
    page: data.page || page,
    totalPages: Math.min(data.total_pages || page, 500),
  };
  setCached(cacheKey, result);
  return result;
}

export async function fetchTopTvSeries(
  signal?: AbortSignal,
  page = 1
): Promise<TmdbMediaItem[]> {
  const res = await fetchTopTvSeriesPage(page, signal);
  return res.items;
}

export async function fetchUpcomingTvSeries(
  signal?: AbortSignal,
  page = 1
): Promise<TmdbMediaItem[]> {
  const today = todayIsoDate();
  const future = monthsFromNowIso(9);

  const discover = await tmdbFetch<RawPagedResponse<RawTvResult>>(
    '/discover/tv',
    {
      language: 'en-US',
      page,
      sort_by: 'popularity.desc',
      'first_air_date.gte': today,
      'first_air_date.lte': future,
      include_adult: false,
      include_null_first_air_dates: false,
    },
    signal
  );

  let results = (discover.results || []).map(normalizeTv);

  // Fallback to on_the_air only if discover returned a valid 200 with zero items
  if (results.length === 0) {
    const onAir = await tmdbFetch<RawPagedResponse<RawTvResult>>(
      '/tv/on_the_air',
      { language: 'en-US', page },
      signal
    );
    results = (onAir.results || []).map(normalizeTv);
  }

  const seen = new Set<number>();
  return results.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

export async function fetchTrending(
  mediaType: 'all' | MediaType = 'all',
  timeWindow: 'day' | 'week' = 'week',
  signal?: AbortSignal,
  page = 1
): Promise<TmdbMediaItem[]> {
  const data = await tmdbFetch<RawPagedResponse<RawMultiResult>>(
    `/trending/${mediaType}/${timeWindow}`,
    { language: 'en-US', page },
    signal
  );

  return (data.results || [])
    .filter((r) => {
      const type = r.media_type ?? mediaType;
      return type === 'movie' || type === 'tv';
    })
    .map((r) => {
      const type = r.media_type ?? mediaType;
      return type === 'movie' ? normalizeMovie(r) : normalizeTv(r);
    });
}

export async function searchTmdbMedia(
  query: string,
  filterType: 'all' | MediaType = 'all',
  signal?: AbortSignal,
  page = 1
): Promise<TmdbMediaItem[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  if (filterType === 'movie') {
    const data = await tmdbFetch<RawPagedResponse<RawMovieResult>>(
      '/search/movie',
      { query: trimmed, language: 'en-US', page, include_adult: false },
      signal
    );
    return (data.results || []).map(normalizeMovie);
  }

  if (filterType === 'tv') {
    const data = await tmdbFetch<RawPagedResponse<RawTvResult>>(
      '/search/tv',
      { query: trimmed, language: 'en-US', page, include_adult: false },
      signal
    );
    return (data.results || []).map(normalizeTv);
  }

  const data = await tmdbFetch<RawPagedResponse<RawMultiResult>>(
    '/search/multi',
    { query: trimmed, language: 'en-US', page, include_adult: false },
    signal
  );

  return (data.results || [])
    .filter((r) => r.media_type === 'movie' || r.media_type === 'tv')
    .map((r) => (r.media_type === 'movie' ? normalizeMovie(r) : normalizeTv(r)));
}

export async function fetchMediaDetails(
  id: number,
  mediaType: MediaType,
  signal?: AbortSignal
): Promise<TmdbMediaItem> {
  if (mediaType === 'movie') {
    const raw = await tmdbFetch<RawMovieResult>(`/movie/${id}`, { language: 'en-US' }, signal);
    return normalizeMovie(raw);
  }
  const raw = await tmdbFetch<RawTvResult>(`/tv/${id}`, { language: 'en-US' }, signal);
  return normalizeTv(raw);
}

interface RawCrewMember {
  id: number;
  name?: string;
  job?: string;
  department?: string;
}

interface RawCastMember {
  id: number;
  name?: string;
  order?: number;
}

interface RawMovieDetail extends RawMovieResult {
  genres?: TmdbGenre[];
  runtime?: number | null;
  popularity?: number;
  production_countries?: TmdbCountryRef[];
  keywords?: { keywords?: TmdbKeyword[] };
  credits?: { cast?: RawCastMember[]; crew?: RawCrewMember[] };
}

interface RawTvDetail extends RawTvResult {
  genres?: TmdbGenre[];
  episode_run_time?: number[];
  number_of_episodes?: number | null;
  number_of_seasons?: number | null;
  popularity?: number;
  production_countries?: TmdbCountryRef[];
  created_by?: Array<{ id: number; name?: string }>;
  last_episode_to_air?: { runtime?: number | null } | null;
  keywords?: { results?: TmdbKeyword[] };
  credits?: { cast?: RawCastMember[]; crew?: RawCrewMember[] };
}

export interface RecommendationsResult {
  items: TmdbMediaItem[];
  page: number;
  totalPages: number;
  source: 'recommendations' | 'similar' | 'combined';
}

function getCached<T>(key: string): T | null {
  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    memoryCache.delete(key);
    return null;
  }
  return entry.value as T;
}

function setCached(key: string, value: unknown, ttlMs = MEMORY_CACHE_TTL_MS): void {
  if (memoryCache.size > 160) {
    const oldest = memoryCache.keys().next().value;
    if (oldest) memoryCache.delete(oldest);
  }
  memoryCache.set(key, { expiresAt: Date.now() + ttlMs, value });
}

function readPersistentMetaCache(): Record<string, TmdbDetailedMetadata> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(META_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, TmdbDetailedMetadata>;
  } catch {
    return {};
  }
}

function writePersistentMetaCache(cache: Record<string, TmdbDetailedMetadata>): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Object.entries(cache);
    if (entries.length > 250) {
      entries.sort((a, b) => (b[1].fetched_at || 0) - (a[1].fetched_at || 0));
      const trimmed = Object.fromEntries(entries.slice(0, 200));
      window.localStorage.setItem(META_STORAGE_KEY, JSON.stringify(trimmed));
      return;
    }
    window.localStorage.setItem(META_STORAGE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore storage quota errors
  }
}

export function getCachedMediaMetadata(
  id: number,
  mediaType: MediaType
): TmdbDetailedMetadata | null {
  const key = `${mediaType}:${id}`;
  const mem = getCached<TmdbDetailedMetadata>(`meta:${key}`);
  if (mem) return mem;

  const stored = readPersistentMetaCache()[key];
  if (stored && Date.now() - stored.fetched_at < META_TTL_MS) {
    setCached(`meta:${key}`, stored);
    return stored;
  }
  return null;
}

export async function fetchMediaDetailedMetadata(
  id: number,
  mediaType: MediaType,
  signal?: AbortSignal
): Promise<TmdbDetailedMetadata> {
  const key = `${mediaType}:${id}`;
  const cached = getCachedMediaMetadata(id, mediaType);
  if (cached && Array.isArray(cached.keywords) && Array.isArray(cached.directors)) {
    return cached;
  }

  let meta: TmdbDetailedMetadata;

  if (mediaType === 'movie') {
    const raw = await tmdbFetch<RawMovieDetail>(
      `/movie/${id}`,
      { language: 'en-US', append_to_response: 'keywords,credits' },
      signal
    );
    const castList: TmdbPersonRef[] = (raw.credits?.cast || [])
      .filter((c) => c && c.id && c.name)
      .sort((a, b) => (a.order ?? 99) - (b.order ?? 99))
      .slice(0, 10)
      .map((c) => ({ id: c.id, name: c.name! }));

    const directors: TmdbPersonRef[] = (raw.credits?.crew || [])
      .filter((c) => c && c.id && c.name && c.job === 'Director')
      .slice(0, 4)
      .map((c) => ({ id: c.id, name: c.name! }));

    const seenWriters = new Set<number>();
    const writers: TmdbPersonRef[] = [];
    for (const c of raw.credits?.crew || []) {
      if (!c?.id || !c.name) continue;
      if (
        c.job === 'Screenplay' ||
        c.job === 'Writer' ||
        c.job === 'Story' ||
        c.job === 'Novel'
      ) {
        if (seenWriters.has(c.id)) continue;
        seenWriters.add(c.id);
        writers.push({ id: c.id, name: c.name });
        if (writers.length >= 4) break;
      }
    }

    meta = {
      id: raw.id,
      media_type: 'movie',
      title: raw.title || raw.original_title || 'Untitled Movie',
      overview: raw.overview || '',
      poster_path: raw.poster_path ?? null,
      backdrop_path: raw.backdrop_path ?? null,
      release_date: raw.release_date || null,
      vote_average: typeof raw.vote_average === 'number' ? raw.vote_average : 0,
      vote_count: typeof raw.vote_count === 'number' ? raw.vote_count : 0,
      popularity: typeof raw.popularity === 'number' ? raw.popularity : 0,
      original_language: raw.original_language || '',
      genres: Array.isArray(raw.genres) ? raw.genres : [],
      keywords: Array.isArray(raw.keywords?.keywords)
        ? raw.keywords!.keywords!.filter((k) => k && k.id && k.name).slice(0, 20)
        : [],
      cast: castList,
      directors,
      writers,
      production_countries: Array.isArray(raw.production_countries)
        ? raw.production_countries.filter((c) => c && c.iso_3166_1 && c.name)
        : [],
      runtime: typeof raw.runtime === 'number' && raw.runtime > 0 ? raw.runtime : null,
      episode_run_time: [],
      number_of_episodes: null,
      number_of_seasons: null,
      fetched_at: Date.now(),
    };
  } else {
    const raw = await tmdbFetch<RawTvDetail>(
      `/tv/${id}`,
      { language: 'en-US', append_to_response: 'keywords,credits' },
      signal
    );
    const epTimes = Array.isArray(raw.episode_run_time)
      ? raw.episode_run_time.filter((n) => typeof n === 'number' && n > 0)
      : [];
    if (
      epTimes.length === 0 &&
      raw.last_episode_to_air?.runtime &&
      raw.last_episode_to_air.runtime > 0
    ) {
      epTimes.push(raw.last_episode_to_air.runtime);
    }

    const castList: TmdbPersonRef[] = (raw.credits?.cast || [])
      .filter((c) => c && c.id && c.name)
      .sort((a, b) => (a.order ?? 99) - (b.order ?? 99))
      .slice(0, 10)
      .map((c) => ({ id: c.id, name: c.name! }));

    const creators: TmdbPersonRef[] = (raw.created_by || [])
      .filter((c) => c && c.id && c.name)
      .slice(0, 4)
      .map((c) => ({ id: c.id, name: c.name! }));

    const seenWriters = new Set<number>();
    const writers: TmdbPersonRef[] = [];
    for (const c of raw.credits?.crew || []) {
      if (!c?.id || !c.name) continue;
      if (
        c.job === 'Creator' ||
        c.job === 'Executive Producer' ||
        c.job === 'Writer' ||
        c.job === 'Showrunner'
      ) {
        if (seenWriters.has(c.id)) continue;
        seenWriters.add(c.id);
        writers.push({ id: c.id, name: c.name });
        if (writers.length >= 4) break;
      }
    }

    meta = {
      id: raw.id,
      media_type: 'tv',
      title: raw.name || raw.original_name || 'Untitled Series',
      overview: raw.overview || '',
      poster_path: raw.poster_path ?? null,
      backdrop_path: raw.backdrop_path ?? null,
      release_date: raw.first_air_date || null,
      vote_average: typeof raw.vote_average === 'number' ? raw.vote_average : 0,
      vote_count: typeof raw.vote_count === 'number' ? raw.vote_count : 0,
      popularity: typeof raw.popularity === 'number' ? raw.popularity : 0,
      original_language: raw.original_language || '',
      genres: Array.isArray(raw.genres) ? raw.genres : [],
      keywords: Array.isArray(raw.keywords?.results)
        ? raw.keywords!.results!.filter((k) => k && k.id && k.name).slice(0, 20)
        : [],
      cast: castList,
      directors: creators,
      writers,
      production_countries: Array.isArray(raw.production_countries)
        ? raw.production_countries.filter((c) => c && c.iso_3166_1 && c.name)
        : [],
      runtime: null,
      episode_run_time: epTimes,
      number_of_episodes:
        typeof raw.number_of_episodes === 'number' && raw.number_of_episodes > 0
          ? raw.number_of_episodes
          : null,
      number_of_seasons:
        typeof raw.number_of_seasons === 'number' && raw.number_of_seasons > 0
          ? raw.number_of_seasons
          : null,
      fetched_at: Date.now(),
    };
  }

  setCached(`meta:${key}`, meta);
  const store = readPersistentMetaCache();
  store[key] = meta;
  writePersistentMetaCache(store);
  return meta;
}

export async function discoverMedia(
  mediaType: MediaType,
  params: {
    with_genres?: string;
    with_keywords?: string;
    with_original_language?: string;
    with_origin_country?: string;
    sort_by?: string;
    vote_count_gte?: number;
    vote_average_gte?: number;
    page?: number;
  },
  signal?: AbortSignal,
  bypassCache = false
): Promise<TmdbMediaItem[]> {
  const endpoint = mediaType === 'movie' ? '/discover/movie' : '/discover/tv';
  const queryParams: Record<string, string | number | boolean | undefined> = {
    language: 'en-US',
    page: params.page ?? 1,
    include_adult: false,
    sort_by: params.sort_by ?? 'vote_average.desc',
    with_genres: params.with_genres,
    with_keywords: params.with_keywords,
    with_original_language: params.with_original_language,
    with_origin_country: params.with_origin_country,
    'vote_count.gte': params.vote_count_gte,
    'vote_average.gte': params.vote_average_gte,
  };
  const cacheKey = `disc:${mediaType}:${JSON.stringify(queryParams)}`;
  if (!bypassCache) {
    const cached = getCached<TmdbMediaItem[]>(cacheKey);
    if (cached) return cached;
  }

  const data =
    mediaType === 'movie'
      ? await tmdbFetch<RawPagedResponse<RawMovieResult>>(endpoint, queryParams, signal)
      : await tmdbFetch<RawPagedResponse<RawTvResult>>(endpoint, queryParams, signal);

  const items = (data.results || []).map((r) =>
    mediaType === 'movie'
      ? normalizeMovie(r as RawMovieResult)
      : normalizeTv(r as RawTvResult)
  );
  setCached(cacheKey, items);
  return items;
}

export async function fetchRecommendationsPage(
  id: number,
  mediaType: MediaType,
  page = 1,
  signal?: AbortSignal,
  bypassCache = false
): Promise<RecommendationsResult> {
  const cacheKey = `rec:${mediaType}:${id}:p${page}`;
  if (!bypassCache) {
    const cached = getCached<RecommendationsResult>(cacheKey);
    if (cached) return cached;
  }

  const endpoint =
    mediaType === 'movie'
      ? `/movie/${id}/recommendations`
      : `/tv/${id}/recommendations`;

  const recData =
    mediaType === 'movie'
      ? await tmdbFetch<RawPagedResponse<RawMovieResult>>(
          endpoint,
          { language: 'en-US', page },
          signal
        )
      : await tmdbFetch<RawPagedResponse<RawTvResult>>(
          endpoint,
          { language: 'en-US', page },
          signal
        );

  const normalize = (r: RawMovieResult | RawTvResult): TmdbMediaItem =>
    mediaType === 'movie'
      ? normalizeMovie(r as RawMovieResult)
      : normalizeTv(r as RawTvResult);

  const seen = new Set<string>();
  const deduped: TmdbMediaItem[] = [];

  for (const raw of recData.results || []) {
    if (raw.id === id) continue;
    const key = `${mediaType}:${raw.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(normalize(raw));
  }

  let source: RecommendationsResult['source'] = 'recommendations';
  let totalPages = Math.min(recData.total_pages || 1, 20);

  // Fallback to Similar endpoint ONLY when recommendations returns zero items on page 1
  if (deduped.length === 0 && page === 1) {
    const simRes = await fetchSimilarPage(id, mediaType, 1, signal, bypassCache);
    if (simRes.items.length > 0) {
      setCached(cacheKey, simRes);
      return simRes;
    }
  } else if (deduped.length < 6 && page === 1) {
    // Supplement thin recommendation lists with TMDB Similar titles
    try {
      const simRes = await fetchSimilarPage(id, mediaType, 1, signal, bypassCache);
      for (const item of simRes.items) {
        if (item.id === id) continue;
        const key = `${item.media_type}:${item.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        deduped.push(item);
      }
      if (deduped.length > (recData.results || []).length) {
        source = 'combined';
        totalPages = Math.max(totalPages, simRes.totalPages);
      }
    } catch {
      // Keep primary recommendations even if fallback fails
    }
  }

  const result: RecommendationsResult = {
    items: deduped,
    page: recData.page || page,
    totalPages,
    source,
  };

  setCached(cacheKey, result);
  return result;
}

export async function fetchSimilarPage(
  id: number,
  mediaType: MediaType,
  page = 1,
  signal?: AbortSignal,
  bypassCache = false
): Promise<RecommendationsResult> {
  const cacheKey = `sim:${mediaType}:${id}:p${page}`;
  if (!bypassCache) {
    const cached = getCached<RecommendationsResult>(cacheKey);
    if (cached) return cached;
  }

  const endpoint =
    mediaType === 'movie' ? `/movie/${id}/similar` : `/tv/${id}/similar`;

  const data =
    mediaType === 'movie'
      ? await tmdbFetch<RawPagedResponse<RawMovieResult>>(
          endpoint,
          { language: 'en-US', page },
          signal
        )
      : await tmdbFetch<RawPagedResponse<RawTvResult>>(
          endpoint,
          { language: 'en-US', page },
          signal
        );

  const seen = new Set<string>();
  const items: TmdbMediaItem[] = [];
  for (const raw of data.results || []) {
    if (raw.id === id) continue;
    const key = `${mediaType}:${raw.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(
      mediaType === 'movie'
        ? normalizeMovie(raw as RawMovieResult)
        : normalizeTv(raw as RawTvResult)
    );
  }

  const result: RecommendationsResult = {
    items,
    page: data.page || page,
    totalPages: Math.min(data.total_pages || 1, 20),
    source: 'similar',
  };

  setCached(cacheKey, result);
  return result;
}

interface RawPersonSearchResult {
  id: number;
  name?: string;
  profile_path?: string | null;
  known_for_department?: string;
  popularity?: number;
  known_for?: Array<{ title?: string; name?: string }>;
}

interface RawPersonDetails {
  id: number;
  name?: string;
  biography?: string;
  profile_path?: string | null;
  known_for_department?: string;
  birthday?: string | null;
  place_of_birth?: string | null;
  popularity?: number;
}

interface RawCombinedCastCredit extends RawMovieResult, RawTvResult {
  media_type?: string;
  character?: string;
  popularity?: number;
  episode_count?: number;
}

interface RawCombinedCrewCredit extends RawMovieResult, RawTvResult {
  media_type?: string;
  job?: string;
  department?: string;
  popularity?: number;
  episode_count?: number;
}

interface RawCombinedCreditsResponse {
  id?: number;
  cast?: RawCombinedCastCredit[];
  crew?: RawCombinedCrewCredit[];
}

function normalizePersonNameForCompare(name: string): string {
  return name
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function searchTmdbPeople(
  query: string,
  signal?: AbortSignal
): Promise<TmdbPersonSearchItem[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const cacheKey = `search:person:v2:${trimmed.toLowerCase()}`;
  const cached = getCached<TmdbPersonSearchItem[]>(cacheKey);
  if (cached) return cached;

  const data = await tmdbFetch<RawPagedResponse<RawPersonSearchResult>>(
    '/search/person',
    { query: trimmed, language: 'en-US', page: 1, include_adult: false },
    signal
  );

  const normQuery = normalizePersonNameForCompare(trimmed);
  const items: TmdbPersonSearchItem[] = (data.results || [])
    .filter((p) => p && p.id && p.name)
    .map((p) => ({
      id: p.id,
      name: p.name!,
      profile_path: p.profile_path ?? null,
      known_for_department: p.known_for_department || 'Acting',
      popularity: typeof p.popularity === 'number' ? p.popularity : 0,
      known_for_titles: (p.known_for || [])
        .map((k) => k.title || k.name || '')
        .filter(Boolean)
        .slice(0, 3),
    }))
    .sort((a, b) => {
      // Strongly prefer exact name matches so namesakes never outrank the intended actor/director
      const aExact = normalizePersonNameForCompare(a.name) === normQuery ? 1 : 0;
      const bExact = normalizePersonNameForCompare(b.name) === normQuery ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
      return b.popularity - a.popularity;
    });

  setCached(cacheKey, items);
  return items;
}

export async function fetchPersonDetails(
  id: number,
  signal?: AbortSignal
): Promise<TmdbPersonDetails> {
  const cacheKey = `person:detail:${id}`;
  const cached = getCached<TmdbPersonDetails>(cacheKey);
  if (cached) return cached;

  const raw = await tmdbFetch<RawPersonDetails>(
    `/person/${id}`,
    { language: 'en-US' },
    signal
  );
  const details: TmdbPersonDetails = {
    id: raw.id,
    name: raw.name || 'Unknown Person',
    biography: raw.biography || '',
    profile_path: raw.profile_path ?? null,
    known_for_department: raw.known_for_department || 'Acting',
    birthday: raw.birthday ?? null,
    place_of_birth: raw.place_of_birth ?? null,
    popularity: typeof raw.popularity === 'number' ? raw.popularity : 0,
  };
  setCached(cacheKey, details);
  return details;
}

const SKIP_NONFICTION_GENRES = new Set([99, 10767, 10763, 10764]); // Documentary, Talk, News, Reality

function isVoiceCredit(character: string | undefined): boolean {
  if (!character) return false;
  return /\(\s*voice\s*\)/i.test(character);
}

function isNonActingSelfCredit(
  character: string | undefined,
  personName?: string
): boolean {
  if (!character) return false;
  const raw = character.toLowerCase().trim();
  if (!raw) return false;

  // Reject archive / stock footage / uncredited / non-role mentions
  if (
    raw.includes('archive footage') ||
    raw.includes('stock footage') ||
    raw.includes('(archive') ||
    raw.includes('uncredited') ||
    raw.includes('special thanks') ||
    raw.includes('in memory') ||
    raw.includes('archival')
  ) {
    return true;
  }

  // Strip trailing parenthetical qualifiers like "(host)" or "(guest)" while preserving "(voice)" check
  const cleaned = raw
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (
    cleaned === 'self' ||
    cleaned === 'himself' ||
    cleaned === 'herself' ||
    cleaned === 'themselves' ||
    cleaned === 'host' ||
    cleaned === 'co host' ||
    cleaned === 'judge' ||
    cleaned === 'presenter' ||
    cleaned === 'anchor' ||
    cleaned === 'contestant' ||
    cleaned === 'panelist' ||
    cleaned === 'guest' ||
    cleaned === 'special guest' ||
    cleaned === 'special appearance' ||
    cleaned === 'guest appearance' ||
    cleaned === 'cameo' ||
    cleaned === 'thanks' ||
    cleaned.startsWith('self ') ||
    cleaned.startsWith('himself ') ||
    cleaned.startsWith('herself ') ||
    cleaned.startsWith('themselves ') ||
    cleaned.startsWith('host ') ||
    cleaned.startsWith('judge ')
  ) {
    return true;
  }

  // Filter out self-named documentary/cameo entries (e.g. character: "Akshay Kumar")
  if (personName) {
    const normPerson = normalizePersonNameForCompare(personName);
    if (normPerson && cleaned === normPerson) {
      return true;
    }
  }

  return false;
}

export async function fetchPersonCombinedCredits(
  id: number,
  signal?: AbortSignal,
  personName?: string
): Promise<PersonCreditItem[]> {
  const nameKey = personName ? normalizePersonNameForCompare(personName) : '';
  const cacheKey = `person:credits:v2:${id}:${nameKey}`;
  const cached = getCached<PersonCreditItem[]>(cacheKey);
  if (cached) return cached;

  const data = await tmdbFetch<RawCombinedCreditsResponse>(
    `/person/${id}/combined_credits`,
    { language: 'en-US' },
    signal
  );

  // Guard strictly against mismatched person ID responses
  if (typeof data.id === 'number' && data.id !== id) {
    throw new TmdbApiError(
      'TMDB returned filmography data for a different person ID.',
      502,
      'invalid_response',
      'PERSON_ID_MISMATCH'
    );
  }

  const byKey = new Map<string, PersonCreditItem>();

  const upsert = (
    raw: RawCombinedCastCredit | RawCombinedCrewCredit,
    role: 'director' | 'actor' | 'creator',
    extra: { character?: string; job?: string; isVoice?: boolean }
  ) => {
    const mediaType = raw.media_type;
    if (mediaType !== 'movie' && mediaType !== 'tv') return;
    if (!raw.id || !Number.isInteger(raw.id) || raw.id <= 0) return;

    const genreIds = raw.genre_ids || [];
    // Skip documentaries, talk shows, news, and reality appearances so only genuine movies/series appear
    if (genreIds.some((g) => SKIP_NONFICTION_GENRES.has(g))) return;

    const item =
      mediaType === 'movie'
        ? normalizeMovie(raw as RawMovieResult)
        : normalizeTv(raw as RawTvResult);

    if (!item.title || item.title.startsWith('Untitled')) return;

    // Require either a poster or meaningful community record to filter out bogus stub entries
    const voteCount = item.vote_count || 0;
    const voteAvg = item.vote_average || 0;
    const pop = typeof raw.popularity === 'number' ? raw.popularity : 0;

    // Relevance combines vote confidence, rating quality, and popularity without hiding regional gems
    const bayesian =
      (voteCount / (voteCount + 80)) * voteAvg + (80 / (voteCount + 80)) * 6.5;
    const roleBoost = role === 'director' ? 1.45 : role === 'creator' ? 1.3 : 0.65;
    const relevanceScore =
      bayesian * 10 +
      Math.log10(Math.max(1, pop) + 1) * 14 +
      Math.log10(Math.max(1, voteCount) + 1) * 8 +
      (item.poster_path ? 6 : 0) +
      roleBoost * 8;

    const key = `${mediaType}:${item.id}`;
    const existing = byKey.get(key);
    if (existing) {
      if (!existing.roles.includes(role)) existing.roles.push(role);
      if (!existing.character && extra.character) existing.character = extra.character;
      if (!existing.job && extra.job) existing.job = extra.job;
      if (extra.isVoice) existing.isVoice = true;
      if (relevanceScore > existing.relevanceScore) {
        existing.relevanceScore = relevanceScore;
      }
    } else {
      byKey.set(key, {
        item,
        roles: [role],
        character: extra.character,
        job: extra.job,
        isVoice: extra.isVoice,
        personId: id,
        popularity: pop,
        relevanceScore,
      });
    }
  };

  for (const crew of data.crew || []) {
    const job = (crew.job || '').trim();
    const dept = (crew.department || '').trim();
    // Strictly allow directing/creator credits — never mix Producer, Thanks, Soundtrack, etc.
    if (job === 'Director' && (!dept || dept === 'Directing')) {
      upsert(crew, 'director', { job });
    } else if (
      job === 'Creator' ||
      (job === 'Series Director' && (!dept || dept === 'Directing'))
    ) {
      upsert(crew, 'creator', { job });
    }
  }

  for (const cast of data.cast || []) {
    // Reject self/host/judge/archival/uncredited/self-name cameos
    if (isNonActingSelfCredit(cast.character, personName)) continue;
    // Skip zero-character entries without any episode/vote evidence on TV/movies
    const trimmedChar = (cast.character || '').trim();
    if (!trimmedChar && (cast.vote_count || 0) === 0 && !cast.poster_path) continue;
    // Skip unverified 0-episode TV appearances if explicitly reported as 0
    if (
      cast.media_type === 'tv' &&
      typeof cast.episode_count === 'number' &&
      cast.episode_count <= 0
    ) {
      continue;
    }
    upsert(cast, 'actor', {
      character: trimmedChar || undefined,
      isVoice: isVoiceCredit(trimmedChar),
    });
  }

  const list = Array.from(byKey.values()).sort(
    (a, b) => b.relevanceScore - a.relevanceScore
  );
  setCached(cacheKey, list);
  return list;
}

const SEASON_STORAGE_KEY = 'watch_as_tmdb_seasons_v1';

interface RawTvSeasonsResponse {
  id: number;
  name?: string;
  poster_path?: string | null;
  number_of_episodes?: number | null;
  seasons?: Array<{
    id: number;
    season_number: number;
    name?: string;
    overview?: string;
    poster_path?: string | null;
    air_date?: string | null;
    episode_count?: number;
  }>;
}

interface RawSeasonDetailResponse {
  id: number;
  season_number: number;
  name?: string;
  overview?: string;
  poster_path?: string | null;
  air_date?: string | null;
  episodes?: Array<{
    id: number;
    episode_number: number;
    season_number: number;
    name?: string;
    overview?: string;
    still_path?: string | null;
    air_date?: string | null;
    runtime?: number | null;
    vote_average?: number;
  }>;
}

function readSeasonStore(): Record<string, TmdbSeasonDetails> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(SEASON_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, TmdbSeasonDetails>)
      : {};
  } catch {
    return {};
  }
}

function writeSeasonStore(store: Record<string, TmdbSeasonDetails>): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Object.entries(store);
    if (entries.length > 100) {
      entries.sort((a, b) => (b[1].fetched_at || 0) - (a[1].fetched_at || 0));
      window.localStorage.setItem(
        SEASON_STORAGE_KEY,
        JSON.stringify(Object.fromEntries(entries.slice(0, 80)))
      );
      return;
    }
    window.localStorage.setItem(SEASON_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchTvSeasonsList(
  seriesId: number,
  signal?: AbortSignal
): Promise<{
  seasons: TmdbSeasonSummary[];
  totalEpisodes: number;
  posterPath: string | null;
}> {
  const cacheKey = `tv:seasons:${seriesId}`;
  const cached = getCached<{
    seasons: TmdbSeasonSummary[];
    totalEpisodes: number;
    posterPath: string | null;
  }>(cacheKey);
  if (cached) return cached;

  const raw = await tmdbFetch<RawTvSeasonsResponse>(
    `/tv/${seriesId}`,
    { language: 'en-US' },
    signal
  );

  const seasons: TmdbSeasonSummary[] = (raw.seasons || [])
    .filter((s) => s && typeof s.season_number === 'number' && (s.episode_count || 0) > 0)
    .sort((a, b) => {
      // Keep regular seasons (1, 2, 3...) first, Specials (0) at the bottom
      if (a.season_number === 0 && b.season_number !== 0) return 1;
      if (b.season_number === 0 && a.season_number !== 0) return -1;
      return a.season_number - b.season_number;
    })
    .map((s) => ({
      id: s.id,
      season_number: s.season_number,
      name: s.name || `Season ${s.season_number}`,
      overview: s.overview || '',
      poster_path: s.poster_path ?? null,
      air_date: s.air_date ?? null,
      episode_count: s.episode_count || 0,
    }));

  const regularTotal = seasons
    .filter((s) => s.season_number > 0)
    .reduce((sum, s) => sum + s.episode_count, 0);

  const result = {
    seasons,
    totalEpisodes:
      regularTotal > 0 ? regularTotal : raw.number_of_episodes || 0,
    posterPath: raw.poster_path ?? null,
  };
  setCached(cacheKey, result);
  return result;
}

export async function fetchTvSeasonDetails(
  seriesId: number,
  seasonNumber: number,
  signal?: AbortSignal
): Promise<TmdbSeasonDetails> {
  const storeKey = `${seriesId}:s${seasonNumber}`;
  const mem = getCached<TmdbSeasonDetails>(`season:${storeKey}`);
  if (mem) return mem;

  const store = readSeasonStore();
  const saved = store[storeKey];
  if (saved && Date.now() - saved.fetched_at < META_TTL_MS) {
    setCached(`season:${storeKey}`, saved);
    return saved;
  }

  const raw = await tmdbFetch<RawSeasonDetailResponse>(
    `/tv/${seriesId}/season/${seasonNumber}`,
    { language: 'en-US' },
    signal
  );

  const episodes: TmdbEpisodeDetail[] = (raw.episodes || [])
    .filter((e) => e && typeof e.episode_number === 'number')
    .sort((a, b) => a.episode_number - b.episode_number)
    .map((e) => ({
      id: e.id,
      episode_number: e.episode_number,
      season_number: e.season_number ?? seasonNumber,
      name: e.name || `Episode ${e.episode_number}`,
      overview: e.overview || '',
      still_path: e.still_path ?? null,
      air_date: e.air_date ?? null,
      runtime: typeof e.runtime === 'number' && e.runtime > 0 ? e.runtime : null,
      vote_average: typeof e.vote_average === 'number' ? e.vote_average : 0,
    }));

  const details: TmdbSeasonDetails = {
    id: raw.id,
    season_number: raw.season_number ?? seasonNumber,
    name: raw.name || `Season ${seasonNumber}`,
    overview: raw.overview || '',
    poster_path: raw.poster_path ?? null,
    air_date: raw.air_date ?? null,
    episodes,
    fetched_at: Date.now(),
  };

  setCached(`season:${storeKey}`, details);
  store[storeKey] = details;
  writeSeasonStore(store);
  return details;
}

// ============================================================
// Home Page: Upcoming Movies & New Trailers (TMDB)
// ============================================================
export function mergeUniqueById(
  existing: TmdbMediaItem[],
  incoming: TmdbMediaItem[]
): TmdbMediaItem[] {
  const seen = new Set(existing.map((i) => `${i.media_type}:${i.id}`));
  const merged = [...existing];
  for (const item of incoming) {
    const key = `${item.media_type}:${item.id}`;
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(item);
    }
  }
  return merged;
}

export async function fetchUpcomingMoviesPage(
  page = 1,
  signal?: AbortSignal
): Promise<{ items: TmdbMediaItem[]; page: number; totalPages: number }> {
  const todayIso = getTodayIstIso();
  const cacheKey = `upcoming:movies:${todayIso}:p${page}`;
  const cached = getCached<{ items: TmdbMediaItem[]; page: number; totalPages: number }>(
    cacheKey
  );
  if (cached) return cached;

  const data = await tmdbFetch<RawPagedResponse<RawMovieResult>>(
    '/discover/movie',
    {
      language: 'en-US',
      page,
      include_adult: false,
      sort_by: 'popularity.desc',
      'primary_release_date.gte': todayIso,
    },
    signal
  );

  const items = (data.results || [])
    .map(normalizeMovie)
    .filter((m) => m.id > 0 && Boolean(m.title));

  const result = {
    items,
    page: data.page || page,
    totalPages: Math.min(data.total_pages || 1, 20),
  };
  setCached(cacheKey, result);
  return result;
}

export async function fetchUpcomingTvSeriesPage(
  page = 1,
  signal?: AbortSignal
): Promise<{ items: TmdbMediaItem[]; page: number; totalPages: number }> {
  const todayIso = getTodayIstIso();
  const cacheKey = `upcoming:tv:${todayIso}:p${page}`;
  const cached = getCached<{ items: TmdbMediaItem[]; page: number; totalPages: number }>(
    cacheKey
  );
  if (cached) return cached;

  const data = await tmdbFetch<RawPagedResponse<RawTvResult>>(
    '/discover/tv',
    {
      language: 'en-US',
      page,
      include_adult: false,
      include_null_first_air_dates: false,
      sort_by: 'popularity.desc',
      'first_air_date.gte': todayIso,
    },
    signal
  );

  const items = (data.results || [])
    .map(normalizeTv)
    .filter((s) => s.id > 0 && Boolean(s.title));

  const result = {
    items,
    page: data.page || page,
    totalPages: Math.min(data.total_pages || 1, 20),
  };
  setCached(cacheKey, result);
  return result;
}

interface RawVideoResult {
  id?: string;
  key?: string;
  name?: string;
  site?: string;
  type?: string;
  size?: number;
  official?: boolean;
  iso_639_1?: string;
  published_at?: string;
}

interface RawVideosResponse {
  id?: number;
  results?: RawVideoResult[];
}

const YOUTUBE_KEY_RE = /^[A-Za-z0-9_-]{11}$/;
const VIDEO_REJECT_RE =
  /\b(clip|scene|featurette|behind the scenes|bts|making of|interview|soundtrack|ost|lyric|music video|song|audio|promo|tv spot|spot|recap|reaction|review|breakdown|explained|fan[\s-]?made|concept|parody|spoof|blooper|gag reel|shorts?|vertical|edit|mashup|tribute|sound|remix|compilation|deleted scene|extended look|sneak peek|cast talks|q&a|press conference)\b/i;

function extractTitleWords(title: string): string[] {
  const stop = new Set(['the', 'and', 'for', 'with', 'from', 'part', 'into', 'over', 'your', 'our', 'that', 'this']);
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stop.has(w));
}

function scorePromoVideo(
  v: RawVideoResult,
  targetKind: 'Trailer' | 'Teaser',
  titleWords: string[],
  preferredLang: string
): number {
  const name = (v.name || '').trim();
  const lowName = name.toLowerCase();

  // Reject junk / clips / fan-made / unrelated promo uploads outright
  if (!v.key || !YOUTUBE_KEY_RE.test(v.key)) return -9999;
  if (VIDEO_REJECT_RE.test(name)) return -9999;

  // Reject trailers accidentally masquerading as teasers and vice-versa
  if (targetKind === 'Teaser' && /\bofficial trailer\b/i.test(name) && !/\bteaser\b/i.test(name)) {
    return -9999;
  }
  if (targetKind === 'Trailer' && /\bteaser\b/i.test(name) && !/\btrailer\b/i.test(name)) {
    return -9999;
  }

  let score = 0;

  // Strongly prioritize provider-verified official videos
  if (v.official) score += 100;

  // Video name explicitly declares the right promo type
  if (targetKind === 'Trailer') {
    if (/\bofficial\s+(final\s+|main\s+|theatrical\s+|new\s+|red band\s+)?trailer\b/i.test(name)) {
      score += 45;
    } else if (/\btrailer\b/i.test(name)) {
      score += 22;
    } else {
      score -= 35;
    }
  } else {
    if (/\bofficial\s+teaser(\s+trailer)?\b/i.test(name)) {
      score += 45;
    } else if (/\bteaser\b/i.test(name)) {
      score += 22;
    } else {
      score -= 35;
    }
  }

  // Verify title relevance when words appear in the video title
  if (titleWords.length > 0) {
    const matched = titleWords.filter((w) => lowName.includes(w)).length;
    if (matched === titleWords.length) score += 30;
    else if (matched > 0) score += 14;
  }

  // Language preference
  if (v.iso_639_1 === 'en') score += 12;
  else if (preferredLang && v.iso_639_1 === preferredLang) score += 15;

  // Higher resolution bonus
  if ((v.size || 0) >= 1080) score += 6;

  // Slight recency tiebreaker for official main trailers
  const pubTs = Date.parse(v.published_at || '');
  if (!Number.isNaN(pubTs)) {
    score += Math.min(8, Math.max(0, (pubTs - Date.parse('2020-01-01')) / (365 * 86400_000)));
  }

  return score;
}

export async function fetchTrailersAndTeasersForMedia(
  item: TmdbMediaItem,
  signal?: AbortSignal
): Promise<{ trailer: TmdbTrailerItem | null; teaser: TmdbTrailerItem | null }> {
  const cacheKey = `videos_pair_v2:${item.media_type}:${item.id}`;
  const cached = getCached<{
    trailer: TmdbTrailerItem | null;
    teaser: TmdbTrailerItem | null;
  }>(cacheKey);
  if (cached) return cached;

  try {
    const res = await tmdbFetch<RawVideosResponse>(
      `/${item.media_type}/${item.id}/videos`,
      { language: 'en-US' },
      signal
    );

    // Strictly verify returned payload matches the exact requested TMDB ID
    if (res.id !== undefined && Number(res.id) !== Number(item.id)) {
      return { trailer: null, teaser: null };
    }

    let rawVideos = Array.isArray(res.results) ? res.results : [];

    // If non-English title returned zero en-US official trailers/teasers, try its original language once
    const hasOfficialEn = rawVideos.some(
      (v) =>
        v.site === 'YouTube' &&
        v.official &&
        (v.type === 'Trailer' || v.type === 'Teaser') &&
        v.key &&
        YOUTUBE_KEY_RE.test(v.key)
    );
    if (!hasOfficialEn && item.original_language && item.original_language !== 'en') {
      try {
        const origRes = await tmdbFetch<RawVideosResponse>(
          `/${item.media_type}/${item.id}/videos`,
          { language: item.original_language },
          signal
        );
        if (
          (origRes.id === undefined || Number(origRes.id) === Number(item.id)) &&
          Array.isArray(origRes.results)
        ) {
          const seen = new Set(rawVideos.map((v) => v.key));
          for (const rv of origRes.results) {
            if (rv.key && !seen.has(rv.key)) {
              rawVideos = [...rawVideos, rv];
              seen.add(rv.key);
            }
          }
        }
      } catch {
        // Ignore fallback failure
      }
    }

    const ytOnly = rawVideos.filter((v) => v && v.site === 'YouTube' && v.key && YOUTUBE_KEY_RE.test(v.key));
    const titleWords = extractTitleWords(item.title);
    const prefLang = (item.original_language || '').toLowerCase();

    const trailerRanked = ytOnly
      .filter((v) => v.type === 'Trailer')
      .map((v) => ({ v, score: scorePromoVideo(v, 'Trailer', titleWords, prefLang) }))
      .filter((x) => x.score >= 25) // Reject low-confidence / unrelated clips
      .sort((a, b) => b.score - a.score);

    const bestTrailer = trailerRanked[0]?.v ?? null;

    const teaserRanked = ytOnly
      .filter((v) => v.type === 'Teaser' && (!bestTrailer || v.key !== bestTrailer.key))
      .map((v) => ({ v, score: scorePromoVideo(v, 'Teaser', titleWords, prefLang) }))
      .filter((x) => x.score >= 25) // Never show a random short video as a Teaser
      .sort((a, b) => b.score - a.score);

    const bestTeaser = teaserRanked[0]?.v ?? null;

    const toItem = (v: RawVideoResult | null, fallbackType: 'Trailer' | 'Teaser'): TmdbTrailerItem | null => {
      if (!v?.key) return null;
      return {
        id: `${item.media_type}:${item.id}:${v.key}`,
        tmdb_id: item.id,
        media_type: item.media_type,
        title: item.title,
        video_key: v.key,
        video_name: v.name || `Official ${fallbackType}`,
        video_type: fallbackType,
        official: Boolean(v.official),
        published_at: v.published_at ?? null,
        poster_path: item.poster_path,
        backdrop_path: item.backdrop_path,
        release_date: item.release_date,
        vote_average: item.vote_average,
        vote_count: item.vote_count,
        original_language: item.original_language,
        genre_ids: item.genre_ids,
        overview: item.overview,
      };
    };

    const result = {
      trailer: toItem(bestTrailer, 'Trailer'),
      teaser: toItem(bestTeaser, 'Teaser'),
    };
    setCached(cacheKey, result);
    return result;
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    return { trailer: null, teaser: null };
  }
}

export async function fetchBestTrailerForMedia(
  item: TmdbMediaItem,
  signal?: AbortSignal
): Promise<TmdbTrailerItem | null> {
  const cacheKey = `trailer:${item.media_type}:${item.id}`;
  const cached = getCached<TmdbTrailerItem | null>(cacheKey);
  if (cached !== undefined && cached !== null) return cached;

  try {
    const res = await tmdbFetch<RawVideosResponse>(
      `/${item.media_type}/${item.id}/videos`,
      { language: 'en-US' },
      signal
    );
    const videos = (res.results || []).filter(
      (v) =>
        v &&
        v.site === 'YouTube' &&
        Boolean(v.key) &&
        (v.type === 'Trailer' || v.type === 'Teaser')
    );

    if (videos.length === 0) return null;

    // Prefer official Trailers, then newest publication date
    videos.sort((a, b) => {
      const aTrailer = a.type === 'Trailer' ? 1 : 0;
      const bTrailer = b.type === 'Trailer' ? 1 : 0;
      if (aTrailer !== bTrailer) return bTrailer - aTrailer;
      const aOff = a.official ? 1 : 0;
      const bOff = b.official ? 1 : 0;
      if (aOff !== bOff) return bOff - aOff;
      return Date.parse(b.published_at || '') - Date.parse(a.published_at || '');
    });

    const best = videos[0];
    if (!best.key) return null;

    const trailer: TmdbTrailerItem = {
      id: `${item.media_type}:${item.id}:${best.key}`,
      tmdb_id: item.id,
      media_type: item.media_type,
      title: item.title,
      video_key: best.key,
      video_name: best.name || 'Official Trailer',
      video_type: best.type || 'Trailer',
      official: Boolean(best.official),
      published_at: best.published_at ?? null,
      poster_path: item.poster_path,
      backdrop_path: item.backdrop_path,
      release_date: item.release_date,
      vote_average: item.vote_average,
      vote_count: item.vote_count,
      original_language: item.original_language,
      genre_ids: item.genre_ids,
      overview: item.overview,
    };

    setCached(cacheKey, trailer);
    return trailer;
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    return null;
  }
}

export async function fetchNewTrailers(
  signal?: AbortSignal
): Promise<TmdbTrailerItem[]> {
  const cacheKey = 'home:new_trailers:v1';
  const cached = getCached<TmdbTrailerItem[]>(cacheKey);
  if (cached) return cached;

  // Gather fresh candidates from trending movies, trending TV, and upcoming movies
  const todayIso = getTodayIstIso();
  const [trendMoviesRes, trendTvRes, upcomingRes] = await Promise.allSettled([
    tmdbFetch<RawPagedResponse<RawMovieResult>>(
      '/trending/movie/week',
      { language: 'en-US', page: 1 },
      signal
    ),
    tmdbFetch<RawPagedResponse<RawTvResult>>(
      '/trending/tv/week',
      { language: 'en-US', page: 1 },
      signal
    ),
    tmdbFetch<RawPagedResponse<RawMovieResult>>(
      '/discover/movie',
      {
        language: 'en-US',
        page: 1,
        include_adult: false,
        sort_by: 'popularity.desc',
        'primary_release_date.gte': todayIso,
      },
      signal
    ),
  ]);

  const poolMap = new Map<string, TmdbMediaItem>();
  const addItems = (items: TmdbMediaItem[]) => {
    for (const it of items) {
      const k = `${it.media_type}:${it.id}`;
      if (!poolMap.has(k)) poolMap.set(k, it);
    }
  };

  if (upcomingRes.status === 'fulfilled') {
    addItems((upcomingRes.value.results || []).slice(0, 10).map(normalizeMovie));
  }
  if (trendMoviesRes.status === 'fulfilled') {
    addItems((trendMoviesRes.value.results || []).slice(0, 8).map(normalizeMovie));
  }
  if (trendTvRes.status === 'fulfilled') {
    addItems((trendTvRes.value.results || []).slice(0, 10).map(normalizeTv));
  }

  const candidates = Array.from(poolMap.values()).slice(0, 22);
  const trailers: TmdbTrailerItem[] = [];
  const seenKeys = new Set<string>();

  // Bounded concurrency of 5 so we never overload the proxy or TMDB
  for (let i = 0; i < candidates.length; i += 5) {
    if (signal?.aborted) break;
    const batch = candidates.slice(i, i + 5);
    const settled = await Promise.allSettled(
      batch.map((item) => fetchBestTrailerForMedia(item, signal))
    );
    for (const s of settled) {
      if (s.status === 'fulfilled' && s.value) {
        if (!seenKeys.has(s.value.video_key)) {
          seenKeys.add(s.value.video_key);
          trailers.push(s.value);
        }
      }
    }
  }

  // Prioritize recently published trailers
  trailers.sort((a, b) => {
    const ta = a.published_at ? Date.parse(a.published_at) : 0;
    const tb = b.published_at ? Date.parse(b.published_at) : 0;
    return tb - ta;
  });

  if (trailers.length > 0) {
    setCached(cacheKey, trailers);
  }
  return trailers;
}

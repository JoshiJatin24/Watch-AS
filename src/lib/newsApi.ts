import type { NewsArticle, NewsCategoryId } from '../types';
import { isSupabaseConfigured, supabase } from './supabase';

export interface NewsCategoryMeta {
  id: NewsCategoryId;
  label: string;
  accent: string;
  keywords: RegExp | null;
}

export const NEWS_CATEGORIES: NewsCategoryMeta[] = [
  { id: 'all', label: 'All News', accent: '#c8ff2e', keywords: null },
  {
    id: 'bollywood',
    label: 'Bollywood',
    accent: '#ff5a26',
    keywords:
      /(bollywood|hindi film|hindi movie|shah rukh|salman|aamir|ranbir|alia|deepika|hrithik|tollywood|kollywood|indian cinema|pan-india|yash raj|dharma)/i,
  },
  {
    id: 'hollywood',
    label: 'Hollywood',
    accent: '#ffd13b',
    keywords:
      /(hollywood|oscar|academy awards|warner bros|universal pictures|marvel|dc studios|paramount|box office|imax|nolan|tarantino|scorsese)/i,
  },
  {
    id: 'ott',
    label: 'OTT & Streaming',
    accent: '#20e6d2',
    keywords:
      /(netflix|prime video|amazon prime|disney\+|hotstar|jiohotstar|jiocinema|sonyliv|zee5|apple tv\+|hbo max|max|hulu|ott|streaming)/i,
  },
  {
    id: 'anime',
    label: 'Anime',
    accent: '#ff70a6',
    keywords:
      /(anime|crunchyroll|studio ghibli|manga|one piece|jujutsu|demon slayer|naruto|attack on titan|chainsaw man|shonen|isekai)/i,
  },
  {
    id: 'upcoming_movies',
    label: 'Upcoming Movies',
    accent: '#c8ff2e',
    keywords:
      /(upcoming movie|releasing on|release date|in theatres|in theaters|hits cinemas|theatrical release|slated for|sequel announced)/i,
  },
  {
    id: 'web_series',
    label: 'Web Series',
    accent: '#20e6d2',
    keywords:
      /(web series|season \d|new season|tv series|limited series|miniseries|finale|episode \d|showrunner|renewed for)/i,
  },
  {
    id: 'trailers',
    label: 'Trailers & Teasers',
    accent: '#ff5a26',
    keywords: /(trailer|teaser|first look|official clip|promo out|title reveal|motion poster)/i,
  },
  {
    id: 'casting',
    label: 'Casting Announcements',
    accent: '#ffd13b',
    keywords: /(cast|casting|joins the cast|to star in|roped in|signed for|replaces|will play|lead role)/i,
  },
];

// Used by automatic infinite scroll in "All News" to pull rich, non-duplicate batches
// even when GNews free plans restrict deep page numbers on a single endpoint.
export const INFINITE_FEED_CATEGORY_SEQUENCE: NewsCategoryId[] = [
  'all',
  'bollywood',
  'hollywood',
  'ott',
  'web_series',
  'upcoming_movies',
  'trailers',
  'casting',
  'anime',
];

const NEWS_CACHE_KEY = 'watch_as_news_cache_v2';
const COOLDOWN_MS = 30 * 60 * 1000;
export const DB_BATCH_SIZE = 12;

const supabaseUrl =
  (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim().replace(/\/+$/, '') || '';
const supabaseAnonKey =
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || '';

const NEWS_PROXY_URL =
  import.meta.env.DEV && typeof window !== 'undefined'
    ? `${window.location.origin}/__news-proxy`
    : supabaseUrl
      ? `${supabaseUrl}/functions/v1/fetch-news`
      : '';

export function classifyArticleCategories(
  title: string,
  description: string,
  baseCategory: NewsCategoryId
): string[] {
  const haystack = `${title} ${description}`;
  const set = new Set<string>(['all', baseCategory]);
  for (const cat of NEWS_CATEGORIES) {
    if (cat.keywords && cat.keywords.test(haystack)) {
      set.add(cat.id);
    }
  }
  return Array.from(set);
}

interface RawGNewsItem {
  title?: string;
  description?: string;
  url?: string;
  image?: string | null;
  publishedAt?: string;
  lang?: string;
  source?: { name?: string; country?: string };
}

function normalizeRawGNews(rawList: RawGNewsItem[], baseCategory: NewsCategoryId): NewsArticle[] {
  const nowIso = new Date().toISOString();
  const seen = new Set<string>();
  const out: NewsArticle[] = [];

  for (const raw of rawList) {
    const articleUrl = (raw.url || '').trim();
    const title = (raw.title || '').trim();
    if (!articleUrl || !/^https?:\/\//i.test(articleUrl) || !title) continue;
    if (seen.has(articleUrl)) continue;
    seen.add(articleUrl);

    const description = (raw.description || '').trim();
    const publishedAt =
      raw.publishedAt && !Number.isNaN(Date.parse(raw.publishedAt))
        ? new Date(raw.publishedAt).toISOString()
        : nowIso;

    out.push({
      id: articleUrl,
      title,
      description,
      image_url: raw.image && /^https?:\/\//i.test(raw.image) ? raw.image : null,
      article_url: articleUrl,
      source_name: (raw.source?.name || 'Entertainment Wire').trim(),
      category: baseCategory,
      categories: classifyArticleCategories(title, description, baseCategory),
      language: raw.lang || 'en',
      country: raw.source?.country || null,
      published_at: publishedAt,
      fetched_at: nowIso,
    });
  }
  return out;
}

function readLocalNewsCache(): Record<string, { fetchedAt: number; articles: NewsArticle[] }> {
  try {
    const raw = window.localStorage.getItem(NEWS_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalNewsCache(
  store: Record<string, { fetchedAt: number; articles: NewsArticle[] }>
): void {
  try {
    const now = Date.now();
    const maxAge = COOLDOWN_MS * 6; // Keep recent entries up to 3 hours
    const pruned: Record<string, { fetchedAt: number; articles: NewsArticle[] }> = {};
    const entries = Object.entries(store)
      .filter(([, entry]) => entry && now - entry.fetchedAt < maxAge)
      .sort((a, b) => b[1].fetchedAt - a[1].fetchedAt)
      .slice(0, 20);
    for (const [k, v] of entries) {
      pruned[k] = v;
    }
    window.localStorage.setItem(NEWS_CACHE_KEY, JSON.stringify(pruned));
  } catch {
    // Ignore storage quota errors
  }
}

export function dedupeAndSortArticles(list: NewsArticle[]): NewsArticle[] {
  const map = new Map<string, NewsArticle>();
  for (const item of list) {
    if (!item.article_url) continue;
    if (!map.has(item.article_url)) {
      map.set(item.article_url, item);
    }
  }
  return Array.from(map.values()).sort(
    (a, b) => Date.parse(b.published_at) - Date.parse(a.published_at)
  );
}

export interface LoadNewsBatchResult {
  articles: NewsArticle[];
  lastFetchedAt: string | null;
  source: 'supabase' | 'live' | 'cache' | 'none';
  hasMore: boolean;
  error: string | null;
  missingKey: boolean;
  missingTable: boolean;
}

/**
 * Fetches a single paginated batch of real entertainment news.
 * 1) Reads cached Supabase rows first with range pagination.
 * 2) When loading deeper or cache is empty/stale, fetches next page/category via secure backend proxy.
 * Never exposes GNEWS_API_KEY in frontend code.
 */
export async function loadNewsBatch(options: {
  category: NewsCategoryId;
  page: number; // 1-indexed batch number
  forceRefresh?: boolean;
}): Promise<LoadNewsBatchResult> {
  const { category, page, forceRefresh = false } = options;

  let missingTable = false;
  let dbArticles: NewsArticle[] = [];
  let dbLastFetched: string | null = null;
  let dbTotalMayContinue = false;

  // 1. Try reading paginated batch from Supabase `news_articles`
  if (supabase && isSupabaseConfigured && !forceRefresh) {
    try {
      const from = (page - 1) * DB_BATCH_SIZE;
      const to = from + DB_BATCH_SIZE - 1;
      let qb = supabase
        .from('news_articles')
        .select(
          'id, title, description, image_url, article_url, source_name, category, categories, language, country, published_at, fetched_at'
        )
        .order('published_at', { ascending: false })
        .range(from, to);

      if (category !== 'all') {
        qb = qb.contains('categories', [category]);
      }

      const { data, error } = await qb;
      if (error) {
        if (error.code === '42P01' || error.code === 'PGRST205') missingTable = true;
      } else if (Array.isArray(data) && data.length > 0) {
        dbArticles = data as NewsArticle[];
        dbLastFetched = dbArticles[0]?.fetched_at || null;
        dbTotalMayContinue = dbArticles.length >= DB_BATCH_SIZE;
      }
    } catch {
      // Proceed to backend proxy
    }
  }

  const dbIsFresh =
    dbArticles.length > 0 &&
    dbLastFetched &&
    Date.now() - Date.parse(dbLastFetched) < COOLDOWN_MS;

  if (!forceRefresh && dbIsFresh) {
    return {
      articles: dedupeAndSortArticles(dbArticles),
      lastFetchedAt: dbLastFetched,
      source: 'supabase',
      hasMore: dbTotalMayContinue || (category === 'all' && page < INFINITE_FEED_CATEGORY_SEQUENCE.length),
      error: null,
      missingKey: false,
      missingTable,
    };
  }

  // Decide which category/page to query from GNews backend proxy
  const targetCategory: NewsCategoryId =
    category === 'all'
      ? INFINITE_FEED_CATEGORY_SEQUENCE[page - 1] ?? 'all'
      : category;
  const targetApiPage = category === 'all' ? 1 : page;
  const cacheKey = `${targetCategory}:en:p${targetApiPage}`;

  // 2. Check local browser cache when not forcing refresh
  const localStore = readLocalNewsCache();
  const localEntry = localStore[cacheKey];
  if (!forceRefresh && localEntry && Date.now() - localEntry.fetchedAt < COOLDOWN_MS) {
    const merged = dedupeAndSortArticles([...dbArticles, ...localEntry.articles]);
    const hasMore =
      category === 'all'
        ? page < INFINITE_FEED_CATEGORY_SEQUENCE.length
        : localEntry.articles.length >= 10 && page < 5;
    return {
      articles: merged,
      lastFetchedAt: new Date(localEntry.fetchedAt).toISOString(),
      source: 'cache',
      hasMore,
      error: null,
      missingKey: false,
      missingTable,
    };
  }

  if (!supabase || !NEWS_PROXY_URL) {
    return {
      articles: dbArticles,
      lastFetchedAt: dbLastFetched,
      source: dbArticles.length > 0 ? 'supabase' : 'none',
      hasMore: false,
      error: 'Supabase authentication is required to load live entertainment news.',
      missingKey: false,
      missingTable,
    };
  }

  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) {
    return {
      articles: dbArticles,
      lastFetchedAt: dbLastFetched,
      source: dbArticles.length > 0 ? 'supabase' : 'none',
      hasMore: false,
      error: 'Please sign in to load live entertainment news.',
      missingKey: false,
      missingTable,
    };
  }

  // Stop cleanly if we exceeded the category sequence in All News
  if (category === 'all' && page > INFINITE_FEED_CATEGORY_SEQUENCE.length) {
    return {
      articles: dbArticles,
      lastFetchedAt: dbLastFetched,
      source: dbArticles.length > 0 ? 'supabase' : 'none',
      hasMore: false,
      error: null,
      missingKey: false,
      missingTable,
    };
  }

  // 3. Call secure backend proxy (dev: /__news-proxy, prod: fetch-news Edge Function)
  try {
    const isDevProxy = NEWS_PROXY_URL.includes('/__news-proxy');
    let res: Response;

    if (isDevProxy) {
      const url = new URL(NEWS_PROXY_URL);
      url.searchParams.set('category', targetCategory);
      url.searchParams.set('lang', 'en');
      url.searchParams.set('page', String(targetApiPage));
      if (forceRefresh) url.searchParams.set('force', 'true');
      res = await fetch(url.toString(), {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
    } else {
      res = await fetch(NEWS_PROXY_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
          apikey: supabaseAnonKey,
        },
        body: JSON.stringify({
          mode: 'manual',
          category: targetCategory,
          lang: 'en',
          page: targetApiPage,
          force: forceRefresh,
        }),
      });
    }

    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
      code?: string;
      articles?: (RawGNewsItem & Partial<NewsArticle>)[];
      fetchedAt?: string;
    };

    if (!res.ok) {
      const missingKey = body.code === 'GNEWS_KEY_MISSING';
      const isQuotaOrPlan = res.status === 403 || res.status === 429;
      return {
        articles: dbArticles,
        lastFetchedAt: dbLastFetched,
        source: dbArticles.length > 0 ? 'supabase' : 'none',
        hasMore: false,
        error: isQuotaOrPlan
          ? 'News feed temporarily paused due to GNews API plan/rate limit. Cached stories remain available.'
          : body.error || `Could not fetch news (HTTP ${res.status}).`,
        missingKey,
        missingTable,
      };
    }

    const normalized: NewsArticle[] = isDevProxy
      ? normalizeRawGNews(body.articles || [], targetCategory)
      : (body.articles || []).map((a) => ({
          id: a.id || a.article_url || '',
          title: a.title || '',
          description: a.description || '',
          image_url: a.image_url ?? null,
          article_url: a.article_url || '',
          source_name: a.source_name || 'Entertainment Wire',
          category: (a.category || targetCategory) as NewsCategoryId,
          categories: Array.isArray(a.categories) ? a.categories : ['all', targetCategory],
          language: a.language || 'en',
          country: a.country ?? null,
          published_at: a.published_at || new Date().toISOString(),
          fetched_at: a.fetched_at || body.fetchedAt || new Date().toISOString(),
        }));

    localStore[cacheKey] = { fetchedAt: Date.now(), articles: normalized };
    writeLocalNewsCache(localStore);

    const hasMore =
      category === 'all'
        ? page < INFINITE_FEED_CATEGORY_SEQUENCE.length
        : normalized.length >= 10 && page < 5;

    return {
      articles: dedupeAndSortArticles([...normalized, ...dbArticles]),
      lastFetchedAt: body.fetchedAt || new Date().toISOString(),
      source: 'live',
      hasMore,
      error: null,
      missingKey: false,
      missingTable,
    };
  } catch (err) {
    return {
      articles: dbArticles,
      lastFetchedAt: dbLastFetched,
      source: dbArticles.length > 0 ? 'supabase' : 'none',
      hasMore: false,
      error: err instanceof Error ? err.message : 'Unable to reach news service.',
      missingKey: false,
      missingTable,
    };
  }
}

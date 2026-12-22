// WATCH AS: Automated Entertainment News Collector (GNews API v4)
// Stores deduplicated articles in Supabase `public.news_articles`.
// NEVER exposes GNEWS_API_KEY or SUPABASE_SERVICE_ROLE_KEY to browsers.
// Accepts EITHER:
//   - Authenticated user JWT (Authorization: Bearer <jwt>) for safe manual refresh
//   - Scheduled cron secret (x-cron-secret header matching CRON_SECRET)

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

const GNEWS_API_BASE = 'https://gnews.io/api/v4';
const UPSTREAM_TIMEOUT_MS = 12000;
const COOLDOWN_MS = 30 * 60 * 1000; // 30 minutes per category/query to respect GNews quotas
const RETENTION_DAYS = 45;

const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
];

type NewsCategory =
  | 'all'
  | 'bollywood'
  | 'hollywood'
  | 'ott'
  | 'anime'
  | 'upcoming_movies'
  | 'web_series'
  | 'trailers'
  | 'casting';

const CATEGORY_CONFIG: Record<
  NewsCategory,
  { endpoint: 'top-headlines' | 'search'; query: string; country?: string }
> = {
  all: { endpoint: 'top-headlines', query: '', country: 'in' },
  bollywood: { endpoint: 'search', query: 'Bollywood OR Hindi movie OR Indian cinema', country: 'in' },
  hollywood: { endpoint: 'search', query: 'Hollywood movie OR box office OR Oscar' },
  ott: { endpoint: 'search', query: 'Netflix OR "Prime Video" OR Disney+ OR Hotstar OR OTT release' },
  anime: { endpoint: 'search', query: 'anime movie OR Crunchyroll OR manga adaptation' },
  upcoming_movies: { endpoint: 'search', query: '"upcoming movie" OR "release date" OR "in theatres"' },
  web_series: { endpoint: 'search', query: '"web series" OR "new season" OR "TV series" premiere' },
  trailers: { endpoint: 'search', query: 'movie trailer OR official teaser OR trailer launch' },
  casting: { endpoint: 'search', query: 'cast OR casting OR "joins the cast" movie OR series' },
};

const VALID_CATEGORIES = new Set<string>(Object.keys(CATEGORY_CONFIG));

function classifyCategories(title: string, description: string, baseCategory: NewsCategory): string[] {
  const haystack = `${title} ${description}`.toLowerCase();
  const matched = new Set<string>(['all', baseCategory]);

  if (/(bollywood|hindi film|hindi movie|shah rukh|salman|aamir|ranbir|alia|deepika|hrithik|tollywood|kollywood|indian cinema|pan-india|yash raj|dharma)/.test(haystack)) {
    matched.add('bollywood');
  }
  if (/(hollywood|oscar|academy awards|warner bros|universal pictures|marvel|dc studios|paramount|box office|imax|christopher nolan|tarantino|scorsese)/.test(haystack)) {
    matched.add('hollywood');
  }
  if (/(netflix|prime video|amazon prime|disney\+|hotstar|jiohotstar|jiocinema|sonyliv|zee5|apple tv\+|hbo max|max|hulu|ott|streaming)/.test(haystack)) {
    matched.add('ott');
  }
  if (/(anime|crunchyroll|studio ghibli|manga|one piece|jujutsu|demon slayer|naruto|attack on titan|chainsaw man|shonen|isekai)/.test(haystack)) {
    matched.add('anime');
  }
  if (/(upcoming movie|releasing on|release date|in theatres|in theaters|hits cinemas|theatrical release|slated for|sequel announced)/.test(haystack)) {
    matched.add('upcoming_movies');
  }
  if (/(web series|season \d|new season|tv series|limited series|miniseries|finale|episode \d|showrunner|renewed for)/.test(haystack)) {
    matched.add('web_series');
  }
  if (/(trailer|teaser|first look|official clip|promo out|title reveal|motion poster)/.test(haystack)) {
    matched.add('trailers');
  }
  if (/(cast|casting|joins the cast|to star in|roped in|signed for|replaces|will play|lead role)/.test(haystack)) {
    matched.add('casting');
  }

  return Array.from(matched);
}

function getAllowedOrigins(): Set<string> {
  const raw = Deno.env.get('ALLOWED_ORIGINS') ?? '';
  const list = raw
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return new Set(list.length > 0 ? list : DEFAULT_ALLOWED_ORIGINS);
}

function buildCorsHeaders(origin: string | null): Record<string, string> {
  const allowed = getAllowedOrigins();
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
  if (origin && allowed.has(origin.replace(/\/+$/, ''))) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  corsHeaders: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders },
  });
}

interface GNewsArticle {
  title?: string;
  description?: string;
  url?: string;
  image?: string | null;
  publishedAt?: string;
  lang?: string;
  source?: { name?: string; url?: string; country?: string };
}

interface NormalizedNewsRow {
  title: string;
  description: string;
  image_url: string | null;
  article_url: string;
  source_name: string;
  category: NewsCategory;
  categories: string[];
  language: string;
  country: string | null;
  published_at: string;
  fetched_at: string;
}

async function fetchFromGNews(
  apiKey: string,
  category: NewsCategory,
  lang: 'en' | 'hi',
  page = 1,
  searchQuery?: string
): Promise<{ articles: NormalizedNewsRow[]; error: string | null; status: number }> {
  const cfg = CATEGORY_CONFIG[category];
  const isCustomSearch = Boolean(searchQuery && searchQuery.trim().length >= 2);
  const endpoint = isCustomSearch || cfg.endpoint === 'search' ? 'search' : 'top-headlines';

  const url = new URL(`${GNEWS_API_BASE}/${endpoint}`);
  url.searchParams.set('apikey', apiKey);
  url.searchParams.set('lang', lang);
  url.searchParams.set('max', '10');
  url.searchParams.set('page', String(Math.max(1, Math.min(10, page))));
  url.searchParams.set('sortby', 'publishedAt');

  if (endpoint === 'top-headlines') {
    url.searchParams.set('category', 'entertainment');
    if (cfg.country) url.searchParams.set('country', cfg.country);
  } else {
    const q = isCustomSearch ? searchQuery!.trim().slice(0, 120) : cfg.query;
    url.searchParams.set('q', q);
    if (!isCustomSearch && cfg.country) {
      url.searchParams.set('country', cfg.country);
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const res = await fetch(url.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    const text = await res.text();
    let parsed: { articles?: GNewsArticle[]; errors?: string[] | Record<string, string> } = {};
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      return { articles: [], error: `GNews returned non-JSON (HTTP ${res.status}).`, status: 502 };
    }

    if (!res.ok) {
      const errMsg = Array.isArray(parsed.errors)
        ? parsed.errors.join(' ')
        : parsed.errors && typeof parsed.errors === 'object'
          ? Object.values(parsed.errors).join(' ')
          : `GNews returned HTTP ${res.status}.`;
      return { articles: [], error: errMsg, status: res.status };
    }

    const nowIso = new Date().toISOString();
    const seen = new Set<string>();
    const rows: NormalizedNewsRow[] = [];

    for (const raw of parsed.articles || []) {
      const articleUrl = (raw.url || '').trim();
      const title = (raw.title || '').trim();
      if (!articleUrl || !/^https?:\/\//i.test(articleUrl) || !title) continue;
      if (seen.has(articleUrl)) continue;
      seen.add(articleUrl);

      const description = (raw.description || '').trim().slice(0, 600);
      const publishedAt = raw.publishedAt && !Number.isNaN(Date.parse(raw.publishedAt))
        ? new Date(raw.publishedAt).toISOString()
        : nowIso;
      const image = raw.image && /^https?:\/\//i.test(raw.image) ? raw.image : null;

      rows.push({
        title: title.slice(0, 400),
        description,
        image_url: image,
        article_url: articleUrl,
        source_name: (raw.source?.name || 'Entertainment Wire').trim().slice(0, 120),
        category,
        categories: classifyCategories(title, description, category),
        language: raw.lang || lang,
        country: raw.source?.country || cfg.country || null,
        published_at: publishedAt,
        fetched_at: nowIso,
      });
    }

    return { articles: rows, error: null, status: 200 };
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    return {
      articles: [],
      error: isTimeout
        ? 'GNews request timed out. Please try again shortly.'
        : `GNews connection failed: ${err instanceof Error ? err.message : String(err)}`,
      status: isTimeout ? 504 : 502,
    };
  } finally {
    clearTimeout(timer);
  }
}

Deno.serve(async (req: Request): Promise<Response> => {
  const origin = req.headers.get('Origin');
  const corsHeaders = buildCorsHeaders(origin);

  if (origin && !corsHeaders['Access-Control-Allow-Origin']) {
    return jsonResponse(
      { error: `Origin "${origin}" is not allowed.`, code: 'CORS_ORIGIN_DENIED' },
      403,
      { Vary: 'Origin' }
    );
  }

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== 'GET' && req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.', code: 'METHOD_NOT_ALLOWED' }, 405, corsHeaders);
  }

  // Authorize via CRON_SECRET OR valid Supabase user JWT
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const cronSecret = (Deno.env.get('CRON_SECRET') ?? '').trim();
  const providedCron = (req.headers.get('x-cron-secret') ?? '').trim();
  const authHeader = req.headers.get('Authorization') ?? '';

  const isCronAuthorized = cronSecret.length >= 12 && providedCron === cronSecret;
  let isUserAuthorized = false;

  if (!isCronAuthorized && authHeader.startsWith('Bearer ') && supabaseUrl && anonKey) {
    const authClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data, error } = await authClient.auth.getUser();
    if (!error && data.user) isUserAuthorized = true;
  }

  if (!isCronAuthorized && !isUserAuthorized) {
    return jsonResponse(
      { error: 'Authentication required to refresh news.', code: 'UNAUTHORIZED' },
      401,
      corsHeaders
    );
  }

  const gnewsApiKey = (Deno.env.get('GNEWS_API_KEY') ?? '').trim();
  if (!gnewsApiKey || gnewsApiKey.includes('your-gnews-api-key')) {
    return jsonResponse(
      {
        error:
          'GNews API key is not configured yet. Set GNEWS_API_KEY in Supabase Edge Function secrets (and supabase/functions/.env for local dev).',
        code: 'GNEWS_KEY_MISSING',
      },
      500,
      corsHeaders
    );
  }

  if (!supabaseUrl || !serviceKey) {
    return jsonResponse(
      { error: 'Supabase service credentials unavailable.', code: 'SERVER_CONFIG_ERROR' },
      500,
      corsHeaders
    );
  }

  const admin = createClient(supabaseUrl, serviceKey);

  // Parse request options
  let body: Record<string, unknown> = {};
  if (req.method === 'POST') {
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      body = {};
    }
  }
  const url = new URL(req.url);
  const mode = String(body.mode ?? url.searchParams.get('mode') ?? 'manual');
  const rawCategory = String(body.category ?? url.searchParams.get('category') ?? 'all');
  const category: NewsCategory = VALID_CATEGORIES.has(rawCategory)
    ? (rawCategory as NewsCategory)
    : 'all';
  const rawLang = String(body.lang ?? url.searchParams.get('lang') ?? 'en');
  const lang: 'en' | 'hi' = rawLang === 'hi' ? 'hi' : 'en';
  const rawPage = Number(body.page ?? url.searchParams.get('page') ?? 1);
  const page = Number.isInteger(rawPage) && rawPage >= 1 && rawPage <= 10 ? rawPage : 1;
  const force = Boolean(body.force ?? url.searchParams.get('force') === 'true');
  const customQuery = String(body.q ?? url.searchParams.get('q') ?? '').trim();

  // Scheduled mode rotates through core categories while respecting quota
  const targets: Array<{ category: NewsCategory; lang: 'en' | 'hi' }> =
    mode === 'scheduled'
      ? [
          { category: 'all', lang: 'en' },
          { category: 'bollywood', lang: 'en' },
          { category: 'hollywood', lang: 'en' },
          { category: 'ott', lang: 'en' },
          { category: 'all', lang: 'hi' },
        ]
      : [{ category, lang }];

  let totalUpserted = 0;
  let skippedCooldown = 0;
  const collectedArticles: NormalizedNewsRow[] = [];
  const errors: string[] = [];

  for (const target of targets) {
    const syncId = customQuery
      ? `news:search:${target.lang}:p${page}:${customQuery.toLowerCase().slice(0, 48)}`
      : `news:${target.category}:${target.lang}:p${page}`;

    // Respect 30-min cooldown unless forced by an explicit manual Refresh button
    if (!force || mode === 'scheduled') {
      const { data: state } = await admin
        .from('news_sync_state')
        .select('last_fetched_at')
        .eq('id', syncId)
        .maybeSingle();

      if (state?.last_fetched_at) {
        const ageMs = Date.now() - new Date(state.last_fetched_at).getTime();
        if (ageMs < COOLDOWN_MS) {
          skippedCooldown += 1;
          continue;
        }
      }
    }

    const result = await fetchFromGNews(
      gnewsApiKey,
      target.category,
      target.lang,
      page,
      customQuery || undefined
    );

    if (result.error) {
      errors.push(`${target.category}/${target.lang}: ${result.error}`);
      await admin.from('news_sync_state').upsert({
        id: syncId,
        last_fetched_at: new Date().toISOString(),
        article_count: 0,
        last_error: result.error,
      });
      continue;
    }

    if (result.articles.length > 0) {
      const { error: upsertErr } = await admin
        .from('news_articles')
        .upsert(result.articles, { onConflict: 'article_url' });

      if (upsertErr) {
        errors.push(`DB upsert failed: ${upsertErr.message}`);
      } else {
        totalUpserted += result.articles.length;
        collectedArticles.push(...result.articles);
      }
    }

    await admin.from('news_sync_state').upsert({
      id: syncId,
      last_fetched_at: new Date().toISOString(),
      article_count: result.articles.length,
      last_error: null,
    });
  }

  // Retention cleanup: remove articles older than RETENTION_DAYS
  const cutoffIso = new Date(Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  await admin.from('news_articles').delete().lt('published_at', cutoffIso);

  if (errors.length > 0 && totalUpserted === 0 && skippedCooldown === 0) {
    return jsonResponse(
      {
        error: errors[0],
        code: 'GNEWS_FETCH_FAILED',
        upserted: 0,
      },
      502,
      corsHeaders
    );
  }

  return jsonResponse(
    {
      ok: true,
      mode,
      upserted: totalUpserted,
      skippedCooldown,
      errors,
      articles: mode === 'manual' ? collectedArticles : undefined,
      fetchedAt: new Date().toISOString(),
    },
    200,
    corsHeaders
  );
});

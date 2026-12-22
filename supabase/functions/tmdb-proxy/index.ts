// WATCH AS: Restricted server-side TMDB Proxy Edge Function
// Authenticates to api.themoviedb.org using server-side Supabase secrets only.
// Never exposes TMDB credentials or Supabase service-role credentials to browsers.

const TMDB_API_BASE = 'https://api.themoviedb.org/3';
const UPSTREAM_TIMEOUT_MS = 12000;

const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
];

// Strictly allow only the TMDB v3 read endpoints required by WATCH AS
const ALLOWED_PATH_PATTERNS: RegExp[] = [
  /^\/movie\/top_rated$/,
  /^\/movie\/upcoming$/,
  /^\/discover\/movie$/,
  /^\/discover\/tv$/,
  /^\/tv\/top_rated$/,
  /^\/tv\/on_the_air$/,
  /^\/genre\/(movie|tv)\/list$/,
  /^\/trending\/(all|movie|tv)\/(day|week)$/,
  /^\/search\/(movie|tv|multi|person)$/,
  /^\/movie\/\d+$/,
  /^\/movie\/\d+\/release_dates$/,
  /^\/tv\/\d+$/,
  /^\/movie\/\d+\/recommendations$/,
  /^\/tv\/\d+\/recommendations$/,
  /^\/movie\/\d+\/similar$/,
  /^\/tv\/\d+\/similar$/,
  /^\/movie\/\d+\/keywords$/,
  /^\/tv\/\d+\/keywords$/,
  /^\/movie\/\d+\/credits$/,
  /^\/tv\/\d+\/credits$/,
  /^\/movie\/\d+\/videos$/,
  /^\/tv\/\d+\/videos$/,
  /^\/tv\/\d+\/season\/\d+$/,
  /^\/person\/\d+$/,
  /^\/person\/\d+\/combined_credits$/,
];

// Strictly allow only safe query parameters (api_key is never accepted from clients)
const ALLOWED_QUERY_PARAMS = new Set<string>([
  'language',
  'page',
  'query',
  'sort_by',
  'first_air_date.gte',
  'first_air_date.lte',
  'primary_release_date.gte',
  'primary_release_date.lte',
  'release_date.gte',
  'release_date.lte',
  'with_release_type',
  'include_adult',
  'include_null_first_air_dates',
  'region',
  'with_genres',
  'without_genres',
  'with_keywords',
  'with_cast',
  'with_crew',
  'with_original_language',
  'with_origin_country',
  'vote_count.gte',
  'vote_average.gte',
  'primary_release_year',
  'year',
  'first_air_date_year',
  'append_to_response',
]);

function getAllowedOrigins(): Set<string> {
  const raw = Deno.env.get('ALLOWED_ORIGINS') ?? '';
  const configured = raw
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return new Set<string>(
    configured.length > 0 ? configured : DEFAULT_ALLOWED_ORIGINS
  );
}

function buildCorsHeaders(origin: string | null): Record<string, string> {
  const allowed = getAllowedOrigins();
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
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
  corsHeaders: Record<string, string>,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders,
      ...extraHeaders,
    },
  });
}

function isAllowedPath(path: string): boolean {
  if (!path.startsWith('/') || path.includes('..') || path.includes('//') || path.includes('?') || path.includes('#')) {
    return false;
  }
  return ALLOWED_PATH_PATTERNS.some((pattern) => pattern.test(path));
}

Deno.serve(async (req: Request): Promise<Response> => {
  const origin = req.headers.get('Origin');
  const corsHeaders = buildCorsHeaders(origin);

  // Reject disallowed browser origins explicitly
  if (origin && !corsHeaders['Access-Control-Allow-Origin']) {
    return jsonResponse(
      { error: `Origin "${origin}" is not allowed by tmdb-proxy CORS policy.`, code: 'CORS_ORIGIN_DENIED' },
      403,
      { Vary: 'Origin' }
    );
  }

  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  // Only allow read-only GET requests
  if (req.method !== 'GET') {
    return jsonResponse(
      { error: `Method ${req.method} is not allowed. Use GET.`, code: 'METHOD_NOT_ALLOWED' },
      405,
      corsHeaders,
      { Allow: 'GET, OPTIONS' }
    );
  }

  // Enforce Authorization header presence (Supabase gateway also validates JWT when verify_jwt = true)
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ') || authHeader.length < 20) {
    return jsonResponse(
      { error: 'Authentication required to access tmdb-proxy.', code: 'UNAUTHORIZED' },
      401,
      corsHeaders
    );
  }

  // Validate TMDB path strictly against allowlist
  const incomingUrl = new URL(req.url);
  const rawPath = incomingUrl.searchParams.get('path')?.trim() ?? '';

  if (!rawPath || !isAllowedPath(rawPath)) {
    return jsonResponse(
      {
        error: `Disallowed or missing TMDB path: "${rawPath || '(empty)'}".`,
        code: 'DISALLOWED_PATH',
      },
      400,
      corsHeaders
    );
  }

  // Read server-side credentials (never fall back to any client-supplied value)
  const readToken = (Deno.env.get('TMDB_READ_TOKEN') ?? '').trim();
  const apiKey = (Deno.env.get('TMDB_API_KEY') ?? '').trim();
  const hasV4 = readToken.startsWith('eyJ') && readToken.split('.').length === 3;
  const hasV3 = apiKey.length >= 16 && !apiKey.includes('your-tmdb-v3-api-key');

  if (!hasV4 && !hasV3) {
    return jsonResponse(
      {
        error: 'Server secret TMDB_READ_TOKEN (or TMDB_API_KEY) is not configured in Supabase Edge Function secrets.',
        code: 'TMDB_SECRET_MISSING',
      },
      500,
      corsHeaders
    );
  }

  // Construct sanitized upstream TMDB URL
  const upstreamUrl = new URL(`${TMDB_API_BASE}${rawPath}`);
  for (const [key, value] of incomingUrl.searchParams.entries()) {
    if (key === 'path' || !ALLOWED_QUERY_PARAMS.has(key)) continue;
    const trimmed = value.trim();
    if (!trimmed) continue;
    if (key === 'append_to_response') {
      const safeParts = trimmed
        .split(',')
        .map((p) => p.trim())
        .filter((p) => p === 'keywords' || p === 'credits');
      if (safeParts.length > 0) {
        upstreamUrl.searchParams.set(key, Array.from(new Set(safeParts)).join(','));
      }
      continue;
    }
    upstreamUrl.searchParams.set(key, trimmed.slice(0, 200));
  }

  const upstreamHeaders: Record<string, string> = {
    Accept: 'application/json',
  };

  if (hasV4) {
    upstreamHeaders.Authorization = `Bearer ${readToken}`;
  } else {
    upstreamUrl.searchParams.set('api_key', apiKey);
  }

  // Timeout-guarded fetch to TMDB
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  let upstreamRes: Response;
  try {
    upstreamRes = await fetch(upstreamUrl.toString(), {
      method: 'GET',
      headers: upstreamHeaders,
      signal: controller.signal,
    });
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    if (isTimeout) {
      return jsonResponse(
        {
          error: `Upstream TMDB request timed out after ${UPSTREAM_TIMEOUT_MS / 1000}s for ${rawPath}.`,
          code: 'TMDB_TIMEOUT',
        },
        504,
        corsHeaders
      );
    }
    return jsonResponse(
      {
        error: `Upstream TMDB connection failed for ${rawPath}: ${err instanceof Error ? err.message : String(err)}`,
        code: 'TMDB_UNREACHABLE',
      },
      502,
      corsHeaders
    );
  } finally {
    clearTimeout(timeoutId);
  }

  // Parse upstream JSON safely
  const rawBody = await upstreamRes.text();
  let parsed: unknown;
  try {
    parsed = rawBody ? JSON.parse(rawBody) : null;
  } catch {
    return jsonResponse(
      {
        error: `TMDB returned an invalid non-JSON response (HTTP ${upstreamRes.status}) for ${rawPath}.`,
        code: 'INVALID_UPSTREAM_RESPONSE',
      },
      502,
      corsHeaders
    );
  }

  if (!upstreamRes.ok) {
    const tmdbMsg =
      parsed &&
      typeof parsed === 'object' &&
      'status_message' in parsed &&
      typeof (parsed as { status_message?: unknown }).status_message === 'string'
        ? (parsed as { status_message: string }).status_message
        : `TMDB returned HTTP ${upstreamRes.status}.`;

    return jsonResponse(
      {
        error: tmdbMsg,
        code: upstreamRes.status === 401 ? 'TMDB_AUTH_FAILED' : 'TMDB_HTTP_ERROR',
        upstream_status: upstreamRes.status,
      },
      upstreamRes.status,
      corsHeaders
    );
  }

  return new Response(JSON.stringify(parsed), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'private, max-age=300',
      ...corsHeaders,
    },
  });
});

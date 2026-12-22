import fs from 'node:fs'
import path from 'node:path'
import { defineConfig } from 'vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const TMDB_API_BASE = 'https://api.themoviedb.org/3'
const UPSTREAM_TIMEOUT_MS = 12000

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
]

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
])

function loadServerSecrets(rootDir: string): Record<string, string> {
  const candidates = [
    path.resolve(rootDir, 'supabase/functions/.env'),
    path.resolve(rootDir, '.env.server'),
  ]
  const values: Record<string, string> = {}

  for (const file of candidates) {
    if (!fs.existsSync(file)) continue
    const content = fs.readFileSync(file, 'utf8')
    for (const line of content.split(/\r?\n/)) {
      const m = line.match(/^\s*([^#=]+?)=(.*)$/)
      if (m) {
        values[m[1].trim()] = m[2].trim().replace(/^['"]|['"]$/g, '')
      }
    }
    break
  }
  return values
}

function loadServerTmdbSecrets(rootDir: string): { readToken: string; apiKey: string } {
  const values = loadServerSecrets(rootDir)
  return {
    readToken: (process.env.TMDB_READ_TOKEN || values.TMDB_READ_TOKEN || '').trim(),
    apiKey: (process.env.TMDB_API_KEY || values.TMDB_API_KEY || '').trim(),
  }
}

function isAllowedTmdbPath(tmdbPath: string): boolean {
  if (
    !tmdbPath.startsWith('/') ||
    tmdbPath.includes('..') ||
    tmdbPath.includes('//') ||
    tmdbPath.includes('?') ||
    tmdbPath.includes('#')
  ) {
    return false
  }
  return ALLOWED_PATH_PATTERNS.some((pattern) => pattern.test(tmdbPath))
}

function tmdbDevProxyPlugin(): Plugin {
  const responseCache = new Map<string, { expiresAt: number; body: string }>()
  const CACHE_TTL_MS = 60_000

  return {
    name: 'watch-as-tmdb-dev-proxy',
    apply: 'serve', // Dev server only — never included in production builds
    configureServer(server) {
      server.middlewares.use('/__tmdb-proxy', async (req, res) => {
        const sendJson = (status: number, body: Record<string, unknown>, extra?: Record<string, string>) => {
          res.statusCode = status
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          if (extra) {
            for (const [k, v] of Object.entries(extra)) res.setHeader(k, v)
          }
          res.end(JSON.stringify(body))
        }

        if (req.method !== 'GET') {
          sendJson(405, { error: `Method ${req.method} is not allowed. Use GET.`, code: 'METHOD_NOT_ALLOWED' }, { Allow: 'GET' })
          return
        }

        const authHeader = req.headers.authorization ?? ''
        if (!authHeader.startsWith('Bearer ') || authHeader.length < 20) {
          sendJson(401, { error: 'Authentication required to access local TMDB proxy.', code: 'UNAUTHORIZED' })
          return
        }

        const incomingUrl = new URL(req.url || '/', 'http://localhost:5173')
        const rawPath = incomingUrl.searchParams.get('path')?.trim() ?? ''

        if (!rawPath || !isAllowedTmdbPath(rawPath)) {
          sendJson(400, { error: `Disallowed or missing TMDB path: "${rawPath || '(empty)'}".`, code: 'DISALLOWED_PATH' })
          return
        }

        const { readToken, apiKey } = loadServerTmdbSecrets(server.config.root)
        const hasV4 = readToken.startsWith('eyJ') && readToken.split('.').length === 3
        const hasV3 = apiKey.length >= 16 && !apiKey.includes('your-tmdb-v3-api-key')

        if (!hasV4 && !hasV3) {
          sendJson(500, {
            error: 'Server secret TMDB_READ_TOKEN (or TMDB_API_KEY) is missing in supabase/functions/.env.',
            code: 'TMDB_SECRET_MISSING',
          })
          return
        }

        const upstreamUrl = new URL(`${TMDB_API_BASE}${rawPath}`)
        for (const [key, value] of incomingUrl.searchParams.entries()) {
          if (key === 'path' || !ALLOWED_QUERY_PARAMS.has(key)) continue
          const trimmed = value.trim()
          if (!trimmed) continue
          if (key === 'append_to_response') {
            const safeParts = trimmed
              .split(',')
              .map((p) => p.trim())
              .filter((p) => p === 'keywords' || p === 'credits')
            if (safeParts.length > 0) {
              upstreamUrl.searchParams.set(key, Array.from(new Set(safeParts)).join(','))
            }
            continue
          }
          upstreamUrl.searchParams.set(key, trimmed.slice(0, 200))
        }

        // Serve short-lived cached responses (prevents StrictMode double-mount bursts)
        const cacheKey = upstreamUrl.toString()
        const cached = responseCache.get(cacheKey)
        if (cached && cached.expiresAt > Date.now()) {
          res.statusCode = 200
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.setHeader('Cache-Control', 'private, max-age=60')
          res.end(cached.body)
          return
        }

        const upstreamHeaders: Record<string, string> = { Accept: 'application/json' }
        if (hasV4) {
          upstreamHeaders.Authorization = `Bearer ${readToken}`
        } else {
          upstreamUrl.searchParams.set('api_key', apiKey)
        }

        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS)

        const retryDelays = [0, 250, 550, 950]
        let upstreamRes: Response | null = null
        let lastErr: unknown = null

        try {
          for (const delay of retryDelays) {
            if (delay > 0) {
              await new Promise((r) => setTimeout(r, delay))
            }
            if (controller.signal.aborted) break
            try {
              upstreamRes = await fetch(upstreamUrl.toString(), {
                method: 'GET',
                headers: upstreamHeaders,
                signal: controller.signal,
              })
              lastErr = null
              break
            } catch (err) {
              lastErr = err
              if (controller.signal.aborted) break
            }
          }
        } finally {
          clearTimeout(timer)
        }

        if (!upstreamRes) {
          const isTimeout =
            (lastErr instanceof Error && lastErr.name === 'AbortError') || controller.signal.aborted
          if (isTimeout) {
            sendJson(504, {
              error: `Upstream TMDB request timed out after ${UPSTREAM_TIMEOUT_MS / 1000}s for ${rawPath}.`,
              code: 'TMDB_TIMEOUT',
            })
            return
          }
          sendJson(502, {
            error: `Upstream TMDB connection failed for ${rawPath}: ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`,
            code: 'TMDB_UNREACHABLE',
          })
          return
        }

        const rawBody = await upstreamRes.text()
        let parsed: unknown
        try {
          parsed = rawBody ? JSON.parse(rawBody) : null
        } catch {
          sendJson(502, {
            error: `TMDB returned invalid non-JSON (HTTP ${upstreamRes.status}) for ${rawPath}.`,
            code: 'INVALID_UPSTREAM_RESPONSE',
          })
          return
        }

        if (!upstreamRes.ok) {
          const msg =
            parsed &&
            typeof parsed === 'object' &&
            'status_message' in parsed &&
            typeof (parsed as { status_message?: unknown }).status_message === 'string'
              ? (parsed as { status_message: string }).status_message
              : `TMDB returned HTTP ${upstreamRes.status}.`
          sendJson(upstreamRes.status, {
            error: msg,
            code: upstreamRes.status === 401 ? 'TMDB_AUTH_FAILED' : 'TMDB_HTTP_ERROR',
            upstream_status: upstreamRes.status,
          })
          return
        }

        const serialized = JSON.stringify(parsed)
        responseCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, body: serialized })

        res.statusCode = 200
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.setHeader('Cache-Control', 'private, max-age=300')
        res.end(serialized)
      })
    },
  }
}

function gnewsDevProxyPlugin(): Plugin {
  const GNEWS_BASE = 'https://gnews.io/api/v4'
  const CACHE_TTL_MS = 30 * 60 * 1000
  const cache = new Map<string, { expiresAt: number; body: string }>()

  const CATEGORY_MAP: Record<string, { endpoint: 'top-headlines' | 'search'; query: string; country?: string }> = {
    all: { endpoint: 'top-headlines', query: '', country: 'in' },
    bollywood: { endpoint: 'search', query: 'Bollywood OR Hindi movie OR Indian cinema', country: 'in' },
    hollywood: { endpoint: 'search', query: 'Hollywood movie OR box office OR Oscar' },
    ott: { endpoint: 'search', query: 'Netflix OR "Prime Video" OR Disney+ OR Hotstar OR OTT release' },
    anime: { endpoint: 'search', query: 'anime movie OR Crunchyroll OR manga adaptation' },
    upcoming_movies: { endpoint: 'search', query: '"upcoming movie" OR "release date" OR "in theatres"' },
    web_series: { endpoint: 'search', query: '"web series" OR "new season" OR "TV series" premiere' },
    trailers: { endpoint: 'search', query: 'movie trailer OR official teaser OR trailer launch' },
    casting: { endpoint: 'search', query: 'cast OR casting OR "joins the cast" movie OR series' },
  }

  return {
    name: 'watch-as-gnews-dev-proxy',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__news-proxy', async (req, res) => {
        const sendJson = (status: number, body: Record<string, unknown>) => {
          res.statusCode = status
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(JSON.stringify(body))
        }

        if (req.method !== 'GET') {
          sendJson(405, { error: 'Method not allowed. Use GET.', code: 'METHOD_NOT_ALLOWED' })
          return
        }

        const authHeader = req.headers.authorization ?? ''
        if (!authHeader.startsWith('Bearer ') || authHeader.length < 20) {
          sendJson(401, { error: 'Authentication required.', code: 'UNAUTHORIZED' })
          return
        }

        const secrets = loadServerSecrets(server.config.root)
        const apiKey = (process.env.GNEWS_API_KEY || secrets.GNEWS_API_KEY || '').trim()
        if (!apiKey || apiKey.includes('your-gnews-api-key')) {
          sendJson(500, {
            error:
              'GNews API key is not configured yet. Add GNEWS_API_KEY=<your-key> to supabase/functions/.env (for local dev) and Supabase Edge Function secrets (for production).',
            code: 'GNEWS_KEY_MISSING',
          })
          return
        }

        const incoming = new URL(req.url || '/', 'http://localhost:5173')
        const rawCat = (incoming.searchParams.get('category') || 'all').trim()
        const category = CATEGORY_MAP[rawCat] ? rawCat : 'all'
        const lang = incoming.searchParams.get('lang') === 'hi' ? 'hi' : 'en'
        const customQ = (incoming.searchParams.get('q') || '').trim().slice(0, 120)
        const rawPage = Number(incoming.searchParams.get('page') || '1')
        const page = Number.isInteger(rawPage) && rawPage >= 1 && rawPage <= 10 ? rawPage : 1
        const force = incoming.searchParams.get('force') === 'true'

        const cfg = CATEGORY_MAP[category]
        const endpoint = customQ.length >= 2 || cfg.endpoint === 'search' ? 'search' : 'top-headlines'
        const upstreamUrl = new URL(`${GNEWS_BASE}/${endpoint}`)
        upstreamUrl.searchParams.set('apikey', apiKey)
        upstreamUrl.searchParams.set('lang', lang)
        upstreamUrl.searchParams.set('max', '10')
        upstreamUrl.searchParams.set('page', String(page))
        upstreamUrl.searchParams.set('sortby', 'publishedAt')
        if (endpoint === 'top-headlines') {
          upstreamUrl.searchParams.set('category', 'entertainment')
          if (cfg.country) upstreamUrl.searchParams.set('country', cfg.country)
        } else {
          upstreamUrl.searchParams.set('q', customQ.length >= 2 ? customQ : cfg.query)
          if (customQ.length < 2 && cfg.country) upstreamUrl.searchParams.set('country', cfg.country)
        }

        const cacheKey = `${category}:${lang}:${page}:${customQ.toLowerCase()}`
        const cached = cache.get(cacheKey)
        if (!force && cached && cached.expiresAt > Date.now()) {
          res.statusCode = 200
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(cached.body)
          return
        }

        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS)
        try {
          const upstreamRes = await fetch(upstreamUrl.toString(), {
            method: 'GET',
            headers: { Accept: 'application/json' },
            signal: controller.signal,
          })
          const text = await upstreamRes.text()
          let parsed: { articles?: unknown[]; errors?: string[] | Record<string, string> } = {}
          try {
            parsed = text ? JSON.parse(text) : {}
          } catch {
            sendJson(502, { error: `GNews returned invalid JSON (HTTP ${upstreamRes.status}).`, code: 'INVALID_RESPONSE' })
            return
          }
          if (!upstreamRes.ok) {
            const msg = Array.isArray(parsed.errors)
              ? parsed.errors.join(' ')
              : parsed.errors && typeof parsed.errors === 'object'
                ? Object.values(parsed.errors).join(' ')
                : `GNews returned HTTP ${upstreamRes.status}.`
            sendJson(upstreamRes.status, { error: msg, code: 'GNEWS_HTTP_ERROR' })
            return
          }
          const payload = JSON.stringify({
            articles: Array.isArray(parsed.articles) ? parsed.articles : [],
            category,
            lang,
            page,
            fetchedAt: new Date().toISOString(),
          })
          cache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, body: payload })
          res.statusCode = 200
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(payload)
        } catch (err) {
          const isTimeout = err instanceof Error && err.name === 'AbortError'
          sendJson(isTimeout ? 504 : 502, {
            error: isTimeout ? 'GNews request timed out.' : `GNews unreachable: ${err instanceof Error ? err.message : String(err)}`,
            code: isTimeout ? 'GNEWS_TIMEOUT' : 'GNEWS_UNREACHABLE',
          })
        } finally {
          clearTimeout(timer)
        }
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), tmdbDevProxyPlugin(), gnewsDevProxyPlugin()],
  server: {
    port: 5173,
    open: false,
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('@supabase')) return 'supabase'
            if (id.includes('framer-motion')) return 'motion'
            if (id.includes('@dnd-kit')) return 'dnd'
            if (id.includes('react-router') || id.includes('node_modules/react/')) return 'react-core'
          }
        },
      },
    },
  },
})

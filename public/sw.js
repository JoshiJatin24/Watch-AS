// WATCH AS Service Worker (PWA)
// STRICT PRIVACY & FRESHNESS RULE:
//   - NEVER caches Supabase API, Auth tokens, TMDB proxy, GNews proxy, or Edge Functions.
//   - Caches ONLY public static shell assets & icons for fast installs and clean offline navigation.

const CACHE_NAME = 'watch-as-static-v2';
const OFFLINE_URL = '/offline.html';

const PRECACHE_ASSETS = [
  OFFLINE_URL,
  '/manifest.webmanifest',
  '/favicon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
  '/icons/favicon-32.png',
];

function isSensitiveOrDynamicRequest(url, req) {
  const path = url.pathname || '';
  const host = url.hostname || '';
  if (req.headers.has('authorization')) {
    return true;
  }
  // Never cache Supabase, Edge Functions, dev proxies, TMDB API, GNews API, or auth callbacks
  if (host.includes('supabase.co') || host.includes('themoviedb.org') || host.includes('gnews.io')) {
    return true;
  }
  if (
    path.startsWith('/__tmdb-proxy') ||
    path.startsWith('/__news-proxy') ||
    path.startsWith('/functions/') ||
    path.startsWith('/auth') ||
    path.startsWith('/rest/') ||
    path.startsWith('/storage/') ||
    path.startsWith('/@') ||
    path.startsWith('/src/') ||
    path.includes('/node_modules/')
  ) {
    return true;
  }
  return false;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  // Strictly bypass API, auth, dev, and user-specific requests
  if (isSensitiveOrDynamicRequest(url, req)) return;

  // Navigation requests: network-first, fall back gracefully to offline.html
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(async () => {
        const cache = await caches.open(CACHE_NAME);
        return (await cache.match(OFFLINE_URL)) || Response.error();
      })
    );
    return;
  }

  // Same-origin static assets only: stale-while-revalidate
  if (url.origin === self.location.origin) {
    const isStaticAsset =
      url.pathname.startsWith('/assets/') ||
      url.pathname.startsWith('/icons/') ||
      /\.(?:svg|png|jpe?g|webp|woff2?|css|js|webmanifest)$/i.test(url.pathname);

    if (!isStaticAsset) return;

    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(req);
        const networkPromise = fetch(req)
          .then((res) => {
            if (res && res.ok && res.type === 'basic') {
              cache.put(req, res.clone()).catch(() => undefined);
            }
            return res;
          })
          .catch(() => cached || Response.error());

        return cached || networkPromise;
      })
    );
  }
});

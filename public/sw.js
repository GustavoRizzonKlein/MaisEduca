/* Service worker do MaisEduca (PWA).
 *
 * Estratégia:
 * - Páginas (navegação): rede primeiro; sem internet, usa a última versão guardada
 *   ou a tela offline.
 * - Arquivos do build (/_expo/static, /assets, ícones, fontes): cache primeiro. Os nomes
 *   têm hash, então uma versão nova do app nunca reaproveita arquivo velho.
 * - Supabase e qualquer outro domínio: nunca passam pelo cache (dados sempre atuais).
 */
const VERSION = 'v1';
const STATIC_CACHE = `maiseduca-static-${VERSION}`;
const PAGES_CACHE = `maiseduca-pages-${VERSION}`;
const PRECACHE = ['/', '/offline.html', '/manifest.json', '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keep = [STATIC_CACHE, PAGES_CACHE];
      for (const key of await caches.keys()) {
        if (key.startsWith('maiseduca-') && !keep.includes(key)) await caches.delete(key);
      }
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

function isStaticAsset(url) {
  return (
    url.pathname.startsWith('/_expo/static/') ||
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/icons/') ||
    /\.(?:js|css|woff2?|ttf|otf|png|jpe?g|svg|webp|ico)$/.test(url.pathname)
  );
}

async function networkFirstPage(event) {
  const cache = await caches.open(PAGES_CACHE);
  try {
    const response = (await event.preloadResponse) || (await fetch(event.request));
    if (response.ok) cache.put(event.request, response.clone());
    return response;
  } catch {
    const cached =
      (await cache.match(event.request, { ignoreSearch: true })) ||
      (await caches.match('/', { cacheName: STATIC_CACHE }));
    return cached || caches.match('/offline.html');
  }
}

async function cacheFirstAsset(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok && response.type === 'basic') {
    const cache = await caches.open(STATIC_CACHE);
    cache.put(request, response.clone());
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // Supabase, Expo push etc.
  if (url.pathname === '/sw.js') return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstPage(event));
  } else if (isStaticAsset(url)) {
    event.respondWith(cacheFirstAsset(request));
  }
});

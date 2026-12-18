// Cache previously visited public pages and their resources for offline reading.
const CACHE_NAME = 'eb-reader-v2';

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('eb-reader-') && k !== CACHE_NAME)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function isCacheableResponse(res) {
  if (!res || res.status !== 200 || res.type !== 'basic') return false;
  const cc = (res.headers.get('cache-control') || '').toLowerCase();
  if (cc.includes('no-store') || cc.includes('private')) return false;
  return true;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/__auth/')) return;

  const immutable = url.pathname.startsWith('/_astro/') ||
    /\/readings-[a-f0-9]{16}\.json$/.test(url.pathname);
  const pagefind = url.pathname.startsWith('/pagefind/');
  const navigation = req.mode === 'navigate';
  if (!immutable && !navigation && !pagefind &&
      !url.pathname.includes('/assets/') && !url.pathname.endsWith('.json') &&
      !url.pathname.endsWith('/')) return;

  // Resume is a client-side scroll instruction. Keep all other query parameters.
  if (navigation && url.searchParams.get('resume') === '1') url.searchParams.delete('resume');
  const key = navigation ? url.href : req;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME).catch(() => null);
    if (!cache) return fetch(req);
    if (immutable) {
      const hit = await cache.match(key);
      if (hit) return hit;
    }
    let response;
    try {
      response = await fetch(req, immutable ? {} : { cache: 'no-cache' });
    } catch (error) {
      const hit = await cache.match(key);
      if (hit) return hit;
      throw error;
    }
    if (!response.redirected && isCacheableResponse(response)) {
      // A full cache must not turn a successful online request into an error.
      event.waitUntil(cache.put(key, response.clone()).catch(() => {}));
    } else if (response.status < 500) {
      event.waitUntil(cache.delete(key).catch(() => {}));
    }
    return response;
  })());
});

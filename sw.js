// Service worker: keeps the app working offline at the gym.
// Every file is served from the cache first, then refreshed in the
// background, so a change shows up the next time the app opens.
// Bump VERSION whenever you add or rename a file in SHELL.
const VERSION = 'v2';
const CACHE = 'strength-' + VERSION;
const SHELL = [
  './', 'index.html', 'program.json', 'manifest.webmanifest',
  'css/app.css', 'js/app.js',
  'fonts/plex-sans.woff2', 'fonts/plex-serif-500.woff2', 'fonts/plex-serif-600.woff2',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // query strings and the cache: 'no-cache' hint don't change which file it is
    const hit = await cache.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' && await cache.match('index.html'));
    const fresh = fetch(req.url, { cache: 'no-cache' }).then((res) => {
      if (res.ok) cache.put(req.url.split('?')[0], res.clone());
      return res;
    }).catch(() => null);
    if (hit) { e.waitUntil(fresh); return hit; }
    return (await fresh) || new Response('Offline and not cached yet.', { status: 503, headers: { 'Content-Type': 'text/plain' } });
  })());
});

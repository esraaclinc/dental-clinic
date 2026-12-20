/* عيادة د. إسراء — service worker
 * Keeps the app shell so the system opens with no connection.
 * Her data is cached by the app itself (localStorage), not here: the clinic documents
 * change constantly, so this worker never stores or serves them.
 */
const VERSION = 'clinic-shell-v10';
const SHELL = [
  './',
  './index.html',
  './requests.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-512-maskable.png',
  './icons/apple-touch-icon.png',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-storage-compat.js',
  'https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&family=IBM+Plex+Sans+Arabic:wght@400;500&display=swap'
];
const NEVER_CACHE = ['firestore.googleapis.com', 'identitytoolkit.googleapis.com', 'securetoken.googleapis.com', 'firebaseio.com'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await Promise.all(SHELL.map(async (url) => {
      try { await cache.add(new Request(url, { cache: 'reload' })); }
      catch (e) { console.warn('sw: could not cache ' + url, e); }
    }));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== VERSION && k !== 'sw-test').map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

/* Test hook: while a cache entry named sw-test/__offline-test exists, this worker
 * answers every request as if the device had no network. Nothing creates that entry
 * in normal use; it exists so the offline path can be exercised from a test. */
async function forcedOffline() {
  try { const c = await caches.open('sw-test'); return !!(await c.match('/__offline-test')); }
  catch (e) { return false; }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (NEVER_CACHE.some(h => url.hostname.endsWith(h))) {          // live data: always the network
    /* test hook: while the offline-test entry exists, live-data calls fail like a dead connection */
    event.respondWith((async () => {
      if (await forcedOffline()) return Response.error();
      return fetch(req);
    })());
    return;
  }

  event.respondWith((async () => {
    const offline = await forcedOffline();
    const isShell = url.origin === self.location.origin && !/\.(png|jpe?g|webp|svg|ico|css|js|webmanifest)$/i.test(url.pathname);
    const sameOriginAsset = url.origin === self.location.origin;
    const thirdPartyAsset = ['www.gstatic.com', 'fonts.googleapis.com', 'fonts.gstatic.com'].includes(url.hostname);

    if (req.mode === 'navigate' || isShell) {
      try {
        if (offline) throw new Error('forced offline');
        return await fetch(req);
      } catch (e) {
        const page = url.pathname.endsWith('requests.html') ? './requests.html' : './index.html';
        const cached = (await caches.match(page)) || (await caches.match('./index.html'));
        if (cached) return cached;
        return new Response('مفيش اتصال والنسخة المحفوظة مش موجودة. افتحي التطبيق مرة والنت شغال.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      }
    }

    if (sameOriginAsset || thirdPartyAsset) {
      const cached = await caches.match(req);
      if (cached) return cached;
      if (offline) return Response.error();
      try {
        const res = await fetch(req);
        if (res && (res.ok || res.type === 'opaque')) {
          const cache = await caches.open(VERSION);
          cache.put(req, res.clone());
        }
        return res;
      } catch (err) {
        return cached || Response.error();
      }
    }
    return fetch(req);
  })());
});

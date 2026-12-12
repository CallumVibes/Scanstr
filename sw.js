// Scanstr service worker.
//
// v1 was cache-first for every same-origin GET, including index.html. That meant
// the first visit pinned the app forever: new deploys were never seen, because the
// cached shell was always served before the network was consulted. Fixed here —
// HTML and the manifest are network-first, so a reload always gets the new build,
// and only the icons stay cache-first.
const CACHE = 'scanstr-v2';
const SHELL = ['./', './index.html', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png', './icons/icon-512-maskable.png'];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    // one 404 must not fail the whole install, or the install silently downgrades
    await Promise.all(SHELL.map(u => c.add(u).catch(() => {})));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)));
    self.clients.claim();
  })());
});

const isShell = url =>
  url.pathname.endsWith('/') ||
  url.pathname.endsWith('.html') ||
  url.pathname.endsWith('.webmanifest');

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const url = new URL(r.url);
  if (url.origin !== location.origin) return;      // relays, tiles, blossom, CDN: untouched

  if (r.mode === 'navigate' || isShell(url)) {
    // network-first: fresh build wins, cache only covers being offline
    e.respondWith((async () => {
      try {
        const res = await fetch(r, { cache: 'no-store' });
        if (res.ok) (await caches.open(CACHE)).put(r, res.clone());
        return res;
      } catch (err) {
        return (await caches.match(r)) || (await caches.match('./index.html')) || Response.error();
      }
    })());
    return;
  }

  // icons and anything else static: cache-first, refreshed in the background
  e.respondWith((async () => {
    const cached = await caches.match(r);
    const live = fetch(r).then(async res => {
      if (res.ok) (await caches.open(CACHE)).put(r, res.clone());
      return res;
    }).catch(() => null);
    return cached || (await live) || Response.error();
  })());
});

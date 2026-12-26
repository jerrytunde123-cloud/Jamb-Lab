/* JambLab service worker — makes the app installable on Android and keeps
   the shell available on flaky connections. API, CDN and analytics requests
   are never intercepted. */

const CACHE = 'jamblab-shell-v3';
const SHELL = ['/', '/manifest.webmanifest', '/assets/icon-192.png', '/assets/icon-512.png'];

self.addEventListener('install', function(event) {
  event.waitUntil(
    caches.open(CACHE)
      .then(function(cache) { return cache.addAll(SHELL); })
      .then(function() { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function(event) {
  event.waitUntil(
    caches.keys()
      .then(function(keys) {
        return Promise.all(keys.filter(function(key) {
          return key !== CACHE;
        }).map(function(key) { return caches.delete(key); }));
      })
      .then(function() { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function(event) {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // App shell: network-first so deploys are picked up immediately, with the
  // cached shell as an offline fallback.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then(function(res) {
          // Only the app shell at "/" belongs in the "/" cache slot — other
          // pages (/admin, /share, …) must not overwrite it.
          if (url.pathname === '/') {
            const copy = res.clone();
            caches.open(CACHE).then(function(cache) { cache.put('/', copy); });
          }
          return res;
        })
        .catch(function() {
          return caches.match('/').then(function(cached) {
            return cached || caches.match(req);
          });
        })
    );
    return;
  }

  // Static assets: cache-first (Vite fingerprints them).
  event.respondWith(
    caches.match(req).then(function(cached) {
      if (cached) return cached;
      return fetch(req).then(function(res) {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then(function(cache) { cache.put(req, copy); });
        }
        return res;
      });
    })
  );
});

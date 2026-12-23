'use strict';

// Only public artwork belongs here. Offline cards and rules will need separate
// stores with their own ownership, revision and invalidation policies.
const PREFIX = 'dnd-grove-art-';
const CACHE = PREFIX + 'v1';
const ART = new Set([
  '/assets/grove/stream.webp',
  '/assets/grove/companions.webp',
  '/assets/grove/chapters.webp',
  '/assets/grove/owl.webp',
  '/assets/grove/apple-touch-icon.png',
  '/assets/grove/icon-192.png',
  '/assets/grove/icon-512.png',
  '/assets/grove/maskable-512.png'
]);

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  const names = await caches.keys();
  await Promise.all(names.filter(name => name.startsWith(PREFIX) && name !== CACHE)
    .map(name => caches.delete(name)));
  await self.clients.claim();
})()));

function cacheable(response, path) {
  const type = path.endsWith('.png') ? 'image/png' : 'image/webp';
  return response.status === 200 && response.type === 'basic' && !response.redirected &&
    response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() === type &&
    !/private|no-store/i.test(response.headers.get('Cache-Control') || '') &&
    !/\*|authorization|cookie/i.test(response.headers.get('Vary') || '');
}

async function saveArtwork(path, response) {
  const copy = cacheable(response, path) ? response.clone() : null;
  const cache = await caches.open(CACHE);
  if (copy) await cache.put(path, copy);
  else if (response.status < 500) await cache.delete(path);
}

async function artwork(event, path) {
  let response;
  try {
    // Make a clean request so cookies, referrers and custom headers never enter the cache.
    response = await fetch(path, {
      mode: 'same-origin', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-cache'
    });
  } catch (error) {
    const saved = await caches.match(path, { cacheName: CACHE }).catch(() => null);
    if (saved) return saved;
    throw error;
  }

  // Do not block image rendering on disk writes or a full storage quota.
  event.waitUntil(saveArtwork(path, response).catch(() => {}));
  return response;
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.destination !== 'image' || request.cache === 'no-store' ||
      request.headers.has('Range') || request.headers.has('Authorization')) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.search || !ART.has(url.pathname)) return;
  event.respondWith(artwork(event, url.pathname));
});

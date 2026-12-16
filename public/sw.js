// TileLoop service worker: keeps the offline field planner (/field) and the
// demo usable without a connection. Signed-in pages are never cached, so
// private project data does not stay on the device through this worker.
const CACHE = "tileloop-v1";
const OFFLINE_PAGES = ["/field", "/demo"];
const PRECACHE = ["/field", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png"];

// Cache a page and the hashed script and style files it references, so it
// can start offline even on the first visit.
async function cachePageWithAssets(cache, path) {
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok) return;
  await cache.put(path, response.clone());
  const html = await response.text();
  const assets = [...new Set(html.match(/\/_next\/static\/[^"'\s)]+/g) || [])];
  await Promise.all(assets.map((asset) => cache.add(asset).catch(() => {})));
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(PRECACHE.filter((path) => !OFFLINE_PAGES.includes(path)).map((path) => cache.add(path).catch(() => {})));
    await cachePageWithAssets(cache, "/field").catch(() => {});
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  if (event.data?.type !== "cache-urls" || !Array.isArray(event.data.urls)) return;
  const urls = event.data.urls.filter((url) => {
    try {
      const parsed = new URL(url);
      return parsed.origin === self.location.origin && parsed.pathname.startsWith("/_next/static/");
    } catch {
      return false;
    }
  });
  event.waitUntil(caches.open(CACHE).then((cache) => Promise.all(urls.map((url) => cache.match(url).then((hit) => hit || cache.add(url)).catch(() => {})))));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  // Hashed build files never change: serve from cache first.
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(caches.match(request).then((cached) => cached || fetch(request).then((response) => {
      if (response.ok) caches.open(CACHE).then((cache) => cache.put(request, response.clone()));
      return response;
    })));
    return;
  }

  // Pages: always try the network; fall back to the cached offline pages.
  if (request.mode === "navigate") {
    const offlinePage = OFFLINE_PAGES.includes(url.pathname) ? url.pathname : null;
    event.respondWith(fetch(request).then((response) => {
      if (offlinePage && response.ok) {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(offlinePage, copy));
      }
      return response;
    }).catch(async () => (offlinePage && await caches.match(offlinePage)) || (await caches.match("/field")) || Response.error()));
  }
});

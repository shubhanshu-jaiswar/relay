const CACHE_VERSION = "v1";
const SHELL_CACHE = `meetcrm-shell-${CACHE_VERSION}`;
const STATIC_CACHE = `meetcrm-static-${CACHE_VERSION}`;
const PAGES_CACHE = `meetcrm-pages-${CACHE_VERSION}`;
const MAX_CACHED_PAGES = 8;

const PRECACHE_URLS = [
  "/offline.html",
  "/manifest.webmanifest",
  "/apple-touch-icon.png",
  "/icons/icon-192x192.png",
  "/icons/icon-512x512.png",
  "/icons/icon-maskable-512x512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  const allowed = new Set([SHELL_CACHE, STATIC_CACHE, PAGES_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => {
            if (!allowed.has(key)) {
              return caches.delete(key);
            }
            return Promise.resolve(false);
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "CLEAR_USER_CACHE") {
    event.waitUntil(caches.delete(PAGES_CACHE));
  }
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

function isStaticAsset(pathname) {
  return (
    pathname.startsWith("/_next/static/") ||
    pathname.startsWith("/icons/") ||
    pathname === "/favicon.ico" ||
    pathname === "/apple-touch-icon.png" ||
    pathname === "/manifest.webmanifest" ||
    /\.(?:png|jpg|jpeg|webp|svg|ico|woff2?|ttf|css)$/i.test(pathname)
  );
}

async function trimCache(cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length <= maxEntries) return;
  const excess = keys.length - maxEntries;
  for (let i = 0; i < excess; i++) {
    await cache.delete(keys[i]);
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache authenticated API responses with meeting/contact data.
  // Always use network-first for API requests and fail cleanly offline.
  if (url.pathname.startsWith("/api/")) {
    event.respondWith(
      fetch(request).catch(
        () =>
          new Response(
            JSON.stringify({
              error: "Offline — network connection required.",
            }),
            {
              status: 503,
              headers: { "Content-Type": "application/json" },
            }
          )
      )
    );
    return;
  }

  // Static assets & icons: cache-first with network fallback + refresh.
  if (isStaticAsset(url.pathname)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) {
          return cached;
        }
        return fetch(request).then((response) => {
          if (response && response.ok && response.type === "basic") {
            const copy = response.clone();
            caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      })
    );
    return;
  }

  // Page navigations: network-first, caching only the last-visited app pages,
  // and falling back to cached last-visited page or offline.html when offline.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const isAuthRedirect =
            response.redirected && new URL(response.url).pathname === "/login";
          if (
            response.ok &&
            !isAuthRedirect &&
            url.pathname !== "/login" &&
            !request.headers.has("next-router-prefetch")
          ) {
            const copy = response.clone();
            const cacheKey = new Request(url.pathname, { method: "GET" });
            caches
              .open(PAGES_CACHE)
              .then((cache) => cache.put(cacheKey, copy))
              .then(() => trimCache(PAGES_CACHE, MAX_CACHED_PAGES))
              .catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const pagesCache = await caches.open(PAGES_CACHE);
          const cachedPage =
            (await pagesCache.match(url.pathname)) ||
            (await pagesCache.match("/"));
          if (cachedPage) return cachedPage;
          const offlineFallback = await caches.match("/offline.html");
          return (
            offlineFallback ||
            new Response("Offline", {
              status: 503,
              headers: { "Content-Type": "text/plain" },
            })
          );
        })
    );
  }
});

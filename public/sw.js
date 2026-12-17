/* Daraven Offline-First Service Worker */
const SHELL_CACHE = "daraven-shell-v1";
const STATIC_CACHE = "daraven-static-v1";
const PAGE_CACHE = "daraven-pages-v1";
const EXPECTED_CACHES = new Set([SHELL_CACHE, STATIC_CACHE, PAGE_CACHE]);

const PRECACHE_URLS = [
  "/",
  "/auth",
  "/dashboard",
  "/pos",
  "/stock",
  "/money",
  "/more",
  "/customers",
  "/sales",
  "/expenses",
  "/offline-queue",
  "/settings",
  "/site.webmanifest",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-maskable-512.png",
  "/apple-touch-icon.png",
  "/favicon-32x32.png",
  "/favicon-16x16.png",
  "/favicon.png",
  "/favicon.ico",
];

function isCacheableResponse(response) {
  return Boolean(
    response && response.ok && (response.type === "basic" || response.type === "cors"),
  );
}

function normalizedPageKey(url) {
  return new Request(`${url.origin}${url.pathname}`, { method: "GET" });
}

function shouldBypassRequest(request, url) {
  if (request.method !== "GET") return true;
  if (url.protocol !== "http:" && url.protocol !== "https:") return true;

  // Never intercept Supabase auth/REST/storage/RPC or payment/server endpoints.
  if (url.hostname.endsWith(".supabase.co") || url.hostname.endsWith(".supabase.in")) {
    return true;
  }
  if (
    url.pathname.startsWith("/_serverFn/") ||
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/auth/callback") ||
    url.pathname.startsWith("/@vite/") ||
    url.pathname.startsWith("/@react-refresh") ||
    url.pathname.startsWith("/__vite_ping")
  ) {
    return true;
  }
  return false;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) =>
        Promise.allSettled(
          PRECACHE_URLS.map(async (path) => {
            try {
              const res = await fetch(path, { credentials: "same-origin" });
              if (res && res.ok) {
                await cache.put(path, res.clone());
              }
            } catch {
              // Ignore individual offline misses during SW install
            }
          }),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names.map((name) =>
            EXPECTED_CACHES.has(name) ? Promise.resolve() : caches.delete(name),
          ),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (!event.data || typeof event.data !== "object") return;
  if (event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }
  if (event.data.type === "WARM_ROUTES" && Array.isArray(event.data.routes)) {
    const routes = event.data.routes.filter((r) => typeof r === "string" && r.startsWith("/"));
    event.waitUntil(
      caches.open(PAGE_CACHE).then((cache) =>
        Promise.allSettled(
          routes.map(async (route) => {
            try {
              const existing = await cache.match(route);
              if (existing) return;
              const res = await fetch(route, { credentials: "same-origin" });
              if (res && res.ok) {
                await cache.put(route, res.clone());
              }
            } catch {
              // Ignore route warming error when offline
            }
          }),
        ),
      ),
    );
  }
});

async function handleNavigationRequest(request, url) {
  const pageCache = await caches.open(PAGE_CACHE);
  const cacheKey = normalizedPageKey(url);

  try {
    const networkRes = await fetch(request);
    if (isCacheableResponse(networkRes)) {
      await pageCache.put(cacheKey, networkRes.clone());
    }
    return networkRes;
  } catch {
    const cachedExact = await pageCache.match(cacheKey);
    if (cachedExact) return cachedExact;

    const shellCache = await caches.open(SHELL_CACHE);
    const shellExact = await shellCache.match(url.pathname);
    if (shellExact) return shellExact;

    const dashboardFallback =
      (await pageCache.match(`${url.origin}/dashboard`)) ||
      (await shellCache.match("/dashboard")) ||
      (await pageCache.match(`${url.origin}/`)) ||
      (await shellCache.match("/"));
    if (dashboardFallback) return dashboardFallback;

    return new Response("Offline — open Daraven once while connected to cache this screen.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}

async function cacheFirstStatic(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;

  const shellCache = await caches.open(SHELL_CACHE);
  const shellMatch = await shellCache.match(request);
  if (shellMatch) return shellMatch;

  try {
    const networkRes = await fetch(request);
    if (isCacheableResponse(networkRes)) {
      await cache.put(request, networkRes.clone());
    }
    return networkRes;
  } catch {
    return new Response("", { status: 504 });
  }
}

async function staleWhileRevalidateAsset(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request);
  const fetchPromise = fetch(request)
    .then(async (networkRes) => {
      if (isCacheableResponse(networkRes)) {
        await cache.put(request, networkRes.clone());
      }
      return networkRes;
    })
    .catch(() => null);

  if (cached) return cached;
  const networkRes = await fetchPromise;
  return networkRes || new Response("", { status: 504 });
}

async function networkFirstModule(request) {
  const cache = await caches.open(STATIC_CACHE);
  try {
    const networkRes = await fetch(request);
    if (isCacheableResponse(networkRes)) {
      await cache.put(request, networkRes.clone());
    }
    return networkRes;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    return new Response("", { status: 504 });
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);

  if (shouldBypassRequest(request, url)) return;

  if (request.mode === "navigate") {
    event.respondWith(handleNavigationRequest(request, url));
    return;
  }

  // Google Fonts
  if (url.origin === "https://fonts.googleapis.com" || url.origin === "https://fonts.gstatic.com") {
    event.respondWith(staleWhileRevalidateAsset(request));
    return;
  }

  if (url.origin !== self.location.origin) return;

  // Same-origin manifest, icons, and images
  if (
    url.pathname === "/site.webmanifest" ||
    /\.(?:png|jpg|jpeg|webp|svg|ico|woff2?)$/i.test(url.pathname)
  ) {
    event.respondWith(cacheFirstStatic(request));
    return;
  }

  // Production hashed build chunks
  if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/_build/")) {
    event.respondWith(staleWhileRevalidateAsset(request));
    return;
  }

  // Dev & CSS/JS module requests (NetworkFirst preserves dev reload changes and still works offline)
  if (
    request.destination === "script" ||
    request.destination === "style" ||
    request.destination === "worker" ||
    url.pathname.endsWith(".css") ||
    url.pathname.endsWith(".js") ||
    url.pathname.endsWith(".ts") ||
    url.pathname.endsWith(".tsx")
  ) {
    event.respondWith(networkFirstModule(request));
  }
});

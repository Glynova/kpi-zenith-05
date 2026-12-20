/* Daraven Offline-First Service Worker */
const SHELL_CACHE = "daraven-shell-v7";
const STATIC_CACHE = "daraven-static-v7";
const PAGE_CACHE = "daraven-pages-v7";
const CACHE_VERSION = "v7";
const EXPECTED_CACHES = new Set([SHELL_CACHE, STATIC_CACHE, PAGE_CACHE]);
const DEFAULT_CORE_ROUTES = [
  "/",
  "/pricing",
  "/auth",
  "/auth/staff",
  "/cashier-home",
  "/dashboard",
  "/pos",
  "/stock",
  "/stock/add",
  "/stock/bulk",
  "/stock/barcodes",
  "/stock/count",
  "/money",
  "/more",
  "/customers",
  "/sales",
  "/expenses",
  "/invoices",
  "/tables",
  "/time-clock",
  "/attendance",
  "/employees",
  "/suppliers",
  "/purchase-orders",
  "/reports",
  "/daily-close",
  "/offline-queue",
  "/settings",
];

function isCacheableResponse(response) {
  return Boolean(
    response && response.ok && (response.type === "basic" || response.type === "cors"),
  );
}

function isCacheableModuleResponse(response) {
  if (!isCacheableResponse(response)) return false;
  const contentType = (response.headers.get("content-type") || "").toLowerCase();
  return !contentType.includes("text/html");
}

function normalizedPageKey(url) {
  return new Request(`${url.origin}${url.pathname}`, { method: "GET" });
}

async function fetchWithTimeout(resource, timeoutMs, extraInit) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(resource, {
      ...(extraInit || {}),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

function normalizeAssetCandidate(raw, cleanOrigin) {
  const trimmed = String(raw || "").trim();
  if (
    !trimmed ||
    trimmed.startsWith("data:") ||
    trimmed.startsWith("blob:") ||
    trimmed.startsWith("mailto:") ||
    trimmed.startsWith("#")
  ) {
    return null;
  }

  let path = "";
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    path = trimmed;
  } else if (cleanOrigin && trimmed.startsWith(`${cleanOrigin}/`)) {
    path = trimmed.slice(cleanOrigin.length);
  } else {
    return null;
  }

  const withoutHash = path.split("#")[0];
  if (!withoutHash) return null;

  if (
    withoutHash.startsWith("/_serverFn/") ||
    withoutHash.startsWith("/api/") ||
    withoutHash.startsWith("/auth/callback") ||
    withoutHash === "/sw.js" ||
    withoutHash.startsWith("/__vite_ping")
  ) {
    return null;
  }

  const pathnameOnly = withoutHash.split("?")[0] || "";
  if (
    pathnameOnly.startsWith("/assets/") ||
    pathnameOnly.startsWith("/_build/") ||
    pathnameOnly.startsWith("/src/") ||
    pathnameOnly.startsWith("/node_modules/") ||
    pathnameOnly.startsWith("/@") ||
    pathnameOnly === "/site.webmanifest" ||
    /\.(?:js|mjs|cjs|css|tsx?|jsx?|woff2?|png|jpe?g|svg|ico|webp)$/i.test(pathnameOnly)
  ) {
    return withoutHash;
  }
  return null;
}

function extractAssetUrlsFromHtml(html, origin) {
  if (!html || typeof html !== "string") return [];
  const results = new Set();
  const cleanOrigin = origin.replace(/\/+$/, "");

  const patterns = [
    /\b(?:src|href)\s*=\s*(?:"([^"]+)"|'([^']+)')/gi,
    /\bimport\s*\(\s*(?:"([^"]+)"|'([^']+)')\s*\)/g,
    /\bfrom\s+(?:"([^"]+)"|'([^']+)')/g,
  ];

  for (const pattern of patterns) {
    let match = pattern.exec(html);
    while (match !== null) {
      const candidate = normalizeAssetCandidate(match[1] || match[2] || "", cleanOrigin);
      if (candidate) {
        results.add(candidate);
      }
      match = pattern.exec(html);
    }
  }
  return Array.from(results);
}

async function warmStaticAssetList(assetPaths) {
  if (!Array.isArray(assetPaths) || assetPaths.length === 0) return;
  const staticCache = await caches.open(STATIC_CACHE);
  const unique = [];
  const seen = new Set();
  for (const rawPath of assetPaths) {
    const normalized = normalizeAssetCandidate(rawPath, self.location.origin);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      unique.push(normalized);
    }
  }

  const BATCH_SIZE = 8;
  for (let i = 0; i < unique.length; i += BATCH_SIZE) {
    const slice = unique.slice(i, i + BATCH_SIZE);
    await Promise.allSettled(
      slice.map(async (assetPath) => {
        try {
          const existing = await staticCache.match(assetPath, { ignoreVary: true });
          if (existing) return;
          const res = await fetchWithTimeout(assetPath, 4500, { credentials: "same-origin" });
          if (isCacheableResponse(res)) {
            await staticCache.put(assetPath, res.clone());
          }
        } catch {
          // Ignore individual asset misses
        }
      }),
    );
  }
}

async function cacheAssetsFromHtmlResponse(response, origin) {
  try {
    const contentType = response.headers.get("content-type") || "";
    if (!contentType.includes("text/html")) return;
    const html = await response.text();
    const assetUrls = extractAssetUrlsFromHtml(html, origin);
    await warmStaticAssetList(assetUrls);
  } catch {
    // Ignore HTML parsing errors
  }
}

async function warmRouteList(routes) {
  if (!Array.isArray(routes) || routes.length === 0) return;
  const cleanRoutes = routes.filter((r) => typeof r === "string" && r.startsWith("/"));
  if (cleanRoutes.length === 0) return;
  const cache = await caches.open(PAGE_CACHE);
  const BATCH_SIZE = 4;
  for (let i = 0; i < cleanRoutes.length; i += BATCH_SIZE) {
    const slice = cleanRoutes.slice(i, i + BATCH_SIZE);
    await Promise.allSettled(
      slice.map(async (route) => {
        try {
          const routeUrl = new URL(route, self.location.origin);
          const cacheKey = normalizedPageKey(routeUrl);
          const existing = await cache.match(cacheKey, { ignoreVary: true });
          if (existing) return;
          const res = await fetchWithTimeout(routeUrl.pathname, 4500, {
            credentials: "same-origin",
          });
          if (isCacheableResponse(res)) {
            await cache.put(cacheKey, res.clone());
            await cacheAssetsFromHtmlResponse(res.clone(), self.location.origin);
          }
        } catch {
          // Ignore route warming error when offline
        }
      }),
    );
  }
}

let manifestWarmInFlight = null;

async function warmFromManifest() {
  if (manifestWarmInFlight) return manifestWarmInFlight;
  manifestWarmInFlight = (async () => {
    try {
      const res = await fetchWithTimeout("/pwa-assets.json", 4000, {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!res || !res.ok) return;
      const manifest = await res.json();
      if (Array.isArray(manifest?.assets)) {
        await warmStaticAssetList(manifest.assets);
      }
      if (Array.isArray(manifest?.routes)) {
        await warmRouteList(manifest.routes);
      }
    } catch {
      // Manifest may be absent or device offline
    } finally {
      manifestWarmInFlight = null;
    }
  })();
  return manifestWarmInFlight;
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
    url.pathname === "/pwa-assets.json"
  ) {
    return true;
  }
  return false;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then(async (cache) => {
        const coreInstallUrls = [
          "/",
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
        await Promise.allSettled(
          coreInstallUrls.map(async (path) => {
            try {
              const res = await fetchWithTimeout(path, 8000, { credentials: "same-origin" });
              if (res && res.ok) {
                await cache.put(path, res.clone());
                if (path === "/") {
                  await cacheAssetsFromHtmlResponse(res.clone(), self.location.origin);
                }
              }
            } catch {
              // Ignore individual offline misses during SW install
            }
          }),
        );
      })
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

async function computeCacheStatus(routesInput) {
  const routes =
    Array.isArray(routesInput) && routesInput.length > 0
      ? routesInput.filter((r) => typeof r === "string" && r.startsWith("/"))
      : DEFAULT_CORE_ROUTES;
  const pageCache = await caches.open(PAGE_CACHE);
  const shellCache = await caches.open(SHELL_CACHE);
  const staticCache = await caches.open(STATIC_CACHE);

  let cachedRouteCount = 0;
  for (const route of routes) {
    const routeUrl = new URL(route, self.location.origin);
    const cacheKey = normalizedPageKey(routeUrl);
    const hit =
      (await pageCache.match(cacheKey, { ignoreVary: true })) ||
      (await shellCache.match(routeUrl.pathname, { ignoreVary: true }));
    if (hit) cachedRouteCount += 1;
  }

  const staticKeys = await staticCache.keys();
  const shellKeys = await shellCache.keys();
  return {
    cachedRouteCount,
    totalCoreRoutes: routes.length,
    cachedAssetCount: staticKeys.length + shellKeys.length,
    cacheVersion: CACHE_VERSION,
  };
}

async function broadcastToClients(payload, directSource) {
  try {
    if (directSource && typeof directSource.postMessage === "function") {
      directSource.postMessage(payload);
    }
    const allClients = await self.clients.matchAll({ includeUncontrolled: true, type: "window" });
    for (const client of allClients) {
      if (client !== directSource) {
        client.postMessage(payload);
      }
    }
  } catch {
    // Ignore client messaging errors
  }
}

async function warmRouteListWithProgress(routes, assets, directSource) {
  const cleanRoutes =
    Array.isArray(routes) && routes.length > 0
      ? routes.filter((r) => typeof r === "string" && r.startsWith("/"))
      : DEFAULT_CORE_ROUTES;

  if (Array.isArray(assets) && assets.length > 0) {
    await warmStaticAssetList(assets);
  }
  await warmFromManifest();

  const cache = await caches.open(PAGE_CACHE);
  const BATCH_SIZE = 4;
  for (let i = 0; i < cleanRoutes.length; i += BATCH_SIZE) {
    const slice = cleanRoutes.slice(i, i + BATCH_SIZE);
    await Promise.allSettled(
      slice.map(async (route) => {
        try {
          const routeUrl = new URL(route, self.location.origin);
          const cacheKey = normalizedPageKey(routeUrl);
          const res = await fetchWithTimeout(routeUrl.pathname, 6000, {
            credentials: "same-origin",
          });
          if (isCacheableResponse(res)) {
            await cache.put(cacheKey, res.clone());
            await cacheAssetsFromHtmlResponse(res.clone(), self.location.origin);
          }
        } catch {
          // Ignore individual offline misses
        }
      }),
    );
    const progressStatus = await computeCacheStatus(cleanRoutes);
    await broadcastToClients(
      { type: "OFFLINE_WARM_PROGRESS", ...progressStatus, done: false },
      directSource,
    );
  }

  const finalStatus = await computeCacheStatus(cleanRoutes);
  await broadcastToClients(
    { type: "OFFLINE_CACHE_STATUS", ...finalStatus, done: true },
    directSource,
  );
}

self.addEventListener("message", (event) => {
  if (!event.data || typeof event.data !== "object") return;
  if (event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }
  if (event.data.type === "GET_CACHE_STATUS") {
    event.waitUntil(
      computeCacheStatus(event.data.routes).then(async (status) => {
        const payload = { type: "OFFLINE_CACHE_STATUS", ...status, done: true };
        if (event.ports && event.ports[0]) {
          event.ports[0].postMessage(payload);
        } else {
          await broadcastToClients(payload, event.source);
        }
      }),
    );
    return;
  }
  if (event.data.type === "WARM_ALL_NOW") {
    event.waitUntil(warmRouteListWithProgress(event.data.routes, event.data.assets, event.source));
    return;
  }
  if (event.data.type === "WARM_MANIFEST") {
    event.waitUntil(
      warmFromManifest().then(async () => {
        const status = await computeCacheStatus(DEFAULT_CORE_ROUTES);
        await broadcastToClients(
          { type: "OFFLINE_CACHE_STATUS", ...status, done: true },
          event.source,
        );
      }),
    );
    return;
  }
  if (event.data.type === "WARM_ASSETS" && Array.isArray(event.data.assets)) {
    event.waitUntil(warmStaticAssetList(event.data.assets));
    return;
  }
  if (event.data.type === "WARM_ROUTES" && Array.isArray(event.data.routes)) {
    event.waitUntil(
      warmRouteList(event.data.routes).then(async () => {
        const status = await computeCacheStatus(event.data.routes);
        await broadcastToClients(
          { type: "OFFLINE_CACHE_STATUS", ...status, done: true },
          event.source,
        );
      }),
    );
  }
});

function buildOfflineFallbackResponse() {
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Daraven — Saved Workspace</title>
  <style>
    body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#f8fafc;color:#0f172a;font-family:system-ui,-apple-system,sans-serif;padding:24px;}
    .card{max-width:380px;width:100%;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:28px;text-align:center;box-shadow:0 6px 24px rgba(15,23,42,.06);}
    h1{margin:0 0 8px;font-size:20px;font-weight:800;}
    p{margin:0 0 20px;font-size:14px;line-height:1.5;color:#475569;}
    .actions{display:grid;gap:10px;}
    a,button{display:inline-flex;align-items:center;justify-content:center;width:100%;height:44px;border-radius:10px;border:0;background:#2563eb;color:#fff;font-size:14px;font-weight:700;text-decoration:none;cursor:pointer;}
    a.secondary{background:#f1f5f9;color:#0f172a;}
  </style>
</head>
<body>
  <div class="card">
    <h1>Working offline</h1>
    <p>Open your saved workspace below or reconnect briefly to finish syncing new pages onto this device.</p>
    <div class="actions">
      <a href="/dashboard">Open saved workspace</a>
      <a href="/pos" class="secondary">Open POS register</a>
      <button type="button" onclick="window.location.reload()">Try again</button>
    </div>
  </div>
</body>
</html>`;
  return new Response(html, {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

async function resolveCachedNavigationResponse(request, url) {
  const pageCache = await caches.open(PAGE_CACHE);
  const cacheKey = normalizedPageKey(url);

  const cachedExact = await pageCache.match(cacheKey, { ignoreVary: true });
  if (cachedExact) return cachedExact;

  const cachedRaw = await pageCache.match(request, { ignoreVary: true });
  if (cachedRaw) return cachedRaw;

  const shellCache = await caches.open(SHELL_CACHE);
  const shellExact = await shellCache.match(url.pathname, { ignoreVary: true });
  if (shellExact) return shellExact;

  const shellCandidates = [
    `${url.origin}/dashboard`,
    `${url.origin}/pos`,
    `${url.origin}/`,
    `${url.origin}/auth`,
  ];
  for (const candidate of shellCandidates) {
    const pageHit = await pageCache.match(candidate, { ignoreVary: true });
    if (pageHit) return pageHit;
  }

  for (const candidate of ["/dashboard", "/pos", "/", "/auth"]) {
    const shellHit = await shellCache.match(candidate, { ignoreVary: true });
    if (shellHit) return shellHit;
  }

  return buildOfflineFallbackResponse();
}

async function handleNavigationRequest(request, url) {
  const pageCache = await caches.open(PAGE_CACHE);
  const cacheKey = normalizedPageKey(url);

  try {
    const networkRes = await fetchWithTimeout(request, 4500);
    if (isCacheableResponse(networkRes)) {
      await pageCache.put(cacheKey, networkRes.clone());
      void cacheAssetsFromHtmlResponse(networkRes.clone(), url.origin);
      return networkRes;
    }
    // Never overwrite or replace offline-capable cached UI with server 5xx pages while flaky
    if (networkRes && networkRes.status >= 500) {
      return resolveCachedNavigationResponse(request, url);
    }
    return networkRes;
  } catch {
    return resolveCachedNavigationResponse(request, url);
  }
}

async function cacheFirstStatic(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request, { ignoreVary: true });
  if (cached) return cached;

  const shellCache = await caches.open(SHELL_CACHE);
  const shellMatch = await shellCache.match(request, { ignoreVary: true });
  if (shellMatch) return shellMatch;

  try {
    const networkRes = await fetchWithTimeout(request, 3500);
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
  const cached = await cache.match(request, { ignoreVary: true });
  const fetchPromise = fetchWithTimeout(request, 3500)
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

function isViteDevModulePath(pathname) {
  return (
    pathname.startsWith("/@") ||
    pathname.startsWith("/__vite_ping") ||
    pathname.startsWith("/node_modules/") ||
    pathname.startsWith("/src/")
  );
}

async function networkFirstModule(request, url) {
  // Never abort live Vite dev module transforms/imports with a short timeout —
  // doing so returns HTTP 504 and breaks dynamic imports (e.g. client.tsx).
  if (isViteDevModulePath(url.pathname)) {
    const cache = await caches.open(STATIC_CACHE);
    try {
      const networkRes = await fetch(request);
      if (isCacheableModuleResponse(networkRes)) {
        void cache.put(request, networkRes.clone());
        return networkRes;
      }
      if (networkRes && networkRes.status >= 500) {
        const cached = await cache.match(request, { ignoreVary: true });
        if (cached && isCacheableModuleResponse(cached)) return cached;
      }
      return networkRes;
    } catch {
      const cached = await cache.match(request, { ignoreVary: true });
      if (cached && isCacheableModuleResponse(cached)) return cached;
      if (url.pathname.startsWith("/__vite_ping")) {
        return new Response("{}", {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.pathname.startsWith("/@vite/") || url.pathname.startsWith("/@react-refresh")) {
        return new Response("export {};\n", {
          status: 200,
          headers: { "Content-Type": "application/javascript; charset=utf-8" },
        });
      }
      return new Response("", { status: 504 });
    }
  }

  const cache = await caches.open(STATIC_CACHE);
  try {
    const networkRes = await fetchWithTimeout(request, 8000);
    if (isCacheableModuleResponse(networkRes)) {
      await cache.put(request, networkRes.clone());
      return networkRes;
    }
    if (networkRes && networkRes.status >= 500) {
      const cached = await cache.match(request, { ignoreVary: true });
      if (cached && isCacheableModuleResponse(cached)) return cached;
    }
    return networkRes;
  } catch {
    const cached = await cache.match(request, { ignoreVary: true });
    if (cached && isCacheableModuleResponse(cached)) return cached;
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
    url.pathname.startsWith("/@") ||
    url.pathname.startsWith("/__vite_ping") ||
    url.pathname.startsWith("/src/") ||
    url.pathname.startsWith("/node_modules/") ||
    url.pathname.endsWith(".css") ||
    url.pathname.endsWith(".js") ||
    url.pathname.endsWith(".ts") ||
    url.pathname.endsWith(".tsx")
  ) {
    event.respondWith(networkFirstModule(request, url));
  }
});

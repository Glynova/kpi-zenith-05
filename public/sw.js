/* Daraven Offline-First Service Worker */
const SHELL_CACHE = "daraven-shell-v3";
const STATIC_CACHE = "daraven-static-v3";
const PAGE_CACHE = "daraven-pages-v3";
const EXPECTED_CACHES = new Set([SHELL_CACHE, STATIC_CACHE, PAGE_CACHE]);

const PRECACHE_URLS = [
  "/",
  "/auth",
  "/auth/staff",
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

  await Promise.allSettled(
    assetPaths.map(async (rawPath) => {
      const assetPath = normalizeAssetCandidate(rawPath, self.location.origin);
      if (!assetPath) return;
      try {
        const existing = await staticCache.match(assetPath, { ignoreVary: true });
        if (existing) return;
        const res = await fetch(assetPath, { credentials: "same-origin" });
        if (isCacheableResponse(res)) {
          await staticCache.put(assetPath, res.clone());
        }
      } catch {
        // Ignore individual asset misses
      }
    }),
  );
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
    url.pathname.startsWith("/auth/callback")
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
        await Promise.allSettled(
          PRECACHE_URLS.map(async (path) => {
            try {
              const res = await fetch(path, { credentials: "same-origin" });
              if (res && res.ok) {
                await cache.put(path, res.clone());
                if (path === "/" || path === "/auth" || path === "/dashboard") {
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

self.addEventListener("message", (event) => {
  if (!event.data || typeof event.data !== "object") return;
  if (event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }
  if (event.data.type === "WARM_ASSETS" && Array.isArray(event.data.assets)) {
    event.waitUntil(warmStaticAssetList(event.data.assets));
    return;
  }
  if (event.data.type === "WARM_ROUTES" && Array.isArray(event.data.routes)) {
    const routes = event.data.routes.filter((r) => typeof r === "string" && r.startsWith("/"));
    event.waitUntil(
      caches.open(PAGE_CACHE).then((cache) =>
        Promise.allSettled(
          routes.map(async (route) => {
            try {
              const routeUrl = new URL(route, self.location.origin);
              const cacheKey = normalizedPageKey(routeUrl);
              const res = await fetch(routeUrl.pathname, { credentials: "same-origin" });
              if (res && res.ok) {
                await cache.put(cacheKey, res.clone());
                await cacheAssetsFromHtmlResponse(res.clone(), self.location.origin);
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

function buildOfflineFallbackResponse() {
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Daraven — Offline</title>
  <style>
    body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#f8fafc;color:#0f172a;font-family:system-ui,-apple-system,sans-serif;padding:24px;}
    .card{max-width:380px;width:100%;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:28px;text-align:center;box-shadow:0 6px 24px rgba(15,23,42,.06);}
    h1{margin:0 0 8px;font-size:20px;font-weight:800;}
    p{margin:0 0 20px;font-size:14px;line-height:1.5;color:#475569;}
    a,button{display:inline-flex;align-items:center;justify-content:center;width:100%;height:44px;border-radius:10px;border:0;background:#2563eb;color:#fff;font-size:14px;font-weight:700;text-decoration:none;cursor:pointer;}
  </style>
</head>
<body>
  <div class="card">
    <h1>You're offline</h1>
    <p>This screen has not been saved for offline use yet. Open your saved shop workspace or try again once connected.</p>
    <a href="/dashboard">Open saved workspace</a>
  </div>
</body>
</html>`;
  return new Response(html, {
    status: 503,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

async function handleNavigationRequest(request, url) {
  const pageCache = await caches.open(PAGE_CACHE);
  const cacheKey = normalizedPageKey(url);

  try {
    const networkRes = await fetch(request);
    if (isCacheableResponse(networkRes)) {
      await pageCache.put(cacheKey, networkRes.clone());
      void cacheAssetsFromHtmlResponse(networkRes.clone(), url.origin);
    }
    return networkRes;
  } catch {
    const cachedExact = await pageCache.match(cacheKey, { ignoreVary: true });
    if (cachedExact) return cachedExact;

    const cachedRaw = await pageCache.match(request, { ignoreVary: true });
    if (cachedRaw) return cachedRaw;

    const shellCache = await caches.open(SHELL_CACHE);
    const shellExact = await shellCache.match(url.pathname, { ignoreVary: true });
    if (shellExact) return shellExact;

    const dashboardFallback =
      (await pageCache.match(`${url.origin}/dashboard`, { ignoreVary: true })) ||
      (await shellCache.match("/dashboard", { ignoreVary: true })) ||
      (await pageCache.match(`${url.origin}/`, { ignoreVary: true })) ||
      (await shellCache.match("/", { ignoreVary: true }));
    if (dashboardFallback) return dashboardFallback;

    return buildOfflineFallbackResponse();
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
  const cached = await cache.match(request, { ignoreVary: true });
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

async function networkFirstModule(request, url) {
  const cache = await caches.open(STATIC_CACHE);
  try {
    const networkRes = await fetch(request);
    if (isCacheableResponse(networkRes)) {
      await cache.put(request, networkRes.clone());
    }
    return networkRes;
  } catch {
    const cached = await cache.match(request, { ignoreVary: true });
    if (cached) return cached;
    // Allow Vite dev client ping/refresh modules to fail cleanly when testing offline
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

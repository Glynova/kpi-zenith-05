import test from "node:test";
import assert from "node:assert/strict";

import {
  extractHtmlAssetPaths,
  extractLoadedSameOriginAssetPaths,
  resolveAuthUserWithOfflineFallback,
  shouldClearAuthOnStateChange,
} from "./offline-resilience.ts";

test("resolveAuthUserWithOfflineFallback falls back to cached user when offline", async () => {
  const cached = { id: "u-1", email: "shop@example.com", name: "Ana" };
  let fetchCalled = false;

  const result = await resolveAuthUserWithOfflineFallback({
    isOnline: false,
    fetchUser: async () => {
      fetchCalled = true;
      return null;
    },
    fetchSessionUser: async () => null,
    loadCachedUser: async () => cached,
    saveCachedUser: () => {},
    isOfflineError: () => true,
  });

  assert.equal(fetchCalled, false);
  assert.deepEqual(result, { user: cached, fromOfflineCache: true });
});

test("resolveAuthUserWithOfflineFallback falls back to cached user when fetchUser throws network error", async () => {
  const cached = { id: "u-2", email: "owner@example.com", name: "Ben" };

  const result = await resolveAuthUserWithOfflineFallback({
    isOnline: true,
    fetchUser: async () => {
      throw new TypeError("Failed to fetch");
    },
    fetchSessionUser: async () => null,
    loadCachedUser: async () => cached,
    saveCachedUser: () => {},
    isOfflineError: (err) => err instanceof Error && /Failed to fetch/.test(err.message),
  });

  assert.deepEqual(result, { user: cached, fromOfflineCache: true });
});

test("resolveAuthUserWithOfflineFallback recovers cached user on AuthRetryableFetchError under lie-fi", async () => {
  const cached = { id: "u-liefi", email: "cashier@shop.test", name: "Marco" };
  const retryableErr = Object.assign(new Error("Request timed out"), {
    name: "AuthRetryableFetchError",
    status: 0,
  });

  const result = await resolveAuthUserWithOfflineFallback({
    isOnline: true,
    fetchUser: async () => {
      throw retryableErr;
    },
    fetchSessionUser: async () => null,
    loadCachedUser: async () => cached,
    saveCachedUser: () => {},
    isOfflineError: (err) =>
      err instanceof Error &&
      (err.name === "AuthRetryableFetchError" || /timed out/i.test(err.message)),
  });

  assert.deepEqual(result, { user: cached, fromOfflineCache: true });
});

test("resolveAuthUserWithOfflineFallback saves fresh live user when online", async () => {
  const live = { id: "u-3", email: "live@example.com", name: "Carla" };
  let savedId = "";

  const result = await resolveAuthUserWithOfflineFallback({
    isOnline: true,
    fetchUser: async () => live,
    fetchSessionUser: async () => null,
    loadCachedUser: async () => null,
    saveCachedUser: (user) => {
      savedId = user.id;
    },
    isOfflineError: () => false,
  });

  assert.equal(savedId, "u-3");
  assert.deepEqual(result, { user: live, fromOfflineCache: false });
});

test("shouldClearAuthOnStateChange preserves session while offline or on failed TOKEN_REFRESHED unless SIGNED_OUT", () => {
  assert.equal(
    shouldClearAuthOnStateChange({
      event: "TOKEN_REFRESHED",
      hasSessionUser: false,
      isOnline: false,
    }),
    false,
  );
  assert.equal(
    shouldClearAuthOnStateChange({
      event: "TOKEN_REFRESHED",
      hasSessionUser: false,
      isOnline: true,
    }),
    false,
  );
  assert.equal(
    shouldClearAuthOnStateChange({ event: "SIGNED_OUT", hasSessionUser: false, isOnline: false }),
    true,
  );
  assert.equal(
    shouldClearAuthOnStateChange({ event: "SIGNED_OUT", hasSessionUser: false, isOnline: true }),
    true,
  );
});

test("extractHtmlAssetPaths extracts same-origin scripts, stylesheets, inline ES imports, and build chunks cleanly", () => {
  const html = `
    <html>
      <head>
        <link rel="stylesheet" href="/assets/app-123.css" />
        <link rel="modulepreload" href="https://daraven.com/_build/chunk-abc.js" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter" />
        <script type="module" src="/@vite/client"></script>
        <script type="module" src="/src/entry-client.tsx?v=1"></script>
        <script type="module">import("/@id/virtual:tanstack-start-dev-client-entry")</script>
      </head>
      <body>
        <a href="/pos">POS</a>
      </body>
    </html>
  `;
  const assets = extractHtmlAssetPaths(html, "https://daraven.com");
  assert.deepEqual(assets, [
    "/assets/app-123.css",
    "/_build/chunk-abc.js",
    "/@vite/client",
    "/src/entry-client.tsx?v=1",
    "/@id/virtual:tanstack-start-dev-client-entry",
  ]);
});

test("extractLoadedSameOriginAssetPaths filters out server endpoints and external URLs while preserving asset queries", () => {
  const urls = [
    "http://localhost:3000/@id/virtual:tanstack-start-dev-client-entry",
    "http://localhost:3000/node_modules/.vite/deps/react.js?v=1234",
    "http://localhost:3000/src/routes/auth.tsx?tsr-split=component",
    "http://localhost:3000/_serverFn/demo_promo",
    "http://localhost:3000/api/health",
    "http://localhost:3000/sw.js",
    "http://localhost:3000/__vite_ping",
    "https://xyz.supabase.co/rest/v1/products",
    "http://localhost:3000/icon-192.png",
  ];

  assert.deepEqual(extractLoadedSameOriginAssetPaths(urls, "http://localhost:3000"), [
    "/@id/virtual:tanstack-start-dev-client-entry",
    "/node_modules/.vite/deps/react.js?v=1234",
    "/src/routes/auth.tsx?tsr-split=component",
    "/icon-192.png",
  ]);
});

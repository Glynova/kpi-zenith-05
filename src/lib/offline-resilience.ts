export type MinimalAuthUser = {
  id: string;
  email: string;
  name: string;
};

export async function resolveAuthUserWithOfflineFallback(options: {
  isOnline: boolean;
  fetchUser: () => Promise<MinimalAuthUser | null>;
  fetchSessionUser: () => Promise<MinimalAuthUser | null>;
  loadCachedUser: () => Promise<MinimalAuthUser | null>;
  saveCachedUser: (user: MinimalAuthUser) => Promise<void> | void;
  isOfflineError: (err: unknown) => boolean;
}): Promise<{ user: MinimalAuthUser | null; fromOfflineCache: boolean }> {
  const { isOnline, fetchUser, fetchSessionUser, loadCachedUser, saveCachedUser, isOfflineError } =
    options;

  try {
    if (isOnline) {
      const liveUser = await fetchUser();
      if (liveUser) {
        await saveCachedUser(liveUser);
        return { user: liveUser, fromOfflineCache: false };
      }
    }

    const sessionUser = await fetchSessionUser().catch(() => null);
    if (sessionUser) {
      await saveCachedUser(sessionUser);
      return { user: sessionUser, fromOfflineCache: false };
    }

    if (!isOnline) {
      const cached = await loadCachedUser().catch(() => null);
      if (cached?.id) {
        return { user: cached, fromOfflineCache: true };
      }
    }

    return { user: null, fromOfflineCache: false };
  } catch (err) {
    if (!isOnline || isOfflineError(err)) {
      const cached = await loadCachedUser().catch(() => null);
      if (cached?.id) {
        return { user: cached, fromOfflineCache: true };
      }
    }
    return { user: null, fromOfflineCache: false };
  }
}

export function shouldClearAuthOnStateChange(options: {
  event: string;
  hasSessionUser: boolean;
  isOnline: boolean;
}): boolean {
  const { event, hasSessionUser, isOnline } = options;
  if (hasSessionUser) return false;
  if (event === "SIGNED_OUT") return true;
  if (event === "TOKEN_REFRESHED") return false;
  // Never wipe an active cached session just because Supabase token refresh failed offline
  return isOnline;
}

function normalizeSameOriginAssetCandidate(raw: string, normalizedOrigin: string): string | null {
  const trimmed = raw.trim();
  if (
    !trimmed ||
    trimmed.startsWith("data:") ||
    trimmed.startsWith("blob:") ||
    trimmed.startsWith("mailto:") ||
    trimmed.startsWith("#")
  ) {
    return null;
  }

  let pathnameAndSearch = "";
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    pathnameAndSearch = trimmed;
  } else if (normalizedOrigin && trimmed.startsWith(`${normalizedOrigin}/`)) {
    pathnameAndSearch = trimmed.slice(normalizedOrigin.length);
  } else {
    return null;
  }

  const cleanPath = pathnameAndSearch.split("#")[0];
  if (!cleanPath) return null;

  if (
    cleanPath.startsWith("/_serverFn/") ||
    cleanPath.startsWith("/api/") ||
    cleanPath.startsWith("/auth/callback") ||
    cleanPath === "/sw.js" ||
    cleanPath.startsWith("/__vite_ping")
  ) {
    return null;
  }

  const pathnameOnly = cleanPath.split("?")[0] ?? "";
  const looksLikeAsset =
    pathnameOnly.startsWith("/assets/") ||
    pathnameOnly.startsWith("/_build/") ||
    pathnameOnly.startsWith("/src/") ||
    pathnameOnly.startsWith("/node_modules/") ||
    pathnameOnly.startsWith("/@") ||
    pathnameOnly === "/site.webmanifest" ||
    /\.(?:js|mjs|cjs|css|tsx?|jsx?|woff2?|png|jpe?g|svg|ico|webp)$/i.test(pathnameOnly);

  return looksLikeAsset ? cleanPath : null;
}

/**
 * Extracts same-origin script, modulepreload, stylesheet, and inline ES import URLs
 * from an HTML document string so the service worker can warm code/CSS chunks without DOMParser.
 */
export function extractHtmlAssetPaths(html: string, origin: string): string[] {
  if (!html || typeof html !== "string") return [];
  const results = new Set<string>();
  const normalizedOrigin = origin.replace(/\/+$/, "");

  const patterns = [
    /\b(?:src|href)\s*=\s*(?:"([^"]+)"|'([^']+)')/gi,
    /\bimport\s*\(\s*(?:"([^"]+)"|'([^']+)')\s*\)/g,
    /\bfrom\s+(?:"([^"]+)"|'([^']+)')/g,
  ];

  for (const pattern of patterns) {
    let match: RegExpExecArray | null = pattern.exec(html);
    while (match !== null) {
      const candidate = normalizeSameOriginAssetCandidate(
        match[1] ?? match[2] ?? "",
        normalizedOrigin,
      );
      if (candidate) {
        results.add(candidate);
      }
      match = pattern.exec(html);
    }
  }

  return Array.from(results);
}

/**
 * Filters browser resource timing URLs down to cacheable same-origin code/style/font/image assets
 * so active pages can warm transitive JS/CSS dependencies in the service worker cache.
 */
export function extractLoadedSameOriginAssetPaths(
  resourceUrls: readonly string[],
  origin: string,
): string[] {
  if (!Array.isArray(resourceUrls) || resourceUrls.length === 0) return [];
  const results = new Set<string>();
  const normalizedOrigin = origin.replace(/\/+$/, "");

  for (const raw of resourceUrls) {
    if (typeof raw !== "string") continue;
    const candidate = normalizeSameOriginAssetCandidate(raw, normalizedOrigin);
    if (candidate) {
      results.add(candidate);
    }
  }

  return Array.from(results);
}

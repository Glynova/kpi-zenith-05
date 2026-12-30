const FALLBACK_APP_URL = "https://daraven.com";

/** Use only the configured application origin for external checkout returns. */
export function getConfiguredAppOrigin(configuredUrl?: string | null): string {
  if (!configuredUrl) return FALLBACK_APP_URL;
  try {
    const url = new URL(configuredUrl);
    if (url.protocol !== "https:" || !url.hostname) return FALLBACK_APP_URL;
    return url.origin;
  } catch {
    return FALLBACK_APP_URL;
  }
}

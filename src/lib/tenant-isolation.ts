import type { QueryClient } from "@tanstack/react-query";
import { clearImageSrcCache } from "@/lib/storage-images";

export const BUSINESS_STORAGE_KEY = "kpioptiva-business";
export const WAREHOUSE_STORAGE_KEY = "kpioptiva-warehouse";
export const LEGACY_LOCAL_WORKSPACE_KEY = "daraven-shop-workspace-v1";
export const RECENT_SEARCHES_KEY_PREFIX = "daraven-recent-searches";
export const BUSINESS_CHANGED_EVENT = "daraven:business-changed";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TENANT_SCOPED_QUERY_PREFIXES = new Set([
  "shop-workspace",
  "business-settings",
  "business-onboarding",
  "purchase-returns-list",
  "alerts",
  "alert-counts",
  "receipt-settings",
  "subscription",
  "billing-history",
  "team-members",
  "locations",
]);

/** Returns a tenant-isolated localStorage key for Search Everything recent queries. */
export function recentSearchesStorageKey(businessId?: string | null): string {
  const clean = businessId?.trim();
  return clean ? `${RECENT_SEARCHES_KEY_PREFIX}:${clean}` : RECENT_SEARCHES_KEY_PREFIX;
}

/**
 * Broadcasts an active business change across tabs/contexts, clears stale branch & signed URL
 * state, and keeps `kpioptiva-business` / `kpioptiva-warehouse` consistent.
 */
export function broadcastBusinessSwitch(businessId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(BUSINESS_STORAGE_KEY, businessId);
    window.localStorage.removeItem(WAREHOUSE_STORAGE_KEY);
    clearImageSrcCache();
    window.dispatchEvent(new CustomEvent(BUSINESS_CHANGED_EVENT, { detail: { businessId } }));
  } catch {
    // ignore storage errors in restricted contexts
  }
}

/**
 * Clears any React Query caches tied to a previous business so cross-tenant records
 * never flash or remain readable after switching businesses.
 */
export function evictTenantCaches(queryClient: QueryClient, nextBusinessId?: string | null): void {
  const cleanNext = nextBusinessId?.trim() || null;
  queryClient.removeQueries({
    predicate: (query) => {
      const key = query.queryKey;
      if (!Array.isArray(key) || key.length === 0) return false;
      const head = String(key[0]);
      if (head === "memberships" || head === "platform-admin" || head === "auth") {
        return false;
      }
      if (TENANT_SCOPED_QUERY_PREFIXES.has(head)) {
        return !cleanNext || !key.includes(cleanNext);
      }
      return key.some(
        (part) => typeof part === "string" && UUID_RE.test(part) && part !== cleanNext,
      );
    },
  });
}

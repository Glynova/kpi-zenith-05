import type { UseNavigateResult } from "@tanstack/react-router";

const NAV_HISTORY_STORAGE_KEY = "daraven-nav-history-v1";
const MAX_HISTORY_ENTRIES = 30;
const DEFAULT_BACK_FALLBACK = "/dashboard";

export type NavHistoryEntry = {
  pathname: string;
  href: string;
};

type LocationLike = {
  pathname: string;
  searchStr?: string;
  href?: string;
};

type NavigateFn = (opts: Parameters<UseNavigateResult<string>>[0]) => unknown;

const EXCLUDED_EXACT_PATHS = new Set([
  "/auth",
  "/auth/callback",
  "/auth/staff",
  "/admin/login",
  "/affiliate/login",
  "/affiliate/signup",
  "/check-email",
  "/forgot-password",
  "/reset-password",
  "/signed-out",
]);

const EXCLUDED_PATH_PREFIXES = ["/invite/", "/admin/invite/"];

let memoryEntries: NavHistoryEntry[] | null = null;
let pendingBackPathname: string | null = null;

function getSessionStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function normalizePathname(pathname: string): string {
  const raw = (pathname || "/").trim();
  const pathOnly = raw.split("?")[0]?.split("#")[0] || "/";
  const withLeadingSlash = pathOnly.startsWith("/") ? pathOnly : `/${pathOnly}`;
  if (withLeadingSlash.length > 1 && withLeadingSlash.endsWith("/")) {
    return withLeadingSlash.replace(/\/+$/, "") || "/";
  }
  return withLeadingSlash;
}

function normalizeHref(location: LocationLike, normalizedPath: string): string {
  if (location.href) {
    const trimmed = location.href.trim();
    if (trimmed.startsWith("/")) {
      const hashIdx = trimmed.indexOf("#");
      const withoutHash = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed;
      const qIdx = withoutHash.indexOf("?");
      if (qIdx >= 0) {
        return `${normalizedPath}${withoutHash.slice(qIdx)}`;
      }
      return normalizedPath;
    }
    try {
      const parsed = new URL(trimmed, "http://localhost");
      return `${normalizePathname(parsed.pathname)}${parsed.search}`;
    } catch {
      return normalizedPath;
    }
  }
  const search = location.searchStr ? location.searchStr : "";
  const normalizedSearch = search && !search.startsWith("?") ? `?${search}` : search;
  return `${normalizedPath}${normalizedSearch}`;
}

export function isExcludedFromHistory(pathname: string): boolean {
  const normalized = normalizePathname(pathname);
  if (EXCLUDED_EXACT_PATHS.has(normalized)) return true;
  return EXCLUDED_PATH_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

function isValidEntry(value: unknown): value is NavHistoryEntry {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    typeof (value as NavHistoryEntry).pathname === "string" &&
    typeof (value as NavHistoryEntry).href === "string"
  );
}

function loadEntries(): NavHistoryEntry[] {
  if (memoryEntries !== null) return memoryEntries;
  const storage = getSessionStorage();
  if (!storage) {
    memoryEntries = [];
    return memoryEntries;
  }
  try {
    const raw = storage.getItem(NAV_HISTORY_STORAGE_KEY);
    if (!raw) {
      memoryEntries = [];
      return memoryEntries;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      memoryEntries = [];
      return memoryEntries;
    }
    memoryEntries = parsed
      .filter(isValidEntry)
      .map((entry) => ({
        pathname: normalizePathname(entry.pathname),
        href: entry.href.startsWith("/") ? entry.href : normalizePathname(entry.pathname),
      }))
      .filter((entry) => !isExcludedFromHistory(entry.pathname))
      .slice(-MAX_HISTORY_ENTRIES);
    return memoryEntries;
  } catch {
    memoryEntries = [];
    return memoryEntries;
  }
}

function saveEntries(entries: NavHistoryEntry[]): void {
  const trimmed = entries.slice(-MAX_HISTORY_ENTRIES);
  memoryEntries = trimmed;
  const storage = getSessionStorage();
  if (!storage) return;
  try {
    storage.setItem(NAV_HISTORY_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota or privacy-mode errors; in-memory stack remains valid.
  }
}

export function getNavigationHistory(): NavHistoryEntry[] {
  return [...loadEntries()];
}

export function recordNavigationVisit(location: LocationLike): void {
  const pathname = normalizePathname(location.pathname);
  if (isExcludedFromHistory(pathname)) {
    pendingBackPathname = null;
    return;
  }

  const href = normalizeHref(location, pathname);
  if (pendingBackPathname !== null) {
    const expected = pendingBackPathname;
    pendingBackPathname = null;
    if (pathname === expected) {
      const current = loadEntries();
      if (current.length > 0 && current[current.length - 1].pathname === pathname) {
        const next = [...current];
        next[next.length - 1] = { pathname, href };
        saveEntries(next);
      }
      return;
    }
  }

  const entries = loadEntries();
  if (entries.length > 0 && entries[entries.length - 1].pathname === pathname) {
    if (entries[entries.length - 1].href === href) return;
    const next = [...entries];
    next[next.length - 1] = { pathname, href };
    saveEntries(next);
    return;
  }

  saveEntries([...entries, { pathname, href }]);
}

const BACK_DESTINATION_LABELS: Record<string, string> = {
  "/": "Home",
  "/dashboard": "Home",
  "/cashier-home": "Home",
  "/pos": "Sell",
  "/sales": "Sales",
  "/invoices": "Invoices",
  "/stock": "Stock",
  "/money": "Money",
  "/expenses": "Expenses",
  "/receivables": "Owed to you",
  "/payables": "Bills to pay",
  "/purchase-orders": "Orders",
  "/supplier-returns": "Returns",
  "/people": "People",
  "/customers": "Customers",
  "/suppliers": "Suppliers",
  "/staff": "Staff",
  "/employees": "Staff",
  "/timeclock": "Time clock",
  "/time-clock": "Time clock",
  "/tables": "Tables",
  "/recipes": "Recipes",
  "/reports": "Reports",
  "/tax": "Reports & Tax",
  "/settings": "Settings",
  "/settings/store-tax": "Store & Tax",
  "/billing": "Billing",
  "/more": "More",
  "/admin": "Admin",
  "/affiliate": "Partners",
  "/auth": "Sign in",
  "/forgot-password": "Forgot password",
  "/pricing": "Pricing",
  "/account": "Account",
  "/notifications": "Notifications",
  "/audit-log": "Activity",
  "/register": "Cash register",
  "/online-store": "Online store",
  "/setup": "Setup",
};

export function getBackDestinationLabel(target?: string | null): string | null {
  if (!target) return null;
  const normalized = normalizePathname(target);
  return BACK_DESTINATION_LABELS[normalized] ?? null;
}

export function peekBackTarget(currentPathname: string): string | null {
  const normalizedCurrent = normalizePathname(currentPathname);
  if (isExcludedFromHistory(normalizedCurrent)) {
    return null;
  }

  const entries = loadEntries();
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const candidate = entries[i];
    if (candidate.pathname !== normalizedCurrent && !isExcludedFromHistory(candidate.pathname)) {
      return candidate.href;
    }
  }

  return null;
}

export function consumeBackTarget(currentPathname: string): string | null {
  const normalizedCurrent = normalizePathname(currentPathname);
  if (isExcludedFromHistory(normalizedCurrent)) {
    return null;
  }

  const entries = loadEntries();
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const candidate = entries[i];
    if (candidate.pathname !== normalizedCurrent && !isExcludedFromHistory(candidate.pathname)) {
      const next = entries.slice(0, i + 1);
      saveEntries(next);
      pendingBackPathname = candidate.pathname;
      return candidate.href;
    }
  }

  return null;
}

export function clearNavigationHistory(): void {
  memoryEntries = [];
  pendingBackPathname = null;
  const storage = getSessionStorage();
  if (!storage) return;
  try {
    storage.removeItem(NAV_HISTORY_STORAGE_KEY);
  } catch {
    // Ignore storage removal errors.
  }
}

export function navigateBackOrFallback({
  navigate,
  currentPathname,
  fallbackTo,
}: {
  navigate: NavigateFn;
  currentPathname: string;
  fallbackTo?: string;
}): void {
  const previousHref = consumeBackTarget(currentPathname);
  if (previousHref) {
    navigate({ href: previousHref });
    return;
  }
  const fallback = fallbackTo || DEFAULT_BACK_FALLBACK;
  navigate({ to: fallback as never });
}

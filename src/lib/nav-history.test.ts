import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearNavigationHistory,
  consumeBackTarget,
  getBackDestinationLabel,
  getNavigationHistory,
  isExcludedFromHistory,
  navigateBackOrFallback,
  peekBackTarget,
  recordNavigationVisit,
} from "./nav-history";

function installMockSessionStorage() {
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
  vi.stubGlobal("window", { sessionStorage: mockStorage });
  return mockStorage;
}

describe("nav-history", () => {
  beforeEach(() => {
    installMockSessionStorage();
    clearNavigationHistory();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("unwinds multi-step navigation without ping-pong loops", () => {
    recordNavigationVisit({ pathname: "/stock" });
    recordNavigationVisit({ pathname: "/purchase-orders" });
    recordNavigationVisit({ pathname: "/supplier-returns" });

    // Back from Supplier returns -> Purchase orders
    expect(consumeBackTarget("/supplier-returns")).toBe("/purchase-orders");
    // Router resolves back transition; must not re-push Supplier returns or duplicate PO
    recordNavigationVisit({ pathname: "/purchase-orders" });
    expect(getNavigationHistory()).toEqual([
      { pathname: "/stock", href: "/stock" },
      { pathname: "/purchase-orders", href: "/purchase-orders" },
    ]);

    // Back again -> Stock
    expect(consumeBackTarget("/purchase-orders")).toBe("/stock");
    recordNavigationVisit({ pathname: "/stock" });
    expect(getNavigationHistory()).toEqual([{ pathname: "/stock", href: "/stock" }]);

    // Bottom of stack -> null (caller uses fallback)
    expect(consumeBackTarget("/stock")).toBeNull();
  });

  it("deduplicates consecutive pathnames while preserving the latest query string", () => {
    recordNavigationVisit({ pathname: "/stock", href: "/stock" });
    recordNavigationVisit({ pathname: "/stock", href: "/stock?filter=low" });
    recordNavigationVisit({ pathname: "/purchase-orders", href: "/purchase-orders" });

    expect(getNavigationHistory()).toEqual([
      { pathname: "/stock", href: "/stock?filter=low" },
      { pathname: "/purchase-orders", href: "/purchase-orders" },
    ]);
    expect(consumeBackTarget("/purchase-orders")).toBe("/stock?filter=low");
  });

  it("skips auth, callback, invite, and signed-out routes", () => {
    const excluded = [
      "/auth",
      "/auth/callback",
      "/auth/staff",
      "/admin/login",
      "/admin/invite/abc123",
      "/affiliate/login",
      "/affiliate/signup",
      "/check-email",
      "/forgot-password",
      "/reset-password",
      "/invite/tok_1",
      "/signed-out",
    ];
    for (const path of excluded) {
      expect(isExcludedFromHistory(path)).toBe(true);
    }

    recordNavigationVisit({ pathname: "/dashboard" });
    recordNavigationVisit({ pathname: "/auth" });
    recordNavigationVisit({ pathname: "/auth/callback" });
    recordNavigationVisit({ pathname: "/invite/xyz" });
    recordNavigationVisit({ pathname: "/purchase-orders" });
    recordNavigationVisit({ pathname: "/supplier-returns" });

    expect(consumeBackTarget("/auth")).toBeNull();
    expect(consumeBackTarget("/supplier-returns")).toBe("/purchase-orders");
    expect(consumeBackTarget("/purchase-orders")).toBe("/dashboard");
  });

  it("caps stored entries at 30", () => {
    for (let i = 0; i < 40; i += 1) {
      recordNavigationVisit({ pathname: `/page-${i}` });
    }
    const entries = getNavigationHistory();
    expect(entries).toHaveLength(30);
    expect(entries[0]).toEqual({ pathname: "/page-10", href: "/page-10" });
    expect(entries[29]).toEqual({ pathname: "/page-39", href: "/page-39" });
  });

  it("persists across reloads via sessionStorage and clears on sign-out", async () => {
    const storage = installMockSessionStorage();
    recordNavigationVisit({ pathname: "/purchase-orders" });
    recordNavigationVisit({ pathname: "/supplier-returns" });

    expect(storage.getItem("daraven-nav-history-v1")).toContain("/purchase-orders");

    // Simulate a fresh page load reading from the same sessionStorage
    vi.resetModules();
    const reloaded = await import("./nav-history");
    expect(reloaded.consumeBackTarget("/supplier-returns")).toBe("/purchase-orders");

    reloaded.clearNavigationHistory();
    expect(storage.getItem("daraven-nav-history-v1")).toBeNull();
    expect(reloaded.getNavigationHistory()).toEqual([]);
  });

  it("records a new forward route even if a pending back navigation was interrupted", () => {
    recordNavigationVisit({ pathname: "/stock" });
    recordNavigationVisit({ pathname: "/purchase-orders" });
    recordNavigationVisit({ pathname: "/supplier-returns" });

    expect(consumeBackTarget("/supplier-returns")).toBe("/purchase-orders");
    // User clicked straight to /suppliers before /purchase-orders resolved
    recordNavigationVisit({ pathname: "/suppliers" });
    expect(consumeBackTarget("/suppliers")).toBe("/purchase-orders");
  });

  it("navigates via href for history hits and falls back to explicit destination or /dashboard", () => {
    const navigate = vi.fn();

    // Direct visit with explicit fallback
    recordNavigationVisit({ pathname: "/supplier-returns" });
    navigateBackOrFallback({
      navigate,
      currentPathname: "/supplier-returns",
      fallbackTo: "/suppliers",
    });
    expect(navigate).toHaveBeenLastCalledWith({ to: "/suppliers" });

    // Direct visit without fallback defaults to /dashboard
    navigateBackOrFallback({
      navigate,
      currentPathname: "/supplier-returns",
    });
    expect(navigate).toHaveBeenLastCalledWith({ to: "/dashboard" });

    // With history: returns to last visited page with search params intact
    clearNavigationHistory();
    recordNavigationVisit({ pathname: "/purchase-orders", searchStr: "?filter=received" });
    recordNavigationVisit({ pathname: "/supplier-returns" });
    navigateBackOrFallback({
      navigate,
      currentPathname: "/supplier-returns",
      fallbackTo: "/suppliers",
    });
    expect(navigate).toHaveBeenLastCalledWith({ href: "/purchase-orders?filter=received" });
  });

  it("peeks back target without mutating history and maps human destination labels", () => {
    recordNavigationVisit({ pathname: "/settings", href: "/settings?tab=tax" });
    recordNavigationVisit({ pathname: "/billing" });

    expect(peekBackTarget("/billing")).toBe("/settings?tab=tax");
    expect(getNavigationHistory()).toHaveLength(2);
    expect(getBackDestinationLabel(peekBackTarget("/billing"))).toBe("Settings");
    expect(getBackDestinationLabel("/auth")).toBe("Sign in");
    expect(getBackDestinationLabel("/dashboard")).toBe("Home");
    expect(getBackDestinationLabel("/unknown-custom-page")).toBeNull();
  });
});

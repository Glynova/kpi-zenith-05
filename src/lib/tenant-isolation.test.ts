import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BUSINESS_CHANGED_EVENT,
  BUSINESS_STORAGE_KEY,
  WAREHOUSE_STORAGE_KEY,
  broadcastBusinessSwitch,
  evictTenantCaches,
  recentSearchesStorageKey,
} from "./tenant-isolation";

describe("tenant-isolation", () => {
  const originalWindow = globalThis.window;
  const originalCustomEvent = globalThis.CustomEvent;

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      Object.defineProperty(globalThis, "window", { value: originalWindow, configurable: true });
    }
    if (originalCustomEvent === undefined) {
      delete (globalThis as { CustomEvent?: unknown }).CustomEvent;
    } else {
      Object.defineProperty(globalThis, "CustomEvent", {
        value: originalCustomEvent,
        configurable: true,
      });
    }
  });

  it("scopes recent search storage keys per businessId with a safe fallback", () => {
    expect(recentSearchesStorageKey("11111111-1111-4111-8111-111111111111")).toBe(
      "daraven-recent-searches:11111111-1111-4111-8111-111111111111",
    );
    expect(recentSearchesStorageKey("  biz-abc  ")).toBe("daraven-recent-searches:biz-abc");
    expect(recentSearchesStorageKey(null)).toBe("daraven-recent-searches");
    expect(recentSearchesStorageKey("")).toBe("daraven-recent-searches");
  });

  it("updates active business storage, clears stale warehouse key, and broadcasts switch event", () => {
    const store = new Map<string, string>([
      [BUSINESS_STORAGE_KEY, "11111111-1111-4111-8111-111111111111"],
      [WAREHOUSE_STORAGE_KEY, "wh-old-1"],
    ]);
    const dispatchEvent = vi.fn();

    class MockCustomEvent<T> {
      type: string;
      detail: T;
      constructor(type: string, init?: { detail?: T }) {
        this.type = type;
        this.detail = init?.detail as T;
      }
    }

    Object.defineProperty(globalThis, "CustomEvent", {
      value: MockCustomEvent,
      configurable: true,
    });
    Object.defineProperty(globalThis, "window", {
      value: {
        localStorage: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => {
            store.set(k, v);
          },
          removeItem: (k: string) => {
            store.delete(k);
          },
        },
        dispatchEvent,
      },
      configurable: true,
    });

    const nextId = "22222222-2222-4222-8222-222222222222";
    broadcastBusinessSwitch(nextId);

    expect(store.get(BUSINESS_STORAGE_KEY)).toBe(nextId);
    expect(store.has(WAREHOUSE_STORAGE_KEY)).toBe(false);
    expect(dispatchEvent).toHaveBeenCalledTimes(1);
    const evt = dispatchEvent.mock.calls[0][0] as MockCustomEvent<{ businessId: string }>;
    expect(evt.type).toBe(BUSINESS_CHANGED_EVENT);
    expect(evt.detail).toEqual({ businessId: nextId });
  });

  it("evicts stale tenant queries while preserving memberships, auth, admin, and next business caches", () => {
    const bizA = "11111111-1111-4111-8111-111111111111";
    const bizB = "22222222-2222-4222-8222-222222222222";
    const qc = new QueryClient();

    qc.setQueryData(["memberships", "user-1"], [{ business_id: bizA }, { business_id: bizB }]);
    qc.setQueryData(["platform-admin", "overview"], { shops: 2 });
    qc.setQueryData(["auth", "session"], { userId: "user-1" });
    qc.setQueryData(["shop-workspace", bizA], { items: ["old"] });
    qc.setQueryData(["shop-workspace", bizB], { items: ["new"] });
    qc.setQueryData(["business-settings", bizA], { theme: "a" });
    qc.setQueryData(["products", bizA], [{ id: "p-old" }]);
    qc.setQueryData(["products", bizB], [{ id: "p-new" }]);
    qc.setQueryData(["locations"], [{ id: "loc-unscoped" }]);

    evictTenantCaches(qc, bizB);

    expect(qc.getQueryData(["memberships", "user-1"])).toBeDefined();
    expect(qc.getQueryData(["platform-admin", "overview"])).toBeDefined();
    expect(qc.getQueryData(["auth", "session"])).toBeDefined();
    expect(qc.getQueryData(["shop-workspace", bizA])).toBeUndefined();
    expect(qc.getQueryData(["business-settings", bizA])).toBeUndefined();
    expect(qc.getQueryData(["products", bizA])).toBeUndefined();
    expect(qc.getQueryData(["locations"])).toBeUndefined();
    expect(qc.getQueryData(["shop-workspace", bizB])).toEqual({ items: ["new"] });
    expect(qc.getQueryData(["products", bizB])).toEqual([{ id: "p-new" }]);

    qc.clear();
  });
});

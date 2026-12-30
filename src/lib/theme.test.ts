import { describe, expect, it } from "vitest";

import {
  resolveInitialTheme,
  THEME_DEFAULT_VERSION,
  THEME_DEFAULT_VERSION_KEY,
  THEME_STORAGE_KEY,
} from "@/lib/theme";

function createMemoryStorage(seed: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(seed));
  return {
    getItem(key: string) {
      return store.get(key) ?? null;
    },
  };
}

describe("resolveInitialTheme", () => {
  it("defaults to light mode when storage is absent or empty", () => {
    expect(resolveInitialTheme(null)).toBe("light");
    expect(resolveInitialTheme(createMemoryStorage())).toBe("light");
  });

  it("ignores legacy dark preference without the light-v1 marker so all pages open in light mode", () => {
    const legacyDark = createMemoryStorage({
      [THEME_STORAGE_KEY]: "dark",
    });
    expect(resolveInitialTheme(legacyDark)).toBe("light");

    const oldVersionDark = createMemoryStorage({
      [THEME_STORAGE_KEY]: "dark",
      [THEME_DEFAULT_VERSION_KEY]: "dark-v0",
    });
    expect(resolveInitialTheme(oldVersionDark)).toBe("light");
  });

  it("preserves explicit dark selection after light-v1 default has been initialized", () => {
    const manualDark = createMemoryStorage({
      [THEME_STORAGE_KEY]: "dark",
      [THEME_DEFAULT_VERSION_KEY]: THEME_DEFAULT_VERSION,
    });
    expect(resolveInitialTheme(manualDark)).toBe("dark");

    const manualLight = createMemoryStorage({
      [THEME_STORAGE_KEY]: "light",
      [THEME_DEFAULT_VERSION_KEY]: THEME_DEFAULT_VERSION,
    });
    expect(resolveInitialTheme(manualLight)).toBe("light");
  });
});

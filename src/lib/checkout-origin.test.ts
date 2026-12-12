import { describe, expect, it } from "vitest";

import { getConfiguredAppOrigin } from "./checkout-origin";

describe("getConfiguredAppOrigin", () => {
  it("keeps the configured production or preview origin without its path", () => {
    expect(getConfiguredAppOrigin("https://daraven.com/account/checkout")).toBe(
      "https://daraven.com",
    );
    expect(getConfiguredAppOrigin("https://id-preview--abc.lovable.app/upgrade")).toBe(
      "https://id-preview--abc.lovable.app",
    );
  });

  it("falls back to the trusted production origin for unsafe or missing configuration", () => {
    expect(getConfiguredAppOrigin("http://attacker.example")).toBe("https://daraven.com");
    expect(getConfiguredAppOrigin("javascript:alert(1)")).toBe("https://daraven.com");
    expect(getConfiguredAppOrigin(null)).toBe("https://daraven.com");
  });
});

import { describe, expect, it } from "vitest";

import { getInstallFallbackToastMessage, resolveFallbackInstallOutcome } from "@/lib/pwa";

describe("PWA direct install fallback helpers", () => {
  it("prioritizes the iPhone/Safari tip when running on iOS Safari", () => {
    expect(resolveFallbackInstallOutcome({ isIos: true, isEmbeddedFrame: false })).toBe("ios_tip");
    expect(resolveFallbackInstallOutcome({ isIos: true, isEmbeddedFrame: true })).toBe("ios_tip");
    expect(getInstallFallbackToastMessage("ios_tip")).toMatch(/Safari/i);
    expect(getInstallFallbackToastMessage("ios_tip")).toMatch(/Add to Home Screen/i);
  });

  it("returns the full-tab tip when running inside an embedded iframe", () => {
    expect(resolveFallbackInstallOutcome({ isIos: false, isEmbeddedFrame: true })).toBe(
      "iframe_tip",
    );
    expect(getInstallFallbackToastMessage("iframe_tip")).toMatch(/full browser tab/i);
  });

  it("returns the browser menu tip when native prompt is unavailable on desktop/other browsers", () => {
    expect(resolveFallbackInstallOutcome({ isIos: false, isEmbeddedFrame: false })).toBe(
      "manual_tip",
    );
    expect(getInstallFallbackToastMessage("manual_tip")).toMatch(/browser menu/i);
  });
});

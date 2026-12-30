import { afterEach, describe, expect, it, vi } from "vitest";

const { createSignedUrl } = vi.hoisted(() => ({ createSignedUrl: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { storage: { from: () => ({ createSignedUrl }) } },
}));
import {
  clearImageSrcCache,
  resolveImageSrc,
  SIGNED_URL_REFRESH_INTERVAL_MS,
  SIGNED_URL_TTL_SECONDS,
} from "./storage-images";

afterEach(() => {
  clearImageSrcCache();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("private image link lifetime", () => {
  it("keeps signed image links valid for only 60 seconds", () => {
    expect(SIGNED_URL_TTL_SECONDS).toBe(60);
  });
  it("refreshes a private image before its sixty-second link expires", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-12T00:00:00Z"));
    createSignedUrl
      .mockResolvedValueOnce({ data: { signedUrl: "https://example.com/first" }, error: null })
      .mockResolvedValueOnce({ data: { signedUrl: "https://example.com/second" }, error: null });
    const path = "11111111-1111-1111-1111-111111111111/item.png";
    expect(await resolveImageSrc(path)).toBe("https://example.com/first");
    vi.advanceTimersByTime(SIGNED_URL_REFRESH_INTERVAL_MS);
    expect(await resolveImageSrc(path, true)).toBe("https://example.com/second");
    expect(createSignedUrl).toHaveBeenCalledTimes(2);
  });
});

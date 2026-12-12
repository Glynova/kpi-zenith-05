import { describe, expect, it } from "vitest";

import { SIGNED_URL_TTL_SECONDS } from "./storage-images";

describe("private image link lifetime", () => {
  it("keeps signed image links valid for only 60 seconds", () => {
    expect(SIGNED_URL_TTL_SECONDS).toBe(60);
  });
});
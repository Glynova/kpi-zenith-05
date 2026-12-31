import { afterEach, describe, expect, it } from "vitest";

import {
  assertSupabaseAdminReady,
  clearAdminSupabaseHealthCache,
  inspectAdminSupabaseHealth,
  isSupabaseKeyOrAuthError,
} from "./supabase-recovery.server";

const ENV_KEYS = [
  "SUPABASE_URL",
  "VITE_SUPABASE_URL",
  "SUPABASE_PUBLISHABLE_KEY",
  "VITE_SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
] as const;

const savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};

function snapshotAndClear() {
  for (const key of ENV_KEYS) {
    if (!(key in savedEnv)) {
      savedEnv[key] = process.env[key];
    }
    delete process.env[key];
  }
  clearAdminSupabaseHealthCache();
}

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (key in savedEnv) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
      delete savedEnv[key];
    }
  }
  clearAdminSupabaseHealthCache();
});

describe("admin Supabase diagnostics", () => {
  it("reports missing required server secret names without throwing", async () => {
    snapshotAndClear();
    const diag = await inspectAdminSupabaseHealth({ probe: false });
    expect(diag.configured).toBe(false);
    expect(diag.adminProbeStatus).toBe("unconfigured");
    expect(diag.missingKeys).toEqual([
      "SUPABASE_URL",
      "SUPABASE_PUBLISHABLE_KEY",
      "SUPABASE_SERVICE_ROLE_KEY",
    ]);
    expect(diag.keyKind).toBe("missing");
  });

  it("rejects a publishable key pasted into SUPABASE_SERVICE_ROLE_KEY without leaking it", async () => {
    snapshotAndClear();
    const mistakenKey = "sb_publishable_test_do_not_expose_999";
    process.env.VITE_SUPABASE_URL = "https://pjbnnblwmwnijfhgqyeq.supabase.co";
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_public_123";
    process.env.SUPABASE_SERVICE_ROLE_KEY = mistakenKey;

    const diag = await inspectAdminSupabaseHealth({ probe: false });
    expect(diag.configured).toBe(false);
    expect(diag.keyKind).toBe("publishable_mistake");
    expect(diag.adminProbeStatus).toBe("invalid_key");
    expect(JSON.stringify(diag)).not.toContain(mistakenKey);
    expect(() => assertSupabaseAdminReady()).toThrow(/publishable or anon key/i);
  });

  it("accepts VITE_SUPABASE_URL fallback in assertSupabaseAdminReady and omits secrets", async () => {
    snapshotAndClear();
    const secretVal = "sb_secret_test_do_not_expose_777";
    process.env.VITE_SUPABASE_URL = "https://pjbnnblwmwnijfhgqyeq.supabase.co";
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_public_123";
    process.env.SUPABASE_SERVICE_ROLE_KEY = secretVal;

    expect(() => assertSupabaseAdminReady()).not.toThrow();
    const diag = await inspectAdminSupabaseHealth({ probe: false });
    expect(diag.configured).toBe(true);
    expect(diag.keyKind).toBe("opaque_secret");
    expect(diag.adminProbeStatus).toBe("not_probed");
    expect(JSON.stringify(diag)).not.toContain(secretVal);
  });

  it("classifies auth and API key rejection errors cleanly", () => {
    expect(isSupabaseKeyOrAuthError({ status: 401, message: "Unauthorized" })).toBe(true);
    expect(isSupabaseKeyOrAuthError({ status: 403, message: "Forbidden" })).toBe(true);
    expect(isSupabaseKeyOrAuthError(new Error("Invalid API key"))).toBe(true);
    expect(isSupabaseKeyOrAuthError(new Error("JWT malformed"))).toBe(true);
    expect(isSupabaseKeyOrAuthError(new Error("fetch failed"))).toBe(false);
  });
});

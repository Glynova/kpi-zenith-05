import { describe, expect, it } from "vitest";

import {
  EXPECTED_SUPABASE_PROJECT_ID,
  classifySupabaseServiceRoleKey,
  extractSupabaseProjectId,
  getSupabaseProjectCheck,
  isConfiguredEnvValue,
  readConfiguredEnv,
  readConfiguredSupabaseOrigin,
  readPublicConfig,
  readServerEnv,
} from "./env";

describe("environment configuration helpers", () => {
  it("treats blank values and placeholder sentinels as unconfigured", () => {
    expect(isConfiguredEnvValue(undefined)).toBe(false);
    expect(isConfiguredEnvValue("")).toBe(false);
    expect(isConfiguredEnvValue("   ")).toBe(false);
    expect(isConfiguredEnvValue("https://your-project-id.supabase.co")).toBe(false);
    expect(isConfiguredEnvValue("sb_publishable_placeholder")).toBe(false);
    expect(isConfiguredEnvValue("sk_test_placeholder")).toBe(false);
    expect(isConfiguredEnvValue("changeme")).toBe(false);
    expect(isConfiguredEnvValue("replace_me")).toBe(false);
  });

  it("accepts real values and non-placeholder test fixtures", () => {
    expect(readConfiguredEnv("  https://pjbnnblwmwnijfhgqyeq.supabase.co  ")).toBe(
      "https://pjbnnblwmwnijfhgqyeq.supabase.co",
    );
    expect(readConfiguredEnv("whsk_a")).toBe("whsk_a");
    expect(readConfiguredEnv("sk_test_123")).toBe("sk_test_123");
  });

  it("resolves public configuration values with fallbacks", () => {
    expect(readPublicConfig("placeholder", "Daraven")).toBe("Daraven");
    expect(readPublicConfig("Glynova Website Application Services", "Daraven")).toBe(
      "Glynova Website Application Services",
    );
  });

  it("returns null from readServerEnv when a secret key is left blank", () => {
    const prev = process.env.TEST_EMPTY_SECRET_KEY;
    process.env.TEST_EMPTY_SECRET_KEY = "";
    try {
      expect(readServerEnv("TEST_EMPTY_SECRET_KEY")).toBeNull();
    } finally {
      if (prev === undefined) {
        delete process.env.TEST_EMPTY_SECRET_KEY;
      } else {
        process.env.TEST_EMPTY_SECRET_KEY = prev;
      }
    }
  });

  it("extracts project refs from Supabase URLs and rejects invalid hosts", () => {
    expect(extractSupabaseProjectId("https://pjbnnblwmwnijfhgqyeq.supabase.co/auth/v1")).toBe(
      "pjbnnblwmwnijfhgqyeq",
    );
    expect(extractSupabaseProjectId("https://other-proj.supabase.co")).toBe("other-proj");
    expect(extractSupabaseProjectId("https://example.com")).toBeNull();
    expect(extractSupabaseProjectId("javascript:alert(1)")).toBeNull();
    expect(extractSupabaseProjectId("https://your-project-id.supabase.co")).toBeNull();
  });

  it("reads Supabase origin strictly from env and flags project mismatches", () => {
    expect(readConfiguredSupabaseOrigin({})).toBeNull();

    const missing = getSupabaseProjectCheck({});
    expect(missing.configured).toBe(false);
    expect(missing.origin).toBeNull();
    expect(missing.mismatch).toBe(false);
    expect(missing.matchesExpected).toBe(false);

    const valid = getSupabaseProjectCheck({
      VITE_SUPABASE_URL: `https://${EXPECTED_SUPABASE_PROJECT_ID}.supabase.co/`,
      VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_live_123",
    });
    expect(valid.configured).toBe(true);
    expect(valid.origin).toBe(`https://${EXPECTED_SUPABASE_PROJECT_ID}.supabase.co`);
    expect(valid.projectId).toBe(EXPECTED_SUPABASE_PROJECT_ID);
    expect(valid.matchesExpected).toBe(true);
    expect(valid.mismatch).toBe(false);

    const wrong = getSupabaseProjectCheck({
      VITE_SUPABASE_URL: "https://wrongproject.supabase.co",
      VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_live_123",
    });
    expect(wrong.configured).toBe(true);
    expect(wrong.projectId).toBe("wrongproject");
    expect(wrong.matchesExpected).toBe(false);
    expect(wrong.mismatch).toBe(true);
  });

  it("classifies service role key formats without exposing raw key values", () => {
    const makeJwt = (payload: Record<string, unknown>) => {
      const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString(
        "base64url",
      );
      const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
      return `${header}.${body}.sig`;
    };

    expect(classifySupabaseServiceRoleKey(undefined)).toBe("missing");
    expect(classifySupabaseServiceRoleKey("")).toBe("missing");
    expect(classifySupabaseServiceRoleKey("sb_secret_placeholder")).toBe("missing");
    expect(classifySupabaseServiceRoleKey("sb_secret_test_only_123")).toBe("opaque_secret");
    expect(classifySupabaseServiceRoleKey("sb_publishable_test_only_123")).toBe(
      "publishable_mistake",
    );
    expect(classifySupabaseServiceRoleKey(makeJwt({ role: "service_role" }))).toBe("legacy_jwt");
    expect(classifySupabaseServiceRoleKey(makeJwt({ role: "anon" }))).toBe("publishable_mistake");
    expect(classifySupabaseServiceRoleKey("custom-token-format")).toBe("unknown");
  });
});

import { describe, expect, it } from "vitest";

import { isConfiguredEnvValue, readConfiguredEnv, readPublicConfig, readServerEnv } from "./env";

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
    expect(readConfiguredEnv("  https://ykcbknwsdolavuhrqpik.supabase.co  ")).toBe(
      "https://ykcbknwsdolavuhrqpik.supabase.co",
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
});

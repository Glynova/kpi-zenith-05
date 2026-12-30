import { describe, expect, it } from "vitest";

import {
  parsePayrollEngineMode,
  readServerMaxPayrollEngineMode,
  readTenantPayrollEngineModeFromExtra,
  resolvePayrollEngineMode,
} from "./engine-flag";

describe("payroll engine feature flag & rollback cap", () => {
  it("defaults to LEGACY when tenant flag is missing or invalid", () => {
    expect(resolvePayrollEngineMode({})).toBe("LEGACY");
    expect(resolvePayrollEngineMode({ tenantMode: null })).toBe("LEGACY");
    expect(resolvePayrollEngineMode({ tenantMode: "UNKNOWN" })).toBe("LEGACY");
    expect(readTenantPayrollEngineModeFromExtra(undefined)).toBe("LEGACY");
    expect(readTenantPayrollEngineModeFromExtra({})).toBe("LEGACY");
  });

  it("parses case-insensitive tenant flags from business_settings.extra", () => {
    expect(parsePayrollEngineMode("shadow")).toBe("SHADOW");
    expect(parsePayrollEngineMode("  pack ")).toBe("PACK");
    expect(readTenantPayrollEngineModeFromExtra({ payroll_engine_mode: "SHADOW" })).toBe("SHADOW");
    expect(readTenantPayrollEngineModeFromExtra({ payroll_engine_mode: "PACK" })).toBe("PACK");
  });

  it("caps tenant exposure via server PAYROLL_ENGINE_MAX_MODE for instant rollback", () => {
    expect(resolvePayrollEngineMode({ tenantMode: "PACK", globalMaxMode: "SHADOW" })).toBe(
      "SHADOW",
    );
    expect(resolvePayrollEngineMode({ tenantMode: "PACK", globalMaxMode: "LEGACY" })).toBe(
      "LEGACY",
    );
    expect(resolvePayrollEngineMode({ tenantMode: "SHADOW", globalMaxMode: "LEGACY" })).toBe(
      "LEGACY",
    );
    expect(resolvePayrollEngineMode({ tenantMode: "LEGACY", globalMaxMode: "PACK" })).toBe(
      "LEGACY",
    );
    expect(readServerMaxPayrollEngineMode({ PAYROLL_ENGINE_MAX_MODE: "shadow" })).toBe("SHADOW");
    expect(readServerMaxPayrollEngineMode({})).toBeNull();
  });

  it("reads process.env.PAYROLL_ENGINE_MAX_MODE per request without boot caching", () => {
    const prev = process.env.PAYROLL_ENGINE_MAX_MODE;
    try {
      process.env.PAYROLL_ENGINE_MAX_MODE = "PACK";
      expect(readServerMaxPayrollEngineMode()).toBe("PACK");
      expect(
        resolvePayrollEngineMode({
          tenantMode: "PACK",
          globalMaxMode: readServerMaxPayrollEngineMode(),
        }),
      ).toBe("PACK");

      process.env.PAYROLL_ENGINE_MAX_MODE = "LEGACY";
      expect(readServerMaxPayrollEngineMode()).toBe("LEGACY");
      expect(
        resolvePayrollEngineMode({
          tenantMode: "PACK",
          globalMaxMode: readServerMaxPayrollEngineMode(),
        }),
      ).toBe("LEGACY");

      process.env.PAYROLL_ENGINE_MAX_MODE = "SHADOW";
      expect(readServerMaxPayrollEngineMode()).toBe("SHADOW");
      expect(
        resolvePayrollEngineMode({
          tenantMode: "PACK",
          globalMaxMode: readServerMaxPayrollEngineMode(),
        }),
      ).toBe("SHADOW");

      delete process.env.PAYROLL_ENGINE_MAX_MODE;
      expect(readServerMaxPayrollEngineMode()).toBeNull();
    } finally {
      if (prev === undefined) {
        delete process.env.PAYROLL_ENGINE_MAX_MODE;
      } else {
        process.env.PAYROLL_ENGINE_MAX_MODE = prev;
      }
    }
  });
});

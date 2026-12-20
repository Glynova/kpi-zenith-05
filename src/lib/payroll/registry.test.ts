import { describe, expect, it } from "vitest";

import { PHPack } from "./packs/ph-pack";
import { PackRegistry, resolvePack } from "./registry";
import type { CountryPayrollPack } from "./types";

describe("PackRegistry & resolvePack", () => {
  const registry = new PackRegistry([new PHPack()]);

  it("selects pack by workCountry when provided", () => {
    const res = resolvePack(registry, {
      workCountry: "ph",
      legalEntityCountryCode: "SG",
      taxResidency: "PH",
    });
    expect(res.pack?.countryCode).toBe("PH");
    expect(res.resolvedCountryCode).toBe("PH");
    expect(res.warnings).toEqual([]);
    expect(res.blockedReason).toBeUndefined();
  });

  it("falls back to legalEntityCountryCode with COUNTRY_INFERRED when workCountry is null", () => {
    const res = resolvePack(registry, {
      workCountry: null,
      legalEntityCountryCode: "PH",
    });
    expect(res.pack?.countryCode).toBe("PH");
    expect(res.resolvedCountryCode).toBe("PH");
    expect(res.warnings).toEqual([
      expect.objectContaining({
        code: "COUNTRY_INFERRED",
        details: { inferredCountry: "PH", source: "legal_entity" },
      }),
    ]);
  });

  it("emits CROSS_BORDER warning when workCountry and taxResidency differ", () => {
    const res = resolvePack(registry, {
      workCountry: "PH",
      taxResidency: "SG",
    });
    expect(res.pack?.countryCode).toBe("PH");
    expect(res.warnings).toEqual([
      expect.objectContaining({
        code: "CROSS_BORDER",
        details: { workCountry: "PH", taxResidency: "SG" },
      }),
    ]);
  });

  it("supports optional jurisdictionFor hook per component", () => {
    const customPack: CountryPayrollPack = {
      countryCode: "SG",
      countryName: "Singapore",
      rulesetCode: "SG_CPF",
      currencyCode: "SGD",
      version: "1.0",
      parseRuleset: (d) => d,
      jurisdictionFor: (code) => (code === "TAX" ? "residency" : "work"),
      compute: () => {
        throw new Error("not exercised");
      },
    };
    const r = new PackRegistry([customPack]);
    const resolved = resolvePack(r, { workCountry: "SG", taxResidency: "PH" });
    expect(resolved.pack?.jurisdictionFor?.("CPF_EE")).toBe("work");
    expect(resolved.pack?.jurisdictionFor?.("TAX")).toBe("residency");
    expect(resolved.warnings.some((w) => w.code === "CROSS_BORDER")).toBe(true);
  });

  it("never defaults missing country to PH; returns MISSING_COUNTRY", () => {
    const res = resolvePack(registry, {
      workCountry: null,
      legalEntityCountryCode: null,
      taxResidency: null,
    });
    expect(res.pack).toBeNull();
    expect(res.resolvedCountryCode).toBeNull();
    expect(res.blockedReason).toBe("MISSING_COUNTRY");
  });

  it("returns UNSUPPORTED_COUNTRY_PACK for countries without a registered pack", () => {
    const res = resolvePack(registry, {
      workCountry: "US",
      legalEntityCountryCode: "US",
    });
    expect(res.pack).toBeNull();
    expect(res.resolvedCountryCode).toBe("US");
    expect(res.blockedReason).toBe("UNSUPPORTED_COUNTRY_PACK");
  });
});

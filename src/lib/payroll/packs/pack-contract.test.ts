import { describe, expect, it } from "vitest";

import type { CountryPayrollPack, StatutoryRulesetRecord } from "../types";
import { createGenericPack, GENERIC_RULESET_CODE } from "./generic-pack";
import { PHPack } from "./ph-pack";
import { loadPhSeedRulesetRecord } from "./ph-seed-loader";

interface PackContractCase {
  name: string;
  pack: CountryPayrollPack;
  ruleset: StatutoryRulesetRecord;
  sampleGross: string;
  invalidRulesetData: unknown;
}

const CASES: PackContractCase[] = [
  {
    name: "PHPack",
    pack: new PHPack(),
    ruleset: loadPhSeedRulesetRecord(),
    sampleGross: "25000.00",
    invalidRulesetData: { currency: "PHP", sss: { employeeRate: 99 } },
  },
  {
    name: "GenericPack",
    pack: createGenericPack({ countryCode: "DE", currencyCode: "EUR" }),
    ruleset: {
      id: "contract-generic-1",
      businessId: "biz-contract",
      legalEntityId: "ent-contract",
      countryCode: "DE",
      code: GENERIC_RULESET_CODE,
      version: "2025.1",
      effectiveFrom: "2025-01-01",
      effectiveTo: null,
      status: "active",
      data: {
        schemaVersion: 1,
        currencyCode: "EUR",
        components: [
          {
            code: "INCOME_TAX",
            label: "Income Tax",
            side: "tax",
            basis: "gross",
            method: "percent",
            rate: "0.10",
          },
          {
            code: "PENSION_ER",
            label: "Employer Pension",
            side: "employer_contribution",
            basis: "gross",
            method: "percent",
            rate: "0.05",
          },
        ],
      },
    },
    sampleGross: "3000.00",
    invalidRulesetData: { schemaVersion: 1, currencyCode: "EUR", components: [] },
  },
];

describe.each(CASES)("Shared CountryPayrollPack contract: $name", (tc) => {
  it("exposes valid ISO country, currency, rulesetCode, and version metadata", () => {
    expect(tc.pack.countryCode).toMatch(/^[A-Z]{2}$/);
    expect(tc.pack.currencyCode).toMatch(/^[A-Z]{3}$/);
    expect(tc.pack.rulesetCode.length).toBeGreaterThan(0);
    expect(tc.pack.version.length).toBeGreaterThan(0);
  });

  it("parses valid ruleset payloads and fails loudly on malformed payloads", () => {
    expect(() => tc.pack.parseRuleset(tc.ruleset.data)).not.toThrow();
    expect(() => tc.pack.parseRuleset(tc.invalidRulesetData)).toThrow();
  });

  it("returns zero lines and zero totals in OFF mode", () => {
    const res = tc.pack.compute(
      {
        periodGrossPay: tc.sampleGross,
        periodFactor: 1,
        currencyCode: tc.pack.currencyCode,
        config: { mode: "OFF" },
      },
      tc.ruleset,
    );
    expect(res.mode).toBe("OFF");
    expect(res.lines).toHaveLength(0);
    expect(res.totalEmployeeStatutoryMinor).toBe(0);
    expect(res.totalEmployerStatutoryMinor).toBe(0);
  });

  it("produces deterministic integer minor-unit totals matching summed lines", () => {
    const input = {
      periodGrossPay: tc.sampleGross,
      periodFactor: 1,
      currencyCode: tc.pack.currencyCode,
      config: { mode: "AUTO" as const, taxStatus: "Regular" },
    };
    const r1 = tc.pack.compute(input, tc.ruleset);
    const r2 = tc.pack.compute(input, tc.ruleset);
    expect(r1).toEqual(r2);

    const eeSum = r1.lines
      .filter((l) => l.side === "employee_deduction" || l.side === "tax")
      .reduce((acc, l) => acc + l.amountMinor, 0);
    const erSum = r1.lines
      .filter((l) => l.side === "employer_contribution")
      .reduce((acc, l) => acc + l.amountMinor, 0);

    expect(r1.totalEmployeeStatutoryMinor).toBe(eeSum);
    expect(r1.totalEmployerStatutoryMinor).toBe(erSum);

    for (const line of r1.lines) {
      expect(Number.isSafeInteger(line.amountMinor)).toBe(true);
      expect(line.amountMinor).toBeGreaterThanOrEqual(0);
      expect(line.currencyCode).toBe(r1.currencyCode);
      expect(line.currencyMinorUnit).toBe(r1.currencyMinorUnit);
    }
  });
});

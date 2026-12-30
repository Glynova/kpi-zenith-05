import { describe, expect, it } from "vitest";

import {
  attachWarningsToPrintablePayslipsHtml,
  buildGenericPayslipEmailHtml,
  buildGenericPayslipPlainText,
} from "../email-format";
import { createDefaultPackRegistry } from "../index";
import { computeEmployeePayrollStatutory } from "../orchestrator";
import { resolvePackWithGenericFallback } from "../registry";
import { InMemoryStatutoryRulesetRepository } from "../ruleset-repository";
import type { StatutoryRulesetRecord } from "../types";
import {
  buildPayrollRulesDeepLink,
  resolvePayrollRulesSectionVisibility,
  shouldLinkWarningToPayrollRules,
} from "../ui-helpers";
import { loadPhSeedRulesetRecord } from "./ph-seed-loader";
import {
  createGenericPack,
  evaluateGenericRulesetV1,
  GENERIC_RULES_UNVERIFIED_MESSAGE,
  GENERIC_RULESET_CODE,
  GENERIC_RULESET_MAX_BYTES,
  GENERIC_RULESET_MAX_COMPONENTS,
  parseGenericRulesetV1,
  type GenericRulesetV1,
} from "./generic-pack";

function makeRulesetRecord(
  data: GenericRulesetV1,
  overrides: Partial<StatutoryRulesetRecord> = {},
): StatutoryRulesetRecord {
  return {
    id: "gr-1",
    businessId: "biz-1",
    legalEntityId: "ent-de",
    countryCode: "DE",
    code: GENERIC_RULESET_CODE,
    version: "2025.1",
    effectiveFrom: "2025-01-01",
    effectiveTo: null,
    status: "active",
    data,
    ...overrides,
  };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("GenericRulesetV1 schema validation", () => {
  it("accepts a valid declarative V1 ruleset", () => {
    const parsed = parseGenericRulesetV1({
      schemaVersion: 1,
      currencyCode: "USD",
      components: [
        {
          code: "STATE_TAX",
          label: "State Tax",
          side: "tax",
          basis: "gross",
          method: "percent",
          rate: "0.05",
          applies_if: { min_base: "1000", max_base: "5000", pay_frequency: ["monthly"] },
        },
      ],
    });
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.components[0]?.code).toBe("STATE_TAX");
  });

  it("rejects unknown applies_if keys including employment_type and tax_status", () => {
    expect(() =>
      parseGenericRulesetV1({
        schemaVersion: 1,
        currencyCode: "USD",
        components: [
          {
            code: "EMP_ONLY",
            label: "Employment Only",
            side: "tax",
            basis: "gross",
            method: "flat",
            amount: "10",
            applies_if: { employment_type: "regular" },
          },
        ],
      }),
    ).toThrow();

    expect(() =>
      parseGenericRulesetV1({
        schemaVersion: 1,
        currencyCode: "USD",
        components: [
          {
            code: "STATUS_ONLY",
            label: "Status Only",
            side: "tax",
            basis: "gross",
            method: "flat",
            amount: "10",
            applies_if: { tax_status: "Single" },
          },
        ],
      }),
    ).toThrow();
  });

  it("rejects formula strings, duplicate component codes, overlapping brackets, oversized payloads, and negative/out-of-range rates", () => {
    // Formula string / unknown key
    expect(() =>
      parseGenericRulesetV1({
        schemaVersion: 1,
        currencyCode: "USD",
        components: [
          {
            code: "FORMULA",
            label: "Bad",
            side: "tax",
            basis: "gross",
            method: "flat",
            amount: "10",
            formula: "gross * 0.1",
          },
        ],
      }),
    ).toThrow();

    // Duplicate codes
    expect(() =>
      parseGenericRulesetV1({
        schemaVersion: 1,
        currencyCode: "USD",
        components: [
          { code: "DUP", label: "A", side: "tax", basis: "gross", method: "flat", amount: "10" },
          { code: "DUP", label: "B", side: "tax", basis: "gross", method: "flat", amount: "20" },
        ],
      }),
    ).toThrow(/Duplicate component code/);

    // Non-increasing brackets
    expect(() =>
      parseGenericRulesetV1({
        schemaVersion: 1,
        currencyCode: "USD",
        components: [
          {
            code: "PROG",
            label: "Prog",
            side: "tax",
            basis: "gross",
            method: "progressive_brackets",
            brackets: [
              { upTo: "1000", rate: "0.1" },
              { upTo: "1000", rate: "0.2" },
            ],
          },
        ],
      }),
    ).toThrow(/strictly increasing/);

    // Non-final open bracket
    expect(() =>
      parseGenericRulesetV1({
        schemaVersion: 1,
        currencyCode: "USD",
        components: [
          {
            code: "PROG2",
            label: "Prog2",
            side: "tax",
            basis: "gross",
            method: "progressive_brackets",
            brackets: [
              { upTo: null, rate: "0.1" },
              { upTo: "2000", rate: "0.2" },
            ],
          },
        ],
      }),
    ).toThrow(/final bracket/);

    // Rate > 1 or negative
    expect(() =>
      parseGenericRulesetV1({
        schemaVersion: 1,
        currencyCode: "USD",
        components: [
          {
            code: "RATE_HI",
            label: "Hi",
            side: "tax",
            basis: "gross",
            method: "percent",
            rate: "1.5",
          },
        ],
      }),
    ).toThrow();
    expect(() =>
      parseGenericRulesetV1({
        schemaVersion: 1,
        currencyCode: "USD",
        components: [
          {
            code: "RATE_NEG",
            label: "Neg",
            side: "tax",
            basis: "gross",
            method: "percent",
            rate: "-0.1",
          },
        ],
      }),
    ).toThrow();

    // Too many components
    expect(() =>
      parseGenericRulesetV1({
        schemaVersion: 1,
        currencyCode: "USD",
        components: Array.from({ length: GENERIC_RULESET_MAX_COMPONENTS + 1 }, (_, i) => ({
          code: `C_${i}`,
          label: `C ${i}`,
          side: "tax",
          basis: "gross",
          method: "flat",
          amount: "1",
        })),
      }),
    ).toThrow();

    // Oversized JSON (> 64 KB)
    expect(() =>
      parseGenericRulesetV1({
        schemaVersion: 1,
        currencyCode: "USD",
        notes: "x".repeat(GENERIC_RULESET_MAX_BYTES),
        components: [
          { code: "BIG", label: "Big", side: "tax", basis: "gross", method: "flat", amount: "1" },
        ],
      }),
    ).toThrow(/65536/);
  });
});

describe("GenericPack 12 hand-computed golden cases (pure BigInt HALF_UP)", () => {
  it("Case 1: Flat earning + flat deduction (USD exponent 2)", () => {
    // Gross 2000.00 + Allowance 150.25 (15025) - Union 25.50 (2550)
    const res = evaluateGenericRulesetV1(
      {
        schemaVersion: 1,
        currencyCode: "USD",
        components: [
          {
            code: "MEAL",
            label: "Meal Allowance",
            side: "earning",
            basis: "gross",
            method: "flat",
            amount: "150.25",
          },
          {
            code: "UNION",
            label: "Union Dues",
            side: "employee_deduction",
            basis: "gross",
            method: "flat",
            amount: "25.50",
          },
        ],
      },
      { periodGrossPay: "2000.00", periodFactor: 1, currencyCode: "USD" },
    );
    expect(res.lines.find((l) => l.componentCode === "MEAL")?.amountMinor).toBe(15025);
    expect(res.totalEmployeeStatutoryMinor).toBe(2550);
    expect(res.totalEmployerStatutoryMinor).toBe(0);
    expect(res.taxableBaseMinor).toBe(212475); // 200000 + 15025 - 2550
  });

  it("Case 2: Percent deduction with exact HALF_UP tie-breaking (35.855 -> 35.86)", () => {
    // 1000.00 * 0.035855 = 35.855 -> decimal HALF_UP = 3586 cents (NOT oracle 3585)
    const res = evaluateGenericRulesetV1(
      {
        schemaVersion: 1,
        currencyCode: "USD",
        components: [
          {
            code: "TIE_TEST",
            label: "Tie Test",
            side: "employee_deduction",
            basis: "gross",
            method: "percent",
            rate: "0.035855",
          },
        ],
      },
      { periodGrossPay: "1000.00", periodFactor: 1, currencyCode: "USD" },
    );
    expect(res.totalEmployeeStatutoryMinor).toBe(3586);
  });

  it("Case 3: Percent deduction with floor clamp", () => {
    // 100.00 * 0.05 = 5.00, floor 10.00 -> 1000 cents
    const res = evaluateGenericRulesetV1(
      {
        schemaVersion: 1,
        currencyCode: "USD",
        components: [
          {
            code: "SOC",
            label: "Social",
            side: "employee_deduction",
            basis: "gross",
            method: "percent",
            rate: "0.05",
            floor: "10.00",
          },
        ],
      },
      { periodGrossPay: "100.00", periodFactor: 1, currencyCode: "USD" },
    );
    expect(res.totalEmployeeStatutoryMinor).toBe(1000);
  });

  it("Case 4: Percent deduction with cap clamp", () => {
    // 10000.00 * 0.05 = 500.00, cap 250.00 -> 25000 cents
    const res = evaluateGenericRulesetV1(
      {
        schemaVersion: 1,
        currencyCode: "USD",
        components: [
          {
            code: "SOC",
            label: "Social",
            side: "employee_deduction",
            basis: "gross",
            method: "percent",
            rate: "0.05",
            cap: "250.00",
          },
        ],
      },
      { periodGrossPay: "10000.00", periodFactor: 1, currencyCode: "USD" },
    );
    expect(res.totalEmployeeStatutoryMinor).toBe(25000);
  });

  it("Case 5: Employer contribution tracked separately from employee deductions", () => {
    // 4000.00 * 0.08 = 320.00 (32000 ER), employee total = 0
    const res = evaluateGenericRulesetV1(
      {
        schemaVersion: 1,
        currencyCode: "USD",
        components: [
          {
            code: "PENSION_ER",
            label: "Pension ER",
            side: "employer_contribution",
            basis: "gross",
            method: "percent",
            rate: "0.08",
          },
        ],
      },
      { periodGrossPay: "4000.00", periodFactor: 1, currencyCode: "USD" },
    );
    expect(res.totalEmployeeStatutoryMinor).toBe(0);
    expect(res.totalEmployerStatutoryMinor).toBe(32000);
  });

  it("Case 6: Taxable basis excludes non-taxable earning and deducts pre-tax deduction", () => {
    // Gross 5000.00 + taxable bonus 200.00 - pre-tax health deduction 300.00 = taxable 4900.00 (490000 minor units)
    // Non-taxable stipend 500.00 (STIPEND_NT) is excluded from taxable income
    // Tax 10% of 4900.00 = 490.00 (49000 minor units)
    // Employee statutory total = PRETAX 300.00 (30000) + ITAX 490.00 (49000) = 790.00 (79000 minor units)
    const res = evaluateGenericRulesetV1(
      {
        schemaVersion: 1,
        currencyCode: "USD",
        components: [
          {
            code: "STIPEND_NT",
            label: "Non-Taxable Stipend",
            side: "earning",
            basis: "gross",
            method: "flat",
            amount: "500",
            isTaxable: false,
          },
          {
            code: "BONUS_TX",
            label: "Taxable Bonus",
            side: "earning",
            basis: "gross",
            method: "flat",
            amount: "200",
            isTaxable: true,
          },
          {
            code: "PRETAX",
            label: "Pre-Tax Health",
            side: "employee_deduction",
            basis: "gross",
            method: "flat",
            amount: "300",
            reducesTaxableBase: true,
          },
          {
            code: "ITAX",
            label: "Income Tax",
            side: "tax",
            basis: "taxable",
            method: "percent",
            rate: "0.10",
          },
        ],
      },
      { periodGrossPay: "5000", periodFactor: 1, currencyCode: "USD" },
    );
    expect(res.taxableBaseMinor).toBe(490000);
    expect(res.lines.find((l) => l.componentCode === "PRETAX")?.amountMinor).toBe(30000); // flat 300.00 pre-tax health deduction (30000 minor units)
    expect(res.lines.find((l) => l.componentCode === "ITAX")?.amountMinor).toBe(49000);
    expect(res.totalEmployeeStatutoryMinor).toBe(79000); // PRETAX (30000) + ITAX (49000)
  });

  it("Case 7: Basic basis uses periodBasicPay when provided", () => {
    // Gross 5000, basic 3000 -> 10% of basic = 300.00 (30000)
    const res = evaluateGenericRulesetV1(
      {
        schemaVersion: 1,
        currencyCode: "USD",
        components: [
          {
            code: "BASE_FEE",
            label: "Base Fee",
            side: "employee_deduction",
            basis: "basic",
            method: "percent",
            rate: "0.10",
          },
        ],
      },
      { periodGrossPay: "5000", periodBasicPay: "3000", periodFactor: 1, currencyCode: "USD" },
    );
    expect(res.totalEmployeeStatutoryMinor).toBe(30000);
  });

  it("Case 8: Progressive marginal brackets across 3 tiers", () => {
    // Brackets: (0,1000] @ 0%, (1000,3000] @ 10%, (3000,inf) @ 20%
    // At 4500: 0 + 2000*0.10 + 1500*0.20 = 200 + 300 = 500.00 (50000)
    const res = evaluateGenericRulesetV1(
      {
        schemaVersion: 1,
        currencyCode: "USD",
        components: [
          {
            code: "PROG_TAX",
            label: "Progressive Tax",
            side: "tax",
            basis: "gross",
            method: "progressive_brackets",
            brackets: [
              { upTo: "1000", rate: "0" },
              { upTo: "3000", rate: "0.10" },
              { upTo: null, rate: "0.20" },
            ],
          },
        ],
      },
      { periodGrossPay: "4500", periodFactor: 1, currencyCode: "USD" },
    );
    expect(res.totalEmployeeStatutoryMinor).toBe(50000);
  });

  it("Case 9: JPY zero-decimal currency rounding HALF_UP (1005 * 0.05 = 50.25 -> 50; 1010 * 0.05 = 50.5 -> 51)", () => {
    const data: GenericRulesetV1 = {
      schemaVersion: 1,
      currencyCode: "JPY",
      components: [
        {
          code: "JP_FEE",
          label: "JP Fee",
          side: "tax",
          basis: "gross",
          method: "percent",
          rate: "0.05",
        },
      ],
    };
    const r1 = evaluateGenericRulesetV1(data, {
      periodGrossPay: "1005",
      periodFactor: 1,
      currencyCode: "JPY",
    });
    expect(r1.currencyMinorUnit).toBe(0);
    expect(r1.totalEmployeeStatutoryMinor).toBe(50);

    const r2 = evaluateGenericRulesetV1(data, {
      periodGrossPay: "1010",
      periodFactor: 1,
      currencyCode: "JPY",
    });
    expect(r2.totalEmployeeStatutoryMinor).toBe(51);
  });

  it("Case 10: KWD three-decimal currency rounding HALF_UP (100.005 * 0.10 = 10.0005 -> 10.001 = 10001 fils)", () => {
    const res = evaluateGenericRulesetV1(
      {
        schemaVersion: 1,
        currencyCode: "KWD",
        components: [
          {
            code: "KW_FEE",
            label: "KW Fee",
            side: "tax",
            basis: "gross",
            method: "percent",
            rate: "0.10",
          },
        ],
      },
      { periodGrossPay: "100.005", periodFactor: 1, currencyCode: "KWD" },
    );
    expect(res.currencyMinorUnit).toBe(3);
    expect(res.totalEmployeeStatutoryMinor).toBe(10001);
  });

  it("Case 11: applies_if inclusive min_base/max_base and pay_frequency matching", () => {
    const data: GenericRulesetV1 = {
      schemaVersion: 1,
      currencyCode: "USD",
      components: [
        {
          code: "BAND_FEE",
          label: "Band Fee",
          side: "employee_deduction",
          basis: "gross",
          method: "flat",
          amount: "25",
          applies_if: {
            min_base: "1000",
            max_base: "2000",
            pay_frequency: ["monthly", "semi_monthly"],
          },
        },
      ],
    };
    // Exact min inclusive -> applies
    expect(
      evaluateGenericRulesetV1(data, {
        periodGrossPay: "1000",
        payFrequency: "monthly",
        periodFactor: 1,
      }).lines,
    ).toHaveLength(1);
    // Exact max inclusive -> applies
    expect(
      evaluateGenericRulesetV1(data, {
        periodGrossPay: "2000",
        payFrequency: "semi_monthly",
        periodFactor: 1,
      }).lines,
    ).toHaveLength(1);
    // Below min -> skipped (no line)
    expect(
      evaluateGenericRulesetV1(data, {
        periodGrossPay: "999.99",
        payFrequency: "monthly",
        periodFactor: 1,
      }).lines,
    ).toHaveLength(0);
    // Above max -> skipped
    expect(
      evaluateGenericRulesetV1(data, {
        periodGrossPay: "2000.01",
        payFrequency: "monthly",
        periodFactor: 1,
      }).lines,
    ).toHaveLength(0);
    // Non-matching frequency -> skipped
    expect(
      evaluateGenericRulesetV1(data, {
        periodGrossPay: "1500",
        payFrequency: "weekly",
        periodFactor: 1,
      }).lines,
    ).toHaveLength(0);
  });

  it("Case 12: Post-tax deduction does not reduce taxable base", () => {
    // Gross 1000, post-tax ded 200 -> taxable remains 1000 -> tax 10% = 100 (10000)
    const res = evaluateGenericRulesetV1(
      {
        schemaVersion: 1,
        currencyCode: "USD",
        components: [
          {
            code: "POST_DED",
            label: "Post-tax",
            side: "employee_deduction",
            basis: "gross",
            method: "flat",
            amount: "200",
            reducesTaxableBase: false,
          },
          {
            code: "TAX",
            label: "Tax",
            side: "tax",
            basis: "taxable",
            method: "percent",
            rate: "0.10",
          },
        ],
      },
      { periodGrossPay: "1000", periodFactor: 1, currencyCode: "USD" },
    );
    expect(res.taxableBaseMinor).toBe(100000);
    expect(res.lines.find((l) => l.componentCode === "TAX")?.amountMinor).toBe(10000);
    expect(res.totalEmployeeStatutoryMinor).toBe(30000);
  });
});

describe("GenericPack property tests (500 deterministic seeded cases)", () => {
  it("produces non-negative integer minor units, respects floor/cap, and is monotonic in gross", () => {
    const rand = mulberry32(202612205);
    const data: GenericRulesetV1 = {
      schemaVersion: 1,
      currencyCode: "EUR",
      components: [
        {
          code: "SOC_EE",
          label: "Social Security",
          side: "employee_deduction",
          basis: "gross",
          method: "percent",
          rate: "0.095",
          floor: "10.00",
          cap: "450.00",
        },
        {
          code: "PROG_TAX",
          label: "Income Tax",
          side: "tax",
          basis: "taxable",
          method: "progressive_brackets",
          brackets: [
            { upTo: "1200", rate: "0" },
            { upTo: "3500", rate: "0.14" },
            { upTo: null, rate: "0.28" },
          ],
        },
        {
          code: "ER_CONTRIB",
          label: "Employer Match",
          side: "employer_contribution",
          basis: "gross",
          method: "percent",
          rate: "0.075",
        },
      ],
    };

    const pack = createGenericPack({ countryCode: "DE", currencyCode: "EUR" });
    const ruleset = makeRulesetRecord(data);

    let prevGross = 0;
    let prevTotalEe = -1;
    const samples: number[] = [];
    for (let i = 0; i < 500; i++) {
      samples.push(Math.round(rand() * 12000 * 100) / 100);
    }
    samples.sort((a, b) => a - b);

    for (const gross of samples) {
      const res = pack.compute({ periodGrossPay: gross.toFixed(2), periodFactor: 1 }, ruleset);
      expect(Number.isSafeInteger(res.totalEmployeeStatutoryMinor)).toBe(true);
      expect(Number.isSafeInteger(res.totalEmployerStatutoryMinor)).toBe(true);
      expect(res.totalEmployeeStatutoryMinor).toBeGreaterThanOrEqual(0);
      expect(res.totalEmployerStatutoryMinor).toBeGreaterThanOrEqual(0);

      const soc = res.lines.find((l) => l.componentCode === "SOC_EE")!.amountMinor;
      expect(soc).toBeGreaterThanOrEqual(1000);
      expect(soc).toBeLessThanOrEqual(45000);

      if (gross >= prevGross) {
        expect(res.totalEmployeeStatutoryMinor).toBeGreaterThanOrEqual(prevTotalEe);
      }
      prevGross = gross;
      prevTotalEe = res.totalEmployeeStatutoryMinor;
    }
  });
});

describe("Precedence, orchestrator fallback, kill-switch & warnings propagation", () => {
  const genericData: GenericRulesetV1 = {
    schemaVersion: 1,
    currencyCode: "EUR",
    components: [
      {
        code: "DE_TAX",
        label: "Custom Tax",
        side: "tax",
        basis: "gross",
        method: "percent",
        rate: "0.10",
      },
    ],
  };

  it("never selects GenericPack for PH even when an active GENERIC row exists for PH", async () => {
    const registry = createDefaultPackRegistry();
    const repo = new InMemoryStatutoryRulesetRepository([
      loadPhSeedRulesetRecord(),
      makeRulesetRecord(genericData, {
        id: "generic-ph-attempt",
        countryCode: "PH",
        code: GENERIC_RULESET_CODE,
        status: "active",
      }),
    ]);

    const resolved = await resolvePackWithGenericFallback({
      registry,
      rulesetRepository: repo,
      context: { workCountry: "PH", legalEntityCountryCode: "PH" },
      periodEnd: "2026-06-15",
      businessId: "biz-1",
      legalEntityId: "ent-ph",
    });
    expect(resolved.pack?.rulesetCode).toBe("PH_STATUTORY");
    expect(resolved.genericRuleset).toBeUndefined();
  });

  it("runs GenericPack in PACK mode for unsupported countries, ignores drafts, and respects global kill-switch", async () => {
    const registry = createDefaultPackRegistry();
    const repo = new InMemoryStatutoryRulesetRepository([
      makeRulesetRecord(genericData, {
        id: "de-draft",
        status: "draft",
        effectiveFrom: "2026-01-01",
      }),
      makeRulesetRecord(genericData, {
        id: "de-active",
        status: "active",
        effectiveFrom: "2025-01-01",
      }),
    ]);

    const packRes = await computeEmployeePayrollStatutory({
      registry,
      rulesetRepository: repo,
      request: {
        businessId: "biz-1",
        employeeId: "emp-1",
        legalEntityId: "ent-de",
        legalEntityCountryCode: "DE",
        legalEntityCurrencyCode: "EUR",
        periodEnd: "2026-06-15",
        periodGrossPay: 2000,
        periodFactor: 1,
        config: { mode: "auto" },
        tenantEngineMode: "PACK",
      },
    });
    expect(packRes.blocked).toBe(false);
    expect(packRes.rulesetCode).toBe("GENERIC");
    expect(packRes.rulesetId).toBe("de-active");
    expect(packRes.totalEmployeeStatutoryMinor).toBe(20000);
    expect(packRes.warnings.some((w) => w.code === "GENERIC_RULES_UNVERIFIED")).toBe(true);
    expect(packRes.warnings.find((w) => w.code === "GENERIC_RULES_UNVERIFIED")?.message).toBe(
      GENERIC_RULES_UNVERIFIED_MESSAGE,
    );

    // Draft-only entity remains blocked
    const draftOnlyRepo = new InMemoryStatutoryRulesetRepository([
      makeRulesetRecord(genericData, { id: "de-draft-only", status: "draft" }),
    ]);
    const blockedRes = await computeEmployeePayrollStatutory({
      registry,
      rulesetRepository: draftOnlyRepo,
      request: {
        businessId: "biz-1",
        employeeId: "emp-1",
        legalEntityId: "ent-de",
        legalEntityCountryCode: "DE",
        legalEntityCurrencyCode: "EUR",
        periodEnd: "2026-06-15",
        periodGrossPay: 2000,
        periodFactor: 1,
        config: { mode: "auto" },
        tenantEngineMode: "PACK",
      },
    });
    expect(blockedRes.blocked).toBe(true);
    expect(blockedRes.blockedReason).toBe("UNSUPPORTED_COUNTRY_PACK");

    // Global kill-switch caps PACK -> LEGACY
    const killedRes = await computeEmployeePayrollStatutory({
      registry,
      rulesetRepository: repo,
      request: {
        businessId: "biz-1",
        employeeId: "emp-1",
        legalEntityId: "ent-de",
        legalEntityCountryCode: "DE",
        legalEntityCurrencyCode: "EUR",
        periodEnd: "2026-06-15",
        periodGrossPay: 2000,
        periodFactor: 1,
        config: { mode: "auto" },
        tenantEngineMode: "PACK",
        globalMaxEngineMode: "LEGACY",
      },
    });
    expect(killedRes.effectiveMode).toBe("LEGACY");
    expect(killedRes.servedBy).toBe("LEGACY");
  });

  it("propagates GENERIC_RULES_UNVERIFIED warning to email HTML, plain text, and printable HTML", () => {
    const warnings = [
      { code: "GENERIC_RULES_UNVERIFIED" as const, message: GENERIC_RULES_UNVERIFIED_MESSAGE },
    ];
    const emailPayload = {
      name: "Anna Weber",
      role: "Cashier",
      employeeCode: "E-09",
      taxStatus: "Regular",
      refCode: "PAY-01",
      regularPay: 2000,
      overtimePay: 0,
      overtimeMinutes: 0,
      effectiveBasePay: 2000,
      isBasePayOverridden: false,
      additionAmount: 0,
      allowanceLabel: "Allowance",
      grossEarnings: 2000,
      otherDeductions: 0,
      otherDeductionLabel: "Other",
      totalDeductions: 200,
      netTakeHomePay: 1800,
      lines: [
        {
          componentCode: "DE_TAX",
          label: "Custom Tax",
          side: "tax" as const,
          amountMinor: 20000,
          currencyCode: "EUR",
          currencyMinorUnit: 2,
        },
      ],
      warnings,
    };

    const html = buildGenericPayslipEmailHtml({
      businessName: "Berlin Brew",
      currencyCode: "EUR",
      locale: "en-US",
      startDate: "2026-06-01",
      endDate: "2026-06-30",
      payload: emailPayload,
    });
    const text = buildGenericPayslipPlainText({
      businessName: "Berlin Brew",
      currencyCode: "EUR",
      locale: "en-US",
      startDate: "2026-06-01",
      endDate: "2026-06-30",
      payload: emailPayload,
    });
    const printable = attachWarningsToPrintablePayslipsHtml(
      '<section class="slip"><header class="slip-head"><h1>Berlin Brew</h1></header></section>',
      [warnings],
    );

    expect(html).toContain("GENERIC_RULES_UNVERIFIED");
    expect(html).toContain(GENERIC_RULES_UNVERIFIED_MESSAGE);
    expect(text).toContain("GENERIC_RULES_UNVERIFIED");
    expect(printable).toContain("GENERIC_RULES_UNVERIFIED");
    expect(printable).toContain(GENERIC_RULES_UNVERIFIED_MESSAGE);
  });

  it("checks UI visibility gating, warning links, and deep-link URLs via pure helpers", () => {
    expect(buildPayrollRulesDeepLink("ent-123")).toBe(
      "/settings?tab=entities&entity=ent-123#payroll-rules",
    );
    expect(buildPayrollRulesDeepLink()).toBe("/settings?tab=entities#payroll-rules");
    expect(shouldLinkWarningToPayrollRules("GENERIC_RULES_UNVERIFIED")).toBe(true);
    expect(shouldLinkWarningToPayrollRules("MISSING_RULESET")).toBe(true);
    expect(shouldLinkWarningToPayrollRules("UNSUPPORTED_COUNTRY_PACK")).toBe(true);
    expect(shouldLinkWarningToPayrollRules("COUNTRY_INFERRED")).toBe(false);

    expect(
      resolvePayrollRulesSectionVisibility({
        countryCode: null,
        hasRealPack: false,
        role: "owner",
      }),
    ).toBe("unconfirmed");
    expect(
      resolvePayrollRulesSectionVisibility({ countryCode: "PH", hasRealPack: true, role: "owner" }),
    ).toBe("built_in_pack");
    expect(
      resolvePayrollRulesSectionVisibility({
        countryCode: "DE",
        hasRealPack: false,
        role: "owner",
      }),
    ).toBe("admin_builder");
    expect(
      resolvePayrollRulesSectionVisibility({
        countryCode: "DE",
        hasRealPack: false,
        role: "admin",
      }),
    ).toBe("admin_builder");
    expect(
      resolvePayrollRulesSectionVisibility({
        countryCode: "DE",
        hasRealPack: false,
        role: "accountant",
      }),
    ).toBe("read_only_summary");
    expect(
      resolvePayrollRulesSectionVisibility({ countryCode: "DE", hasRealPack: false, role: "hr" }),
    ).toBe("read_only_summary");
  });
});

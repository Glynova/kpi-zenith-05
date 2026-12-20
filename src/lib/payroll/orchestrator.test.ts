import { describe, expect, it } from "vitest";

import { computePhStatutoryDeductions } from "@/lib/payroll-statutory";

import {
  aggregateRunWarnings,
  buildShadowMismatchReport,
  computeEmployeePayrollStatutory,
  DEFAULT_SHADOW_TIMEOUT_THRESHOLD_PCT,
  LEGACY_STAFF_CONFIG_SOURCE,
  type ShadowEvaluationEvent,
  type ShadowMismatchEntry,
} from "./orchestrator";
import { PHPack } from "./packs/ph-pack";
import { loadPhSeedRulesetRecord } from "./packs/ph-seed-loader";
import { PackRegistry } from "./registry";
import { InMemoryStatutoryRulesetRepository } from "./ruleset-repository";
import type { CountryPayrollPack, StatutoryRulesetRecord } from "./types";

const SEED_RULESET = loadPhSeedRulesetRecord();

function makeRegistry(extraPacks: CountryPayrollPack[] = []): PackRegistry {
  return new PackRegistry([new PHPack(), ...extraPacks]);
}

function makeRepo(records: StatutoryRulesetRecord[] = [SEED_RULESET]) {
  return new InMemoryStatutoryRulesetRepository(records);
}

describe("Phase 3 payroll orchestrator: shadow mode, cutover, legacy-compat & warnings", () => {
  it("SHADOW mode computes both legacy and pack, serves legacy, and logs 0 diffs on matching PHPack", async () => {
    const logged: ShadowMismatchEntry[] = [];
    const result = await computeEmployeePayrollStatutory({
      request: {
        businessId: "biz-1",
        employeeId: "emp-1",
        periodEnd: "2026-06-15",
        periodGrossPay: 17000,
        periodFactor: 0.5,
        config: { mode: "auto", taxStatus: "Regular" },
        legalEntityCountryCode: "PH",
        legalEntityCurrencyCode: "PHP",
        tenantEngineMode: "SHADOW",
      },
      registry: makeRegistry(),
      rulesetRepository: makeRepo(),
      shadowLogger: { logMismatch: (entry) => logged.push(entry) },
    });

    const oracle = computePhStatutoryDeductions({
      periodGrossPay: 17000,
      periodFactor: 0.5,
      config: { mode: "auto", taxStatus: "Regular" },
    });

    expect(result.effectiveMode).toBe("SHADOW");
    expect(result.servedBy).toBe("LEGACY");
    expect(result.blocked).toBe(false);
    expect(result.statutory).toEqual(oracle);
    expect(result.shadowMismatches).toEqual([]);
    expect(logged).toEqual([]);
    expect(result.warnings.some((w) => w.code === "COUNTRY_INFERRED")).toBe(true);
  });

  it("SHADOW mode serves LEGACY even when pack diverges and logs PII-free mismatch details", async () => {
    const faultyPack: CountryPayrollPack = {
      countryCode: "PH",
      countryName: "Philippines (Faulty Test Pack)",
      rulesetCode: "PH_STATUTORY",
      currencyCode: "PHP",
      version: "test.faulty",
      parseRuleset: (d) => d,
      compute: (_input, ruleset) => ({
        countryCode: "PH",
        rulesetId: ruleset.id,
        rulesetCode: ruleset.code,
        rulesetVersion: ruleset.version,
        currencyCode: "PHP",
        currencyMinorUnit: 2,
        mode: "AUTO",
        taxStatus: "Regular",
        lines: [
          {
            componentCode: "SSS_EE",
            label: "SSS",
            side: "employee_deduction",
            amountMinor: 99999,
            currencyCode: "PHP",
            currencyMinorUnit: 2,
            isManualOverride: false,
            jurisdiction: "work",
          },
        ],
        totalEmployeeStatutoryMinor: 99999,
        totalEmployerStatutoryMinor: 0,
        activeTags: ["SSS"],
        warnings: [],
      }),
    };

    const logged: ShadowMismatchEntry[] = [];
    const result = await computeEmployeePayrollStatutory({
      request: {
        businessId: "biz-1",
        employeeId: "emp-42",
        periodEnd: "2026-06-15",
        periodGrossPay: 17000,
        periodFactor: 0.5,
        config: { mode: "auto", taxStatus: "Regular" },
        workCountry: "PH",
        tenantEngineMode: "SHADOW",
      },
      registry: new PackRegistry([faultyPack]),
      rulesetRepository: makeRepo(),
      shadowLogger: { logMismatch: (entry) => logged.push(entry) },
    });

    const oracle = computePhStatutoryDeductions({
      periodGrossPay: 17000,
      periodFactor: 0.5,
      config: { mode: "auto", taxStatus: "Regular" },
    });

    expect(result.servedBy).toBe("LEGACY");
    expect(result.statutory).toEqual(oracle);
    expect(logged.some((m) => m.field === "SSS_EE" && m.packMinor === 99999)).toBe(true);
    // Ensure no PII fields exist in logged entries.
    for (const entry of logged) {
      expect(Object.keys(entry)).not.toContain("email");
      expect(Object.keys(entry)).not.toContain("name");
    }
  });

  it("supports per-tenant cutover and instant rollback via flag/global cap", async () => {
    const repo = makeRepo();
    const registry = makeRegistry();

    const tenantAPack = await computeEmployeePayrollStatutory({
      request: {
        businessId: "biz-a",
        employeeId: "emp-1",
        periodEnd: "2026-06-15",
        periodGrossPay: 16666.5,
        periodFactor: 0.5,
        config: {
          mode: "auto",
          includeSss: false,
          includePhilHealth: false,
          includePagIbig: false,
          includeWithholdingTax: true,
        },
        workCountry: "PH",
        tenantEngineMode: "PACK",
      },
      registry,
      rulesetRepository: repo,
    });

    const tenantBLegacy = await computeEmployeePayrollStatutory({
      request: {
        businessId: "biz-b",
        employeeId: "emp-1",
        periodEnd: "2026-06-15",
        periodGrossPay: 16666.5,
        periodFactor: 0.5,
        config: {
          mode: "auto",
          includeSss: false,
          includePhilHealth: false,
          includePagIbig: false,
          includeWithholdingTax: true,
        },
        workCountry: "PH",
        tenantEngineMode: "LEGACY",
      },
      registry,
      rulesetRepository: repo,
    });

    const tenantARolledBack = await computeEmployeePayrollStatutory({
      request: {
        businessId: "biz-a",
        employeeId: "emp-1",
        periodEnd: "2026-06-15",
        periodGrossPay: 16666.5,
        periodFactor: 0.5,
        config: {
          mode: "auto",
          includeSss: false,
          includePhilHealth: false,
          includePagIbig: false,
          includeWithholdingTax: true,
        },
        workCountry: "PH",
        tenantEngineMode: "PACK",
        globalMaxEngineMode: "LEGACY",
      },
      registry,
      rulesetRepository: repo,
    });

    expect(tenantAPack.servedBy).toBe("PACK");
    expect(tenantAPack.warnings.some((w) => w.code === "KNOWN_QUIRK_APPLIED")).toBe(true);
    expect(tenantAPack.statutory.withholdingTax).toBe(937.4);

    expect(tenantBLegacy.servedBy).toBe("LEGACY");
    expect(tenantARolledBack.servedBy).toBe("LEGACY");
    expect(tenantARolledBack.statutory.withholdingTax).toBe(937.4);
  });

  it("legacy-compat: staff_statutory_configs on unconfirmed country uses PHPack with warning; ends once confirmed", async () => {
    const unconfirmed = await computeEmployeePayrollStatutory({
      request: {
        businessId: "biz-legacy",
        employeeId: "emp-1",
        periodEnd: "2026-06-15",
        periodGrossPay: 17000,
        periodFactor: 0.5,
        config: { mode: "auto", taxStatus: "Regular" },
        legacySource: LEGACY_STAFF_CONFIG_SOURCE,
        workCountry: null,
        legalEntityCountryCode: null,
        tenantEngineMode: "PACK",
      },
      registry: makeRegistry(),
      rulesetRepository: makeRepo(),
    });

    expect(unconfirmed.blocked).toBe(false);
    expect(unconfirmed.countryCode).toBe("PH");
    expect(unconfirmed.warnings.some((w) => w.code === "LEGACY_COUNTRY_UNCONFIRMED")).toBe(true);
    expect(
      unconfirmed.warnings.some((w) => w.message.includes("payroll country unconfirmed")),
    ).toBe(true);

    const confirmed = await computeEmployeePayrollStatutory({
      request: {
        businessId: "biz-legacy",
        employeeId: "emp-1",
        periodEnd: "2026-06-15",
        periodGrossPay: 17000,
        periodFactor: 0.5,
        config: { mode: "auto", taxStatus: "Regular" },
        legacySource: LEGACY_STAFF_CONFIG_SOURCE,
        workCountry: "PH",
        legalEntityCountryCode: "PH",
        tenantEngineMode: "PACK",
      },
      registry: makeRegistry(),
      rulesetRepository: makeRepo(),
    });

    expect(confirmed.blocked).toBe(false);
    expect(confirmed.warnings.some((w) => w.code === "LEGACY_COUNTRY_UNCONFIRMED")).toBe(false);
  });

  it("blocks non-legacy missing-country AUTO and unsupported-country AUTO", async () => {
    const missingNewProfile = await computeEmployeePayrollStatutory({
      request: {
        businessId: "biz-new",
        employeeId: "emp-2",
        periodEnd: "2026-06-15",
        periodGrossPay: 17000,
        periodFactor: 0.5,
        config: { mode: "auto", taxStatus: "Regular" },
        legacySource: null,
        workCountry: null,
        legalEntityCountryCode: null,
        tenantEngineMode: "PACK",
      },
      registry: makeRegistry(),
      rulesetRepository: makeRepo(),
    });
    expect(missingNewProfile.blocked).toBe(true);
    expect(missingNewProfile.blockedReason).toBe("MISSING_COUNTRY");

    const unsupportedCountry = await computeEmployeePayrollStatutory({
      request: {
        businessId: "biz-zz",
        employeeId: "emp-3",
        periodEnd: "2026-06-15",
        periodGrossPay: 17000,
        periodFactor: 0.5,
        config: { mode: "auto", taxStatus: "Regular" },
        legacySource: LEGACY_STAFF_CONFIG_SOURCE,
        workCountry: "ZZ",
        legalEntityCountryCode: "ZZ",
        tenantEngineMode: "PACK",
      },
      registry: makeRegistry(),
      rulesetRepository: makeRepo(),
    });
    expect(unsupportedCountry.blocked).toBe(true);
    expect(unsupportedCountry.blockedReason).toBe("UNSUPPORTED_COUNTRY_PACK");
  });

  it("propagates CROSS_BORDER, COUNTRY_INFERRED, LEGACY_COUNTRY_UNCONFIRMED, and KNOWN_QUIRK_APPLIED to run summary", async () => {
    const r1 = await computeEmployeePayrollStatutory({
      request: {
        businessId: "biz-1",
        employeeId: "emp-1",
        periodEnd: "2026-06-15",
        periodGrossPay: 16666.5,
        periodFactor: 0.5,
        config: {
          mode: "auto",
          includeSss: false,
          includePhilHealth: false,
          includePagIbig: false,
          includeWithholdingTax: true,
        },
        workCountry: "PH",
        taxResidency: "SG",
        tenantEngineMode: "PACK",
      },
      registry: makeRegistry(),
      rulesetRepository: makeRepo(),
    });
    const r2 = await computeEmployeePayrollStatutory({
      request: {
        businessId: "biz-1",
        employeeId: "emp-2",
        periodEnd: "2026-06-15",
        periodGrossPay: 17000,
        periodFactor: 0.5,
        config: { mode: "auto" },
        legalEntityCountryCode: "PH",
        tenantEngineMode: "PACK",
      },
      registry: makeRegistry(),
      rulesetRepository: makeRepo(),
    });
    const r3 = await computeEmployeePayrollStatutory({
      request: {
        businessId: "biz-1",
        employeeId: "emp-3",
        periodEnd: "2026-06-15",
        periodGrossPay: 17000,
        periodFactor: 0.5,
        config: { mode: "auto" },
        legacySource: LEGACY_STAFF_CONFIG_SOURCE,
        tenantEngineMode: "PACK",
      },
      registry: makeRegistry(),
      rulesetRepository: makeRepo(),
    });

    const summary = aggregateRunWarnings([r1, r2, r3]);
    const codes = new Set(summary.map((w) => w.code));
    expect(codes.has("CROSS_BORDER")).toBe(true);
    expect(codes.has("KNOWN_QUIRK_APPLIED")).toBe(true);
    expect(codes.has("COUNTRY_INFERRED")).toBe(true);
    expect(codes.has("LEGACY_COUNTRY_UNCONFIRMED")).toBe(true);
  });

  it("SHADOW safety: sync throw, rejected ruleset lookup, throwing logger, and timeout cannot alter legacy output", async () => {
    const oracle = computePhStatutoryDeductions({
      periodGrossPay: 17000,
      periodFactor: 0.5,
      config: { mode: "auto", taxStatus: "Regular" },
    });

    const baseRequest = {
      businessId: "biz-shadow",
      employeeId: "emp-safe",
      periodEnd: "2026-06-15",
      periodGrossPay: 17000,
      periodFactor: 0.5,
      config: { mode: "auto" as const, taxStatus: "Regular" },
      workCountry: "PH",
      tenantEngineMode: "SHADOW" as const,
    };

    // 1. Sync throw inside pack.compute
    const throwingPack: CountryPayrollPack = {
      countryCode: "PH",
      countryName: "Philippines",
      rulesetCode: "PH_STATUTORY",
      currencyCode: "PHP",
      version: "throw",
      parseRuleset: (d) => d,
      compute: () => {
        throw new Error("boom in pack.compute");
      },
    };
    const loggedOnThrow: ShadowMismatchEntry[] = [];
    const syncThrowResult = await computeEmployeePayrollStatutory({
      request: baseRequest,
      registry: new PackRegistry([throwingPack]),
      rulesetRepository: makeRepo(),
      shadowLogger: { logMismatch: (e) => loggedOnThrow.push(e) },
    });
    expect(syncThrowResult.servedBy).toBe("LEGACY");
    expect(syncThrowResult.statutory).toEqual(oracle);
    expect(loggedOnThrow.some((e) => e.field === "SHADOW_ERROR")).toBe(true);

    // 2. Rejected promise from rulesetRepository.resolveRuleset
    const rejectingRepo = {
      resolveRuleset: async () => {
        throw new Error("network down");
      },
    };
    const loggedOnReject: ShadowMismatchEntry[] = [];
    const rejectResult = await computeEmployeePayrollStatutory({
      request: baseRequest,
      registry: makeRegistry(),
      rulesetRepository: rejectingRepo,
      shadowLogger: { logMismatch: (e) => loggedOnReject.push(e) },
    });
    expect(rejectResult.servedBy).toBe("LEGACY");
    expect(rejectResult.statutory).toEqual(oracle);
    expect(loggedOnReject.some((e) => e.field === "SHADOW_ERROR")).toBe(true);

    // 3. Throwing shadowLogger
    const loggerThrowResult = await computeEmployeePayrollStatutory({
      request: baseRequest,
      registry: new PackRegistry([throwingPack]),
      rulesetRepository: makeRepo(),
      shadowLogger: {
        logMismatch: () => {
          throw new Error("logger exploded");
        },
      },
    });
    expect(loggerThrowResult.servedBy).toBe("LEGACY");
    expect(loggerThrowResult.statutory).toEqual(oracle);

    // 4. Slow / hanging ruleset lookup hits shadowTimeoutMs without blocking legacy result
    const hangingRepo = {
      resolveRuleset: () =>
        new Promise<never>(() => {
          // Intentionally never resolves
        }),
    };
    const loggedOnTimeout: ShadowMismatchEntry[] = [];
    const started = Date.now();
    const timeoutResult = await computeEmployeePayrollStatutory({
      request: baseRequest,
      registry: makeRegistry(),
      rulesetRepository: hangingRepo,
      shadowLogger: { logMismatch: (e) => loggedOnTimeout.push(e) },
      shadowTimeoutMs: 25,
    });
    const elapsedMs = Date.now() - started;
    expect(timeoutResult.servedBy).toBe("LEGACY");
    expect(timeoutResult.statutory).toEqual(oracle);
    expect(loggedOnTimeout.some((e) => e.field === "SHADOW_TIMEOUT")).toBe(true);
    expect(elapsedMs).toBeLessThan(1000);
  });

  it("buildShadowMismatchReport produces PII-free per-tenant summaries with separate timeout/error counters and exit criteria", () => {
    const entries: ShadowMismatchEntry[] = [
      {
        businessId: "biz-b",
        employeeId: "emp-9",
        periodEnd: "2026-06-30",
        rulesetId: "r-1",
        rulesetVersion: "2025.1",
        countryCode: "PH",
        field: "BIR_WHT",
        legacyMinor: 93740,
        packMinor: 93750,
      },
      {
        businessId: "biz-a",
        employeeId: "emp-1",
        periodEnd: "2026-06-15",
        rulesetId: "r-1",
        rulesetVersion: "2025.1",
        countryCode: "PH",
        field: "SSS_EE",
        legacyMinor: 85000,
        packMinor: 85001,
      },
      {
        businessId: "biz-a",
        employeeId: "emp-2",
        periodEnd: "2026-06-30",
        rulesetId: "r-1",
        rulesetVersion: "2025.1",
        countryCode: "PH",
        field: "SSS_EE",
        legacyMinor: 85000,
        packMinor: 84995,
      },
      {
        businessId: "biz-a",
        employeeId: "emp-1",
        periodEnd: "2026-06-30",
        rulesetId: "r-1",
        rulesetVersion: "2025.1",
        countryCode: "PH",
        field: "BIR_WHT",
        legacyMinor: 10000,
        packMinor: 10002,
      },
      {
        businessId: "biz-a",
        employeeId: "emp-3",
        periodEnd: "2026-06-30",
        rulesetId: null,
        rulesetVersion: null,
        countryCode: "PH",
        field: "SHADOW_TIMEOUT",
        legacyMinor: 85000,
        packMinor: 0,
      },
      {
        businessId: "biz-a",
        employeeId: "emp-4",
        periodEnd: "2026-06-30",
        rulesetId: null,
        rulesetVersion: null,
        countryCode: "PH",
        field: "SHADOW_ERROR",
        legacyMinor: 85000,
        packMinor: 0,
      },
    ];

    const report = buildShadowMismatchReport(entries);
    expect(report).toEqual([
      {
        businessId: "biz-a",
        totalMismatches: 3,
        timeoutCount: 1,
        errorCount: 1,
        blockedCount: 0,
        totalEvaluations: 5,
        comparedCount: 0,
        comparedCoveragePct: 0,
        timeoutRatePct: 20,
        timeoutThresholdPct: DEFAULT_SHADOW_TIMEOUT_THRESHOLD_PCT,
        affectedEmployeeCount: 4,
        periodEnds: ["2026-06-15", "2026-06-30"],
        byField: [
          {
            field: "BIR_WHT",
            count: 1,
            minDeltaMinor: 2,
            maxDeltaMinor: 2,
            maxAbsDeltaMinor: 2,
          },
          {
            field: "SSS_EE",
            count: 2,
            minDeltaMinor: -5,
            maxDeltaMinor: 1,
            maxAbsDeltaMinor: 5,
          },
        ],
        meetsExitCriteria: false,
        exitBlockers: [
          "MISSING_EVALUATION_TELEMETRY",
          "UNEXPLAINED_MISMATCHES",
          "SHADOW_ERRORS",
          "TIMEOUT_RATE_EXCEEDED",
        ],
      },
      {
        businessId: "biz-b",
        totalMismatches: 1,
        timeoutCount: 0,
        errorCount: 0,
        blockedCount: 0,
        totalEvaluations: 1,
        comparedCount: 0,
        comparedCoveragePct: 0,
        timeoutRatePct: 0,
        timeoutThresholdPct: DEFAULT_SHADOW_TIMEOUT_THRESHOLD_PCT,
        affectedEmployeeCount: 1,
        periodEnds: ["2026-06-30"],
        byField: [
          {
            field: "BIR_WHT",
            count: 1,
            minDeltaMinor: 10,
            maxDeltaMinor: 10,
            maxAbsDeltaMinor: 10,
          },
        ],
        meetsExitCriteria: false,
        exitBlockers: [
          "MISSING_EVALUATION_TELEMETRY",
          "INSUFFICIENT_PAY_CYCLES",
          "UNEXPLAINED_MISMATCHES",
        ],
      },
    ]);

    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain("emp-1");
    expect(serialized).not.toContain("emp-2");
    expect(serialized).not.toContain("emp-3");
    expect(serialized).not.toContain("emp-4");
    expect(serialized).not.toContain("emp-9");
  });

  it("evaluates SHADOW -> PACK exit rule with compared coverage, zero errors, and timeout threshold", async () => {
    const evals: ShadowEvaluationEvent[] = [];
    const logged: ShadowMismatchEntry[] = [];
    const registry = makeRegistry();
    const repo = makeRepo();

    // Two clean cycles emitted through orchestrator telemetry
    const r1 = await computeEmployeePayrollStatutory({
      request: {
        businessId: "biz-clean",
        employeeId: "emp-1",
        periodEnd: "2026-06-15",
        periodGrossPay: 17000,
        periodFactor: 0.5,
        config: { mode: "auto", taxStatus: "Regular" },
        workCountry: "PH",
        tenantEngineMode: "SHADOW",
      },
      registry,
      rulesetRepository: repo,
      shadowLogger: {
        logMismatch: (entry) => logged.push(entry),
        logEvaluation: (event) => evals.push(event),
      },
    });
    const r2 = await computeEmployeePayrollStatutory({
      request: {
        businessId: "biz-clean",
        employeeId: "emp-1",
        periodEnd: "2026-06-30",
        periodGrossPay: 17000,
        periodFactor: 0.5,
        config: { mode: "auto", taxStatus: "Regular" },
        workCountry: "PH",
        tenantEngineMode: "SHADOW",
      },
      registry,
      rulesetRepository: repo,
      shadowLogger: {
        logMismatch: (entry) => logged.push(entry),
        logEvaluation: (event) => evals.push(event),
      },
    });

    expect(r1.shadowOutcome).toBe("compared_match");
    expect(r2.shadowOutcome).toBe("compared_match");
    expect(logged).toEqual([]);

    const passReport = buildShadowMismatchReport(logged, { evaluations: evals });
    expect(passReport).toHaveLength(1);
    expect(passReport[0]).toMatchObject({
      businessId: "biz-clean",
      totalMismatches: 0,
      timeoutCount: 0,
      errorCount: 0,
      blockedCount: 0,
      totalEvaluations: 2,
      comparedCount: 2,
      comparedCoveragePct: 100,
      timeoutRatePct: 0,
      timeoutThresholdPct: 1,
      periodEnds: ["2026-06-15", "2026-06-30"],
      meetsExitCriteria: true,
      exitBlockers: [],
    });

    // 199 matches + 1 timeout = 200 evals (0.5% timeout rate < 1.0% threshold, 99.5% coverage) -> PASS
    const belowThresholdEvals: ShadowEvaluationEvent[] = [
      ...Array.from({ length: 100 }, (_, i) => ({
        businessId: "biz-tol",
        employeeId: `emp-${i}`,
        periodEnd: "2026-06-15",
        countryCode: "PH",
        rulesetId: "r-1",
        rulesetVersion: "2025.1",
        outcome: "compared_match" as const,
        mismatchCount: 0,
        durationMs: 1,
      })),
      ...Array.from({ length: 99 }, (_, i) => ({
        businessId: "biz-tol",
        employeeId: `emp-${i}`,
        periodEnd: "2026-06-30",
        countryCode: "PH",
        rulesetId: "r-1",
        rulesetVersion: "2025.1",
        outcome: "compared_match" as const,
        mismatchCount: 0,
        durationMs: 1,
      })),
      {
        businessId: "biz-tol",
        employeeId: "emp-timeout",
        periodEnd: "2026-06-30",
        countryCode: "PH",
        rulesetId: null,
        rulesetVersion: null,
        outcome: "timeout",
        mismatchCount: 0,
        durationMs: 251,
      },
    ];
    const [belowReport] = buildShadowMismatchReport(
      [
        {
          businessId: "biz-tol",
          employeeId: "emp-timeout",
          periodEnd: "2026-06-30",
          rulesetId: null,
          rulesetVersion: null,
          countryCode: "PH",
          field: "SHADOW_TIMEOUT",
          legacyMinor: 85000,
          packMinor: 0,
        },
      ],
      { evaluations: belowThresholdEvals },
    );
    expect(belowReport).toMatchObject({
      totalMismatches: 0,
      timeoutCount: 1,
      errorCount: 0,
      totalEvaluations: 200,
      comparedCount: 199,
      comparedCoveragePct: 99.5,
      timeoutRatePct: 0.5,
      meetsExitCriteria: true,
      exitBlockers: [],
    });

    // 99 matches + 1 timeout = 100 evals (1.0% timeout rate, NOT strictly below 1.0%) -> FAIL
    const atThresholdEvals: ShadowEvaluationEvent[] = [
      ...Array.from({ length: 50 }, (_, i) => ({
        businessId: "biz-at",
        employeeId: `emp-${i}`,
        periodEnd: "2026-06-15",
        countryCode: "PH",
        rulesetId: "r-1",
        rulesetVersion: "2025.1",
        outcome: "compared_match" as const,
        mismatchCount: 0,
        durationMs: 1,
      })),
      ...Array.from({ length: 49 }, (_, i) => ({
        businessId: "biz-at",
        employeeId: `emp-${i}`,
        periodEnd: "2026-06-30",
        countryCode: "PH",
        rulesetId: "r-1",
        rulesetVersion: "2025.1",
        outcome: "compared_match" as const,
        mismatchCount: 0,
        durationMs: 1,
      })),
      {
        businessId: "biz-at",
        employeeId: "emp-timeout",
        periodEnd: "2026-06-30",
        countryCode: "PH",
        rulesetId: null,
        rulesetVersion: null,
        outcome: "timeout",
        mismatchCount: 0,
        durationMs: 251,
      },
    ];
    const [atReport] = buildShadowMismatchReport([], { evaluations: atThresholdEvals });
    expect(atReport).toMatchObject({
      timeoutCount: 1,
      totalEvaluations: 100,
      comparedCount: 99,
      comparedCoveragePct: 99,
      timeoutRatePct: 1,
      meetsExitCriteria: false,
      exitBlockers: ["TIMEOUT_RATE_EXCEEDED"],
    });
  });

  it("isolates throwing logEvaluation callback without altering legacy output", async () => {
    const oracle = computePhStatutoryDeductions({
      periodGrossPay: 17000,
      periodFactor: 0.5,
      config: { mode: "auto", taxStatus: "Regular" },
    });

    const result = await computeEmployeePayrollStatutory({
      request: {
        businessId: "biz-eval-throw",
        employeeId: "emp-1",
        periodEnd: "2026-06-15",
        periodGrossPay: 17000,
        periodFactor: 0.5,
        config: { mode: "auto", taxStatus: "Regular" },
        workCountry: "PH",
        tenantEngineMode: "SHADOW",
      },
      registry: makeRegistry(),
      rulesetRepository: makeRepo(),
      shadowLogger: {
        logMismatch: () => {},
        logEvaluation: () => {
          throw new Error("telemetry sink down");
        },
      },
    });

    expect(result.servedBy).toBe("LEGACY");
    expect(result.statutory).toEqual(oracle);
    expect(result.shadowOutcome).toBe("compared_match");
  });
});

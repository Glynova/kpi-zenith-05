import { describe, expect, it } from "vitest";

import { computePhStatutoryDeductions } from "@/lib/payroll-statutory";

import {
  aggregateRunWarnings,
  buildShadowMismatchReport,
  computeEmployeePayrollStatutory,
  DEFAULT_MIN_SHADOW_COMPARED_COVERAGE_PCT,
  DEFAULT_MIN_SHADOW_EVALUATIONS,
  DEFAULT_SHADOW_TIMEOUT_THRESHOLD_PCT,
  LEGACY_STAFF_CONFIG_SOURCE,
  MIN_SHADOW_EVALUATIONS_FLOOR,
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
        noLegacyBaselineCount: 0,
        totalEvaluations: 5,
        evaluationsCounted: 5,
        minEvaluations: DEFAULT_MIN_SHADOW_EVALUATIONS,
        requiredMinEvaluations: DEFAULT_MIN_SHADOW_EVALUATIONS,
        minEvaluationsOverridden: false,
        headcountKnown: false,
        missingHireDateCount: 0,
        legacyOnlyEmployeeCount: 0,
        distinctEmployeesByCycle: [
          {
            cycleKey: "2026-06-15",
            periodStart: null,
            periodEnd: "2026-06-15",
            expectedEmployeeCount: null,
            evaluatedEmployeeCount: 0,
            missingEmployeeCount: null,
          },
          {
            cycleKey: "2026-06-30",
            periodStart: null,
            periodEnd: "2026-06-30",
            expectedEmployeeCount: null,
            evaluatedEmployeeCount: 0,
            missingEmployeeCount: null,
          },
        ],
        comparedCount: 0,
        comparedCoveragePct: 0,
        minComparedCoveragePct: DEFAULT_MIN_SHADOW_COMPARED_COVERAGE_PCT,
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
          "HEADCOUNT_UNKNOWN",
          "INSUFFICIENT_EVALUATIONS",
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
        noLegacyBaselineCount: 0,
        totalEvaluations: 1,
        evaluationsCounted: 1,
        minEvaluations: DEFAULT_MIN_SHADOW_EVALUATIONS,
        requiredMinEvaluations: DEFAULT_MIN_SHADOW_EVALUATIONS,
        minEvaluationsOverridden: false,
        headcountKnown: false,
        missingHireDateCount: 0,
        legacyOnlyEmployeeCount: 0,
        distinctEmployeesByCycle: [
          {
            cycleKey: "2026-06-30",
            periodStart: null,
            periodEnd: "2026-06-30",
            expectedEmployeeCount: null,
            evaluatedEmployeeCount: 0,
            missingEmployeeCount: null,
          },
        ],
        comparedCount: 0,
        comparedCoveragePct: 0,
        minComparedCoveragePct: DEFAULT_MIN_SHADOW_COMPARED_COVERAGE_PCT,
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
          "HEADCOUNT_UNKNOWN",
          "INSUFFICIENT_PAY_CYCLES",
          "INSUFFICIENT_EVALUATIONS",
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

    // Under missing headcount and default minEvaluations (20), both blockers fire
    const [defaultMinReport] = buildShadowMismatchReport(logged, { evaluations: evals });
    expect(defaultMinReport).toMatchObject({
      businessId: "biz-clean",
      totalEvaluations: 2,
      minEvaluations: DEFAULT_MIN_SHADOW_EVALUATIONS,
      headcountKnown: false,
      comparedCount: 2,
      comparedCoveragePct: 100,
      minComparedCoveragePct: DEFAULT_MIN_SHADOW_COMPARED_COVERAGE_PCT,
      meetsExitCriteria: false,
      exitBlockers: ["HEADCOUNT_UNKNOWN", "INSUFFICIENT_EVALUATIONS"],
    });

    const passReport = buildShadowMismatchReport(logged, {
      evaluations: evals,
      activeEmployeeCountByBusiness: { "biz-clean": 1 },
      minEvaluations: 2,
    });
    expect(passReport).toHaveLength(1);
    expect(passReport[0]).toMatchObject({
      businessId: "biz-clean",
      totalMismatches: 0,
      timeoutCount: 0,
      errorCount: 0,
      blockedCount: 0,
      noLegacyBaselineCount: 0,
      totalEvaluations: 2,
      minEvaluations: 2,
      minEvaluationsOverridden: true,
      headcountKnown: true,
      comparedCount: 2,
      comparedCoveragePct: 100,
      minComparedCoveragePct: 95,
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
      {
        evaluations: belowThresholdEvals,
        activeEmployeeCountByBusiness: { "biz-tol": 100 },
      },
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
    const [atReport] = buildShadowMismatchReport([], {
      evaluations: atThresholdEvals,
      activeEmployeeCountByBusiness: { "biz-at": 50 },
    });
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

  it("enforces comparedCoveragePct >= 95% and configurable minEvaluations in exitBlockers", () => {
    const makeMatched = (businessId: string, count: number): ShadowEvaluationEvent[] =>
      Array.from({ length: count }, (_, i) => ({
        businessId,
        employeeId: `emp-${i}`,
        periodEnd: i % 2 === 0 ? "2026-06-15" : "2026-06-30",
        countryCode: "PH",
        rulesetId: "r-1",
        rulesetVersion: "2025.1",
        outcome: "compared_match" as const,
        mismatchCount: 0,
        durationMs: 1,
      }));
    const makeBlocked = (businessId: string, count: number): ShadowEvaluationEvent[] =>
      Array.from({ length: count }, (_, i) => ({
        businessId,
        employeeId: `emp-blk-${i}`,
        periodEnd: i % 2 === 0 ? "2026-06-30" : "2026-06-15",
        countryCode: "PH",
        rulesetId: null,
        rulesetVersion: null,
        outcome: "blocked" as const,
        mismatchCount: 0,
        durationMs: 1,
      }));

    // 19 matched + 1 blocked = 20 evals -> 95.0% coverage (PASS boundary)
    const [exact95] = buildShadowMismatchReport([], {
      evaluations: [...makeMatched("biz-95", 19), ...makeBlocked("biz-95", 1)],
      activeEmployeeCountByBusiness: { "biz-95": 10 },
    });
    expect(exact95).toMatchObject({
      totalEvaluations: 20,
      minEvaluations: 20,
      comparedCount: 19,
      blockedCount: 1,
      comparedCoveragePct: 95,
      minComparedCoveragePct: 95,
      headcountKnown: true,
      meetsExitCriteria: true,
      exitBlockers: [],
    });

    // 18 matched + 2 blocked = 20 evals -> 90.0% coverage (< 95%, FAIL)
    const [lowCov] = buildShadowMismatchReport([], {
      evaluations: [...makeMatched("biz-90", 18), ...makeBlocked("biz-90", 2)],
      activeEmployeeCountByBusiness: { "biz-90": 10 },
    });
    expect(lowCov).toMatchObject({
      totalEvaluations: 20,
      comparedCount: 18,
      blockedCount: 2,
      comparedCoveragePct: 90,
      meetsExitCriteria: false,
      exitBlockers: ["LOW_COMPARED_COVERAGE"],
    });

    // 19 matched = 19 evals (< cap 20, FAIL) even with 100% coverage
    const [belowDefaultMin] = buildShadowMismatchReport([], {
      evaluations: makeMatched("biz-19", 19),
      activeEmployeeCountByBusiness: { "biz-19": 10 },
    });
    expect(belowDefaultMin).toMatchObject({
      totalEvaluations: 19,
      minEvaluations: 20,
      comparedCoveragePct: 100,
      meetsExitCriteria: false,
      exitBlockers: ["INSUFFICIENT_EVALUATIONS", "EMPLOYEE_COVERAGE_INCOMPLETE"],
    });

    // Missing headcount without override -> HEADCOUNT_UNKNOWN + INSUFFICIENT_EVALUATIONS
    const [missingNoOverride] = buildShadowMismatchReport([], {
      evaluations: makeMatched("biz-unk-no", 19),
    });
    expect(missingNoOverride).toMatchObject({
      headcountKnown: false,
      minEvaluationsOverridden: false,
      requiredMinEvaluations: 20,
      meetsExitCriteria: false,
      exitBlockers: ["HEADCOUNT_UNKNOWN", "INSUFFICIENT_EVALUATIONS"],
    });

    // Missing headcount WITH explicit override -> still blocked with HEADCOUNT_UNKNOWN, override flagged
    const [missingWithOverride] = buildShadowMismatchReport([], {
      evaluations: makeMatched("biz-unk-ovr", 10),
      minEvaluations: 10,
    });
    expect(missingWithOverride).toMatchObject({
      headcountKnown: false,
      minEvaluationsOverridden: true,
      requiredMinEvaluations: 10,
      meetsExitCriteria: false,
      exitBlockers: ["HEADCOUNT_UNKNOWN"],
    });

    // Custom minEvaluations and minComparedCoveragePct override threshold cleanly when headcount is known
    const [customPass] = buildShadowMismatchReport([], {
      evaluations: [...makeMatched("biz-custom", 10), ...makeBlocked("biz-custom", 1)],
      activeEmployeeCountByBusiness: { "biz-custom": 5 },
      minEvaluations: 10,
      minComparedCoveragePct: 90,
    });
    expect(customPass).toMatchObject({
      totalEvaluations: 11,
      evaluationsCounted: 11,
      minEvaluations: 10,
      requiredMinEvaluations: 10,
      minEvaluationsOverridden: true,
      headcountKnown: true,
      comparedCoveragePct: 90.91,
      minComparedCoveragePct: 90,
      meetsExitCriteria: true,
      exitBlockers: [],
    });
  });

  it("scales requiredMinEvaluations by headcount with MIN_FLOOR=10, checks per-cycle employee coverage, and omits PII", () => {
    const makeCycle = (
      businessId: string,
      periodEnd: string,
      employeeIds: string[],
    ): ShadowEvaluationEvent[] =>
      employeeIds.map((employeeId) => ({
        businessId,
        employeeId,
        periodEnd,
        countryCode: "PH",
        rulesetId: "r-1",
        rulesetVersion: "2025.1",
        outcome: "compared_match" as const,
        mismatchCount: 0,
        durationMs: 1,
      }));

    // 1. 5 employees x 2 cycles = 10 evaluations -> PASS (requiredMinEvaluations = 10)
    const emp5 = ["emp-secret-1", "emp-secret-2", "emp-secret-3", "emp-secret-4", "emp-secret-5"];
    const [fiveByTwo] = buildShadowMismatchReport([], {
      evaluations: [
        ...makeCycle("biz-5x2", "2026-06-15", emp5),
        ...makeCycle("biz-5x2", "2026-06-30", emp5),
      ],
      activeEmployeeCountByBusiness: { "biz-5x2": 5 },
    });
    expect(fiveByTwo).toMatchObject({
      evaluationsCounted: 10,
      requiredMinEvaluations: MIN_SHADOW_EVALUATIONS_FLOOR,
      minEvaluations: MIN_SHADOW_EVALUATIONS_FLOOR,
      minEvaluationsOverridden: false,
      distinctEmployeesByCycle: [
        { periodEnd: "2026-06-15", evaluatedEmployeeCount: 5, missingEmployeeCount: 0 },
        { periodEnd: "2026-06-30", evaluatedEmployeeCount: 5, missingEmployeeCount: 0 },
      ],
      meetsExitCriteria: true,
      exitBlockers: [],
    });

    // No PII (employee IDs) anywhere in serialized report
    const serialized5x2 = JSON.stringify(fiveByTwo);
    for (const empId of emp5) {
      expect(serialized5x2).not.toContain(empId);
    }

    // 2. 5 employees x 1 cycle = 5 evaluations -> FAIL (pay cycles + evaluations)
    const [fiveByOne] = buildShadowMismatchReport([], {
      evaluations: makeCycle("biz-5x1", "2026-06-15", emp5),
      activeEmployeeCountByBusiness: { "biz-5x1": 5 },
    });
    expect(fiveByOne).toMatchObject({
      evaluationsCounted: 5,
      requiredMinEvaluations: 10,
      minEvaluationsOverridden: false,
      meetsExitCriteria: false,
      exitBlockers: ["INSUFFICIENT_PAY_CYCLES", "INSUFFICIENT_EVALUATIONS"],
    });

    // 3. 1 employee x 2 cycles = 2 evaluations -> FAIL on MIN_FLOOR (10)
    const [oneByTwo] = buildShadowMismatchReport([], {
      evaluations: [
        ...makeCycle("biz-1x2", "2026-06-15", ["emp-solo-pii"]),
        ...makeCycle("biz-1x2", "2026-06-30", ["emp-solo-pii"]),
      ],
      activeEmployeeCountByBusiness: { "biz-1x2": 1 },
    });
    expect(oneByTwo).toMatchObject({
      evaluationsCounted: 2,
      requiredMinEvaluations: MIN_SHADOW_EVALUATIONS_FLOOR,
      minEvaluationsOverridden: false,
      meetsExitCriteria: false,
      exitBlockers: ["INSUFFICIENT_EVALUATIONS"],
    });
    expect(JSON.stringify(oneByTwo)).not.toContain("emp-solo-pii");

    // 4. 50 employees uses cap DEFAULT_MIN_SHADOW_EVALUATIONS (20)
    const emp50 = Array.from({ length: 50 }, (_, i) => `emp-50-${i}`);
    const [fiftyShort] = buildShadowMismatchReport([], {
      evaluations: [
        ...makeCycle("biz-50", "2026-06-15", emp50.slice(0, 10)),
        ...makeCycle("biz-50", "2026-06-30", emp50.slice(0, 9)),
      ],
      activeEmployeeCountByBusiness: { "biz-50": 50 },
    });
    expect(fiftyShort).toMatchObject({
      evaluationsCounted: 19,
      requiredMinEvaluations: DEFAULT_MIN_SHADOW_EVALUATIONS,
      minEvaluationsOverridden: false,
      distinctEmployeesByCycle: [
        { periodEnd: "2026-06-15", evaluatedEmployeeCount: 10, missingEmployeeCount: 40 },
        { periodEnd: "2026-06-30", evaluatedEmployeeCount: 9, missingEmployeeCount: 41 },
      ],
      meetsExitCriteria: false,
      exitBlockers: ["INSUFFICIENT_EVALUATIONS", "EMPLOYEE_COVERAGE_INCOMPLETE"],
    });

    // 5. One employee missing in a cycle triggers EMPLOYEE_COVERAGE_INCOMPLETE (even when count >= 10)
    const [missingOne] = buildShadowMismatchReport([], {
      evaluations: [
        ...makeCycle("biz-miss", "2026-06-15", emp5),
        ...makeCycle("biz-miss", "2026-06-30", emp5.slice(0, 4)),
        // Duplicate evaluation for emp-secret-1 keeps total at 10 while emp-secret-5 is missing
        ...makeCycle("biz-miss", "2026-06-30", ["emp-secret-1"]),
      ],
      activeEmployeeCountByBusiness: { "biz-miss": 5 },
    });
    expect(missingOne).toMatchObject({
      evaluationsCounted: 10,
      requiredMinEvaluations: 10,
      distinctEmployeesByCycle: [
        { periodEnd: "2026-06-15", evaluatedEmployeeCount: 5, missingEmployeeCount: 0 },
        { periodEnd: "2026-06-30", evaluatedEmployeeCount: 4, missingEmployeeCount: 1 },
      ],
      meetsExitCriteria: false,
      exitBlockers: ["EMPLOYEE_COVERAGE_INCOMPLETE"],
    });
    const serializedMiss = JSON.stringify(missingOne);
    for (const empId of emp5) {
      expect(serializedMiss).not.toContain(empId);
    }

    // 6. Explicit minEvaluations overrides threshold only: no HEADCOUNT_UNKNOWN when known, coverage check still runs
    const [explicitOverride] = buildShadowMismatchReport([], {
      evaluations: [
        ...makeCycle("biz-ovr", "2026-06-15", ["emp-ovr-1"]),
        ...makeCycle("biz-ovr", "2026-06-30", ["emp-ovr-1"]),
      ],
      activeEmployeeCountByBusiness: { "biz-ovr": 1 },
      minEvaluations: 2,
    });
    expect(explicitOverride).toMatchObject({
      evaluationsCounted: 2,
      requiredMinEvaluations: 2,
      minEvaluations: 2,
      minEvaluationsOverridden: true,
      headcountKnown: true,
      meetsExitCriteria: true,
      exitBlockers: [],
    });

    const [explicitOverrideMissingEmp] = buildShadowMismatchReport([], {
      evaluations: [
        ...makeCycle("biz-ovr-miss", "2026-06-15", ["emp-ovr-1"]),
        ...makeCycle("biz-ovr-miss", "2026-06-30", ["emp-ovr-1"]),
      ],
      activeEmployeeCountByBusiness: { "biz-ovr-miss": 2 },
      minEvaluations: 2,
    });
    expect(explicitOverrideMissingEmp).toMatchObject({
      evaluationsCounted: 2,
      requiredMinEvaluations: 2,
      minEvaluationsOverridden: true,
      headcountKnown: true,
      meetsExitCriteria: false,
      exitBlockers: ["EMPLOYEE_COVERAGE_INCOMPLETE"],
    });

    // 7. Negative or non-safe-integer activeEmployeeCount throws RangeError
    expect(() =>
      buildShadowMismatchReport([], {
        evaluations: makeCycle("biz-neg", "2026-06-15", ["emp-1"]),
        activeEmployeeCountByBusiness: { "biz-neg": -1 },
      }),
    ).toThrow(RangeError);
    expect(() =>
      buildShadowMismatchReport([], {
        evaluations: makeCycle("biz-frac", "2026-06-15", ["emp-1"]),
        activeEmployeeCountByBusiness: { "biz-frac": 2.5 },
      }),
    ).toThrow(RangeError);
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

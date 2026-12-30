import { describe, expect, it } from "vitest";

import {
  computePhStatutoryDeductionsFrozenOracle,
  type FrozenStatutoryDeductionMode,
} from "@/lib/__oracle__/ph-oracle.frozen";

import { minorToDecimal } from "../money";
import type { StatutoryCalculationResult, StatutoryDeductionMode } from "../types";
import { PHPack } from "./ph-pack";
import { loadPhSeedRulesetRecord } from "./ph-seed-loader";

const RULESET = loadPhSeedRulesetRecord();
const PACK = new PHPack();

export const DIFFERENTIAL_TEST_PRNG_SEED = 20261220;

function lineMinor(res: StatutoryCalculationResult, code: string): number {
  return res.lines.find((l) => l.componentCode === code)?.amountMinor ?? 0;
}

function toOracleMode(mode: StatutoryDeductionMode): FrozenStatutoryDeductionMode {
  if (mode === "AUTO") return "auto";
  if (mode === "MANUAL") return "manual";
  return "off";
}

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function assertMatchesOracle(params: {
  label: string;
  periodGrossPay: number;
  periodFactor: number;
  mode: StatutoryDeductionMode;
  taxStatus: string;
  includeSss: boolean;
  includePhilHealth: boolean;
  includePagIbig: boolean;
  includeWithholdingTax: boolean;
  manualSss: number | null;
  manualPhilHealth: number | null;
  manualPagIbig: number | null;
  manualWithholdingTax: number | null;
}): StatutoryCalculationResult {
  const oracle = computePhStatutoryDeductionsFrozenOracle({
    periodGrossPay: params.periodGrossPay,
    periodFactor: params.periodFactor,
    config: {
      mode: toOracleMode(params.mode),
      taxStatus: params.taxStatus,
      includeSss: params.includeSss,
      includePhilHealth: params.includePhilHealth,
      includePagIbig: params.includePagIbig,
      includeWithholdingTax: params.includeWithholdingTax,
      manualSss: params.manualSss,
      manualPhilHealth: params.manualPhilHealth,
      manualPagIbig: params.manualPagIbig,
      manualWithholdingTax: params.manualWithholdingTax,
    },
  });

  const packRes = PACK.compute(
    {
      periodGrossPay: params.periodGrossPay,
      periodFactor: params.periodFactor,
      currencyCode: "PHP",
      config: {
        mode: params.mode,
        taxStatus: params.taxStatus,
        componentFlags: {
          includeSss: params.includeSss,
          includePhilHealth: params.includePhilHealth,
          includePagIbig: params.includePagIbig,
          includeWithholdingTax: params.includeWithholdingTax,
        },
        manualOverrides: {
          manualSss: params.manualSss,
          manualPhilHealth: params.manualPhilHealth,
          manualPagIbig: params.manualPagIbig,
          manualWithholdingTax: params.manualWithholdingTax,
        },
      },
    },
    RULESET,
  );

  const actual = {
    sssEe: minorToDecimal(lineMinor(packRes, "SSS_EE"), "PHP"),
    sssEr: minorToDecimal(lineMinor(packRes, "SSS_ER"), "PHP"),
    phEe: minorToDecimal(lineMinor(packRes, "PHILHEALTH_EE"), "PHP"),
    phEr: minorToDecimal(lineMinor(packRes, "PHILHEALTH_ER"), "PHP"),
    pagIbigEe: minorToDecimal(lineMinor(packRes, "PAGIBIG_EE"), "PHP"),
    pagIbigEr: minorToDecimal(lineMinor(packRes, "PAGIBIG_ER"), "PHP"),
    tax: minorToDecimal(lineMinor(packRes, "BIR_WHT"), "PHP"),
    totalEe: minorToDecimal(packRes.totalEmployeeStatutoryMinor, "PHP"),
    totalEr: minorToDecimal(packRes.totalEmployerStatutoryMinor, "PHP"),
    tags: packRes.activeTags,
  };

  const expected = {
    sssEe: oracle.sssEmployee,
    sssEr: oracle.sssEmployer,
    phEe: oracle.philHealthEmployee,
    phEr: oracle.philHealthEmployer,
    pagIbigEe: oracle.pagIbigEmployee,
    pagIbigEr: oracle.pagIbigEmployer,
    tax: oracle.withholdingTax,
    totalEe: oracle.totalEmployeeStatutory,
    totalEr: oracle.totalEmployerStatutory,
    tags: oracle.activeTags,
  };

  if (
    actual.sssEe !== expected.sssEe ||
    actual.sssEr !== expected.sssEr ||
    actual.phEe !== expected.phEe ||
    actual.phEr !== expected.phEr ||
    actual.pagIbigEe !== expected.pagIbigEe ||
    actual.pagIbigEr !== expected.pagIbigEr ||
    actual.tax !== expected.tax ||
    actual.totalEe !== expected.totalEe ||
    actual.totalEr !== expected.totalEr ||
    actual.tags.join(",") !== expected.tags.join(",")
  ) {
    throw new Error(
      `Oracle mismatch [${params.label}]\ninput=${JSON.stringify(params)}\nactual=${JSON.stringify(actual)}\nexpected=${JSON.stringify(expected)}`,
    );
  }

  return packRes;
}

describe("PHPack differential verification against frozen oracle", () => {
  it("preserves exact parity on known BIR Bracket 2 quirk (16,666.50 -> 937.40) and emits warning", () => {
    const res = assertMatchesOracle({
      label: "known-quirk-16666.50",
      periodGrossPay: 16666.5,
      periodFactor: 0.5,
      mode: "AUTO",
      taxStatus: "Regular",
      includeSss: false,
      includePhilHealth: false,
      includePagIbig: false,
      includeWithholdingTax: true,
      manualSss: null,
      manualPhilHealth: null,
      manualPagIbig: null,
      manualWithholdingTax: null,
    });
    expect(minorToDecimal(lineMinor(res, "BIR_WHT"), "PHP")).toBe(937.4);
    expect(res.warnings.some((w) => w.code === "KNOWN_QUIRK_APPLIED")).toBe(true);
  });

  it("matches frozen oracle on negative, NaN, Infinity, and boundary inputs", () => {
    const specials: ReadonlyArray<{ label: string; gross: number; factor: number }> = [
      { label: "zero", gross: 0, factor: 0.5 },
      { label: "negative", gross: -5000, factor: 0.5 },
      { label: "NaN gross", gross: Number.NaN, factor: 0.5 },
      { label: "+Inf gross", gross: Number.POSITIVE_INFINITY, factor: 0.5 },
      { label: "-Inf gross", gross: Number.NEGATIVE_INFINITY, factor: 0.5 },
      { label: "NaN factor", gross: 15000, factor: Number.NaN },
      { label: "MSC step 14749.99", gross: 14749.99, factor: 1.0 },
      { label: "MSC step 14750", gross: 14750, factor: 1.0 },
      { label: "MSC step 15249.99", gross: 15249.99, factor: 1.0 },
      { label: "MSC step 15250", gross: 15250, factor: 1.0 },
      { label: "half-cent PH 10000.20", gross: 10000.2, factor: 1.0 },
      { label: "half-cent BIR 10417.10", gross: 10417.1, factor: 0.5 },
      { label: "half-cent BIR 10417.50", gross: 10417.5, factor: 0.5 },
    ];
    for (const s of specials) {
      assertMatchesOracle({
        label: s.label,
        periodGrossPay: s.gross,
        periodFactor: s.factor,
        mode: "AUTO",
        taxStatus: "Regular",
        includeSss: true,
        includePhilHealth: true,
        includePagIbig: true,
        includeWithholdingTax: true,
        manualSss: null,
        manualPhilHealth: null,
        manualPagIbig: null,
        manualWithholdingTax: null,
      });
    }
  });

  it("matches frozen oracle across 200,000+ seeded-random cases to 0 centavos", () => {
    const SEED = DIFFERENTIAL_TEST_PRNG_SEED;
    const rng = createMulberry32(SEED);
    const TOTAL = 200_000;
    const modes: readonly StatutoryDeductionMode[] = ["AUTO", "MANUAL", "OFF"];
    const statuses = ["Regular", "MWE", "S-1", "ME", "mwe"] as const;
    const factors = [0.5, 1.0, 10 / 30, 14 / 30, 7 / 30, 22 / 30, 0.25, Number.NaN];

    for (let i = 0; i < TOTAL; i += 1) {
      let gross: number;
      if (i < 10_000) {
        // Dense sweep over the BIR Bracket 2 quirk window (16,666.00..16,667.00)
        gross = Number((16666 + (i % 101) / 100).toFixed(2));
      } else if (i % 10 === 0) {
        // High-income and ceiling stress band (0..1,000,000)
        gross = Math.floor(rng() * 100_000_001) / 100;
      } else {
        // Typical payroll band (0..120,000)
        gross = Math.floor(rng() * 12_000_001) / 100;
      }

      const mode = modes[Math.floor(rng() * modes.length)]!;
      const taxStatus = statuses[Math.floor(rng() * statuses.length)]!;
      const periodFactor = factors[Math.floor(rng() * factors.length)]!;

      const includeSss = i < 10_000 ? false : rng() > 0.1;
      const includePhilHealth = i < 10_000 ? false : rng() > 0.1;
      const includePagIbig = i < 10_000 ? false : rng() > 0.1;
      const includeWithholdingTax = i < 10_000 ? true : rng() > 0.1;

      const pickManual = (): number | null => {
        if (rng() > 0.25) return null;
        return Math.floor(rng() * 500_000) / 100;
      };

      assertMatchesOracle({
        label: `seed=${SEED}#${i}`,
        periodGrossPay: gross,
        periodFactor,
        mode,
        taxStatus,
        includeSss,
        includePhilHealth,
        includePagIbig,
        includeWithholdingTax,
        manualSss: i < 10_000 ? null : pickManual(),
        manualPhilHealth: i < 10_000 ? null : pickManual(),
        manualPagIbig: i < 10_000 ? null : pickManual(),
        manualWithholdingTax: i < 10_000 ? null : pickManual(),
      });
    }
  }, 60_000);
});

/**
 * Standalone PHPack vs. frozen-oracle differential sweep (for running outside CI).
 *
 * Examples:
 *   # Full 0..400,000 in 0.01 steps across factors 0.5, 1.0, 10/30 and all modes:
 *   npx tsx scripts/payroll-exhaustive-sweep.ts --mode=exhaustive --min=0 --max=400000 --step=0.01
 *
 *   # Multi-million seeded-random sweep:
 *   npx tsx scripts/payroll-exhaustive-sweep.ts --mode=random --count=5000000 --seed=20261220
 *
 * Note:
 *   Reports mismatch counts and up to 20 sample mismatches without modifying
 *   any calculation code. Exits non-zero if any mismatch is detected.
 */
import { performance } from "node:perf_hooks";

import {
  computePhStatutoryDeductionsFrozenOracle,
  type FrozenStatutoryDeductionMode,
} from "../src/lib/__oracle__/ph-oracle.frozen";
import { minorToDecimal } from "../src/lib/payroll/money";
import { PHPack } from "../src/lib/payroll/packs/ph-pack";
import { loadPhSeedRulesetRecord } from "../src/lib/payroll/packs/ph-seed-loader";
import type { StatutoryCalculationResult, StatutoryDeductionMode } from "../src/lib/payroll/types";

type SweepCombo = {
  label: string;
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
};

const FACTORS = [0.5, 1.0, 10 / 30] as const;

const COMBOS: readonly SweepCombo[] = [
  {
    label: "auto",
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
  },
  {
    label: "manual",
    mode: "MANUAL",
    taxStatus: "Regular",
    includeSss: true,
    includePhilHealth: true,
    includePagIbig: true,
    includeWithholdingTax: true,
    manualSss: 400,
    manualPhilHealth: 250,
    manualPagIbig: 100,
    manualWithholdingTax: 123.45,
  },
  {
    label: "off",
    mode: "OFF",
    taxStatus: "Regular",
    includeSss: true,
    includePhilHealth: true,
    includePagIbig: true,
    includeWithholdingTax: true,
    manualSss: null,
    manualPhilHealth: null,
    manualPagIbig: null,
    manualWithholdingTax: null,
  },
  {
    label: "mwe",
    mode: "AUTO",
    taxStatus: "MWE",
    includeSss: true,
    includePhilHealth: true,
    includePagIbig: true,
    includeWithholdingTax: true,
    manualSss: null,
    manualPhilHealth: null,
    manualPagIbig: null,
    manualWithholdingTax: null,
  },
  {
    label: "no_sss",
    mode: "AUTO",
    taxStatus: "Regular",
    includeSss: false,
    includePhilHealth: true,
    includePagIbig: true,
    includeWithholdingTax: true,
    manualSss: null,
    manualPhilHealth: null,
    manualPagIbig: null,
    manualWithholdingTax: null,
  },
  {
    label: "no_philhealth",
    mode: "AUTO",
    taxStatus: "Regular",
    includeSss: true,
    includePhilHealth: false,
    includePagIbig: true,
    includeWithholdingTax: true,
    manualSss: null,
    manualPhilHealth: null,
    manualPagIbig: null,
    manualWithholdingTax: null,
  },
  {
    label: "no_pagibig",
    mode: "AUTO",
    taxStatus: "Regular",
    includeSss: true,
    includePhilHealth: true,
    includePagIbig: false,
    includeWithholdingTax: true,
    manualSss: null,
    manualPhilHealth: null,
    manualPagIbig: null,
    manualWithholdingTax: null,
  },
  {
    label: "no_wht",
    mode: "AUTO",
    taxStatus: "Regular",
    includeSss: true,
    includePhilHealth: true,
    includePagIbig: true,
    includeWithholdingTax: false,
    manualSss: null,
    manualPhilHealth: null,
    manualPagIbig: null,
    manualWithholdingTax: null,
  },
  {
    label: "wht_only",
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
  },
];

function parseArg(name: string, fallback: string): string {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

function lineMinor(res: StatutoryCalculationResult, code: string): number {
  return res.lines.find((l) => l.componentCode === code)?.amountMinor ?? 0;
}

function toOracleMode(mode: StatutoryDeductionMode): FrozenStatutoryDeductionMode {
  return mode === "AUTO" ? "auto" : mode === "MANUAL" ? "manual" : "off";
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

const pack = new PHPack();
const ruleset = loadPhSeedRulesetRecord();

function checkOne(
  gross: number,
  factor: number,
  combo: SweepCombo,
): { ok: true } | { ok: false; detail: Record<string, unknown> } {
  const oracle = computePhStatutoryDeductionsFrozenOracle({
    periodGrossPay: gross,
    periodFactor: factor,
    config: {
      mode: toOracleMode(combo.mode),
      taxStatus: combo.taxStatus,
      includeSss: combo.includeSss,
      includePhilHealth: combo.includePhilHealth,
      includePagIbig: combo.includePagIbig,
      includeWithholdingTax: combo.includeWithholdingTax,
      manualSss: combo.manualSss,
      manualPhilHealth: combo.manualPhilHealth,
      manualPagIbig: combo.manualPagIbig,
      manualWithholdingTax: combo.manualWithholdingTax,
    },
  });

  const res = pack.compute(
    {
      periodGrossPay: gross,
      periodFactor: factor,
      currencyCode: "PHP",
      config: {
        mode: combo.mode,
        taxStatus: combo.taxStatus,
        componentFlags: {
          includeSss: combo.includeSss,
          includePhilHealth: combo.includePhilHealth,
          includePagIbig: combo.includePagIbig,
          includeWithholdingTax: combo.includeWithholdingTax,
        },
        manualOverrides: {
          manualSss: combo.manualSss,
          manualPhilHealth: combo.manualPhilHealth,
          manualPagIbig: combo.manualPagIbig,
          manualWithholdingTax: combo.manualWithholdingTax,
        },
      },
    },
    ruleset,
  );

  const actual = {
    sssEe: minorToDecimal(lineMinor(res, "SSS_EE"), "PHP"),
    sssEr: minorToDecimal(lineMinor(res, "SSS_ER"), "PHP"),
    phEe: minorToDecimal(lineMinor(res, "PHILHEALTH_EE"), "PHP"),
    phEr: minorToDecimal(lineMinor(res, "PHILHEALTH_ER"), "PHP"),
    pagIbigEe: minorToDecimal(lineMinor(res, "PAGIBIG_EE"), "PHP"),
    pagIbigEr: minorToDecimal(lineMinor(res, "PAGIBIG_ER"), "PHP"),
    tax: minorToDecimal(lineMinor(res, "BIR_WHT"), "PHP"),
    totalEe: minorToDecimal(res.totalEmployeeStatutoryMinor, "PHP"),
    totalEr: minorToDecimal(res.totalEmployerStatutoryMinor, "PHP"),
    tags: res.activeTags.join(","),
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
    tags: oracle.activeTags.join(","),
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
    actual.tags !== expected.tags
  ) {
    return { ok: false, detail: { gross, factor, combo: combo.label, actual, expected } };
  }
  return { ok: true };
}

function main() {
  const mode = parseArg("mode", "random");
  const start = performance.now();
  let checked = 0;
  let mismatches = 0;
  const samples: Record<string, unknown>[] = [];

  if (mode === "exhaustive") {
    const min = Number(parseArg("min", "0"));
    const max = Number(parseArg("max", "400000"));
    const step = Number(parseArg("step", "0.01"));
    const minCents = Math.round(min * 100);
    const maxCents = Math.round(max * 100);
    const stepCents = Math.max(1, Math.round(step * 100));

    for (let cents = minCents; cents <= maxCents; cents += stepCents) {
      const gross = cents / 100;
      for (const factor of FACTORS) {
        for (const combo of COMBOS) {
          checked += 1;
          const result = checkOne(gross, factor, combo);
          if (!result.ok) {
            mismatches += 1;
            if (samples.length < 20) samples.push(result.detail);
          }
        }
      }
      if (checked > 0 && checked % 1_000_000 === 0) {
        console.log(
          `[progress] checked=${checked.toLocaleString()} mismatches=${mismatches} elapsed=${Math.round(performance.now() - start)}ms`,
        );
      }
    }
  } else {
    const count = Number(parseArg("count", "5000000"));
    const seed = Number(parseArg("seed", "20261220"));
    const rng = createMulberry32(seed);
    console.log(`Starting random sweep count=${count.toLocaleString()} seed=${seed}`);

    for (let i = 0; i < count; i += 1) {
      const gross =
        i % 10 === 0 ? Math.floor(rng() * 100_000_001) / 100 : Math.floor(rng() * 40_000_001) / 100;
      const factor = FACTORS[Math.floor(rng() * FACTORS.length)]!;
      const combo = COMBOS[Math.floor(rng() * COMBOS.length)]!;
      checked += 1;
      const result = checkOne(gross, factor, combo);
      if (!result.ok) {
        mismatches += 1;
        if (samples.length < 20) samples.push(result.detail);
      }
      if ((i + 1) % 500_000 === 0) {
        console.log(
          `[progress] checked=${checked.toLocaleString()} mismatches=${mismatches} elapsed=${Math.round(performance.now() - start)}ms`,
        );
      }
    }
  }

  console.log(
    JSON.stringify(
      {
        mode,
        checked,
        mismatches,
        elapsedMs: Math.round(performance.now() - start),
        samples,
      },
      null,
      2,
    ),
  );
  if (mismatches > 0) process.exit(1);
}

main();

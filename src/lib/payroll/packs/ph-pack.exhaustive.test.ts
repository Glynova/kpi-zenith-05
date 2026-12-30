import { describe, expect, it } from "vitest";

import {
  computePhStatutoryDeductionsFrozenOracle,
  type FrozenStatutoryDeductionMode,
} from "@/lib/__oracle__/ph-oracle.frozen";

import { minorToDecimal } from "../money";
import type { StatutoryCalculationResult, StatutoryDeductionMode } from "../types";
import { PHPack } from "./ph-pack";
import { loadPhSeedRulesetRecord } from "./ph-seed-loader";

/**
 * Deterministic 0.01-step sweep across statutory boundaries and transition windows
 * (0..400,000 PHP) for factors 0.5, 1.0, and 10/30 across auto, manual, off, MWE,
 * and per-component-off combinations.
 *
 * Full unbroken 0..400,000 x 0.01 sweep (40,000,001 gross points x 3 factors x 9 combos)
 * runs outside CI via:
 *   npx tsx scripts/payroll-exhaustive-sweep.ts --mode=exhaustive --min=0 --max=400000 --step=0.01
 */

const RULESET = loadPhSeedRulesetRecord();
const PACK = new PHPack();

const FACTORS = [0.5, 1.0, 10 / 30] as const;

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

// Deterministic 0.01-step windows covering every statutory threshold, step, cap,
// known BIR Bracket 2 gap, and known IEEE-754 parity case (66,835.10).
const SWEEP_WINDOWS: ReadonlyArray<{ label: string; min: number; max: number }> = [
  { label: "zero_to_2", min: 0, max: 2 },
  { label: "pagibig_1pct_threshold", min: 1499, max: 1502 },
  { label: "sss_floor_sm_and_monthly", min: 2499, max: 2501 },
  { label: "sss_floor_monthly", min: 4999, max: 5001 },
  { label: "pagibig_cap_and_ph_floor", min: 9999, max: 10001 },
  { label: "bir_exempt_threshold", min: 10416, max: 10418 },
  { label: "sss_msc_step_15k", min: 14749, max: 14751 },
  { label: "sss_msc_step_15k_upper", min: 15249, max: 15251 },
  { label: "bir_b2_known_quirk_gap", min: 16665, max: 16668 },
  { label: "sss_ceiling_sm", min: 17499, max: 17501 },
  { label: "bir_b3_boundary", min: 33331, max: 33334 },
  { label: "sss_ceiling_monthly", min: 34999, max: 35001 },
  { label: "float_parity_66835_10", min: 66834, max: 66836 },
  { label: "bir_b4_boundary", min: 83331, max: 83334 },
  { label: "philhealth_ceiling", min: 99999, max: 100001 },
  { label: "bir_b5_boundary", min: 333331, max: 333334 },
  { label: "top_400k_tail", min: 399999, max: 400000 },
];

function lineMinor(res: StatutoryCalculationResult, code: string): number {
  return res.lines.find((l) => l.componentCode === code)?.amountMinor ?? 0;
}

function toOracleMode(mode: StatutoryDeductionMode): FrozenStatutoryDeductionMode {
  return mode === "AUTO" ? "auto" : mode === "MANUAL" ? "manual" : "off";
}

describe("PHPack deterministic 0.01-step boundary sweep (0..400,000 PHP)", () => {
  it("matches frozen oracle with 0 mismatches across all windows, factors, and mode combos", () => {
    let checked = 0;
    let mismatches = 0;
    const samples: string[] = [];

    for (const win of SWEEP_WINDOWS) {
      const minCents = Math.round(win.min * 100);
      const maxCents = Math.round(win.max * 100);
      for (let cents = minCents; cents <= maxCents; cents += 1) {
        const gross = cents / 100;
        for (const factor of FACTORS) {
          for (const combo of COMBOS) {
            checked += 1;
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

            const res = PACK.compute(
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
              RULESET,
            );

            const diff =
              minorToDecimal(lineMinor(res, "SSS_EE"), "PHP") !== oracle.sssEmployee ||
              minorToDecimal(lineMinor(res, "SSS_ER"), "PHP") !== oracle.sssEmployer ||
              minorToDecimal(lineMinor(res, "PHILHEALTH_EE"), "PHP") !==
                oracle.philHealthEmployee ||
              minorToDecimal(lineMinor(res, "PHILHEALTH_ER"), "PHP") !==
                oracle.philHealthEmployer ||
              minorToDecimal(lineMinor(res, "PAGIBIG_EE"), "PHP") !== oracle.pagIbigEmployee ||
              minorToDecimal(lineMinor(res, "PAGIBIG_ER"), "PHP") !== oracle.pagIbigEmployer ||
              minorToDecimal(lineMinor(res, "BIR_WHT"), "PHP") !== oracle.withholdingTax ||
              minorToDecimal(res.totalEmployeeStatutoryMinor, "PHP") !==
                oracle.totalEmployeeStatutory ||
              minorToDecimal(res.totalEmployerStatutoryMinor, "PHP") !==
                oracle.totalEmployerStatutory ||
              res.activeTags.join(",") !== oracle.activeTags.join(",");

            if (diff) {
              mismatches += 1;
              if (samples.length < 10) {
                samples.push(`${win.label} gross=${gross} factor=${factor} combo=${combo.label}`);
              }
            }
          }
        }
      }
    }

    expect({ checked, mismatches, samples }).toEqual({
      checked,
      mismatches: 0,
      samples: [],
    });
    expect(checked).toBeGreaterThan(100_000);
  }, 60_000);
});

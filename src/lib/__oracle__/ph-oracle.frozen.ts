/**
 * ============================================================================
 * FROZEN TEST-ONLY ORACLE — DO NOT MODIFY THIS FILE
 * ============================================================================
 *
 * Verbatim copy of the pre-refactor Philippine statutory calculation logic
 * captured from `src/lib/payroll-statutory.ts`
 * (SHA-256: 62a3c7944060c64ed10244adff95a8bef2b92eee5d48988423c6dc2c22a18745).
 *
 * PURPOSE:
 * - Used exclusively by automated differential tests (Phase 2+) to assert that
 *   `PHPack` matches legacy behavior to the exact minor unit (centavo).
 * - Preserves ALL legacy quirks intentionally, including the BIR Bracket 2
 *   fractional gap at semi-monthly taxable 16,666.01–16,666.99
 *   (e.g. 16,666.50 -> 937.40).
 *
 * NEVER import this file in production code.
 * NEVER edit this file when fixing bugs or changing PH statutory tables.
 * ============================================================================
 */

export type FrozenStatutoryDeductionMode = "auto" | "manual" | "off";

export type FrozenStaffStatutoryConfig = {
  mode: FrozenStatutoryDeductionMode;
  taxStatus: string;
  includeSss: boolean;
  includePhilHealth: boolean;
  includePagIbig: boolean;
  includeWithholdingTax: boolean;
  manualSss: number | null;
  manualPhilHealth: number | null;
  manualPagIbig: number | null;
  manualWithholdingTax: number | null;
  allowanceLabel: string | null;
  otherDeductionLabel: string | null;
};

export type FrozenPhStatutoryBreakdown = {
  mode: FrozenStatutoryDeductionMode;
  taxStatus: string;
  sssEmployee: number;
  sssEmployer: number;
  philHealthEmployee: number;
  philHealthEmployer: number;
  pagIbigEmployee: number;
  pagIbigEmployer: number;
  withholdingTax: number;
  totalEmployeeStatutory: number;
  totalEmployerStatutory: number;
  activeTags: string[];
};

function roundCents(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function parseNullableNonNegative(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return null;
  return roundCents(num);
}

function normalizeStaffStatutoryConfig(
  raw?: Partial<FrozenStaffStatutoryConfig> | null,
): FrozenStaffStatutoryConfig {
  const mode: FrozenStatutoryDeductionMode =
    raw?.mode === "auto" || raw?.mode === "manual" || raw?.mode === "off" ? raw.mode : "off";
  const taxStatus =
    typeof raw?.taxStatus === "string" && raw.taxStatus.trim()
      ? raw.taxStatus.trim().slice(0, 24)
      : "Regular";
  const allowanceLabel =
    typeof raw?.allowanceLabel === "string" && raw.allowanceLabel.trim()
      ? raw.allowanceLabel.trim().slice(0, 60)
      : null;
  const otherDeductionLabel =
    typeof raw?.otherDeductionLabel === "string" && raw.otherDeductionLabel.trim()
      ? raw.otherDeductionLabel.trim().slice(0, 60)
      : null;

  return {
    mode,
    taxStatus,
    includeSss: raw?.includeSss !== false,
    includePhilHealth: raw?.includePhilHealth !== false,
    includePagIbig: raw?.includePagIbig !== false,
    includeWithholdingTax: raw?.includeWithholdingTax !== false,
    manualSss: parseNullableNonNegative(raw?.manualSss),
    manualPhilHealth: parseNullableNonNegative(raw?.manualPhilHealth),
    manualPagIbig: parseNullableNonNegative(raw?.manualPagIbig),
    manualWithholdingTax: parseNullableNonNegative(raw?.manualWithholdingTax),
    allowanceLabel,
    otherDeductionLabel,
  };
}

/**
 * Frozen oracle copied verbatim from `computePhStatutoryDeductions` in
 * `src/lib/payroll-statutory.ts`.
 */
export function computePhStatutoryDeductionsFrozenOracle(params: {
  periodGrossPay: number;
  periodFactor: number;
  config?: Partial<FrozenStaffStatutoryConfig> | null;
}): FrozenPhStatutoryBreakdown {
  const cfg = normalizeStaffStatutoryConfig(params.config);
  const gross =
    Number.isFinite(params.periodGrossPay) && params.periodGrossPay > 0 ? params.periodGrossPay : 0;
  const factor =
    Number.isFinite(params.periodFactor) && params.periodFactor > 0 ? params.periodFactor : 0.5;

  if (cfg.mode === "off") {
    return {
      mode: "off",
      taxStatus: cfg.taxStatus,
      sssEmployee: 0,
      sssEmployer: 0,
      philHealthEmployee: 0,
      philHealthEmployer: 0,
      pagIbigEmployee: 0,
      pagIbigEmployer: 0,
      withholdingTax: 0,
      totalEmployeeStatutory: 0,
      totalEmployerStatutory: 0,
      activeTags: [],
    };
  }

  const monthlySalary = factor > 0 ? gross / factor : gross;

  // Auto computations
  let autoSssEe = 0;
  let autoSssEr = 0;
  let autoPhEe = 0;
  let autoPhEr = 0;
  let autoPagIbigEe = 0;
  let autoPagIbigEr = 0;

  if (monthlySalary > 0) {
    // SSS: 5% EE, 10% ER on MSC ₱5,000..₱35,000 rounded to nearest ₱500
    const rawMsc = Math.round(monthlySalary / 500) * 500;
    const msc = Math.max(5000, Math.min(35000, rawMsc));
    autoSssEe = roundCents(msc * 0.05 * factor);
    autoSssEr = roundCents(msc * 0.1 * factor);

    // PhilHealth: 2.5% EE, 2.5% ER, floor ₱10,000, ceiling ₱100,000
    const phBase = Math.max(10000, Math.min(100000, monthlySalary));
    autoPhEe = roundCents(phBase * 0.025 * factor);
    autoPhEr = roundCents(phBase * 0.025 * factor);

    // Pag-IBIG: 1% EE if <= ₱1,500 else 2% EE, capped at ₱10,000 MFS (max ₱200/mo EE)
    const mfs = Math.min(10000, monthlySalary);
    const eeRate = monthlySalary <= 1500 ? 0.01 : 0.02;
    autoPagIbigEe = roundCents(mfs * eeRate * factor);
    autoPagIbigEr = roundCents(mfs * 0.02 * factor);
  }

  const sssEmployee = !cfg.includeSss
    ? 0
    : cfg.mode === "manual"
      ? (cfg.manualSss ?? 0)
      : cfg.manualSss !== null
        ? cfg.manualSss
        : autoSssEe;
  const sssEmployer = cfg.includeSss ? autoSssEr : 0;

  const philHealthEmployee = !cfg.includePhilHealth
    ? 0
    : cfg.mode === "manual"
      ? (cfg.manualPhilHealth ?? 0)
      : cfg.manualPhilHealth !== null
        ? cfg.manualPhilHealth
        : autoPhEe;
  const philHealthEmployer = cfg.includePhilHealth ? autoPhEr : 0;

  const pagIbigEmployee = !cfg.includePagIbig
    ? 0
    : cfg.mode === "manual"
      ? (cfg.manualPagIbig ?? 0)
      : cfg.manualPagIbig !== null
        ? cfg.manualPagIbig
        : autoPagIbigEe;
  const pagIbigEmployer = cfg.includePagIbig ? autoPagIbigEr : 0;

  // BIR Withholding Tax (TRAIN Law semi-monthly table)
  const taxablePeriod = Math.max(0, gross - sssEmployee - philHealthEmployee - pagIbigEmployee);
  const semiMonthlyScale = factor / 0.5;
  const semiMonthlyTaxable =
    semiMonthlyScale > 0 ? taxablePeriod / semiMonthlyScale : taxablePeriod;

  let autoTaxSemiMonthly = 0;
  if (cfg.taxStatus.toUpperCase() !== "MWE" && semiMonthlyTaxable > 10417) {
    if (semiMonthlyTaxable <= 16666) {
      autoTaxSemiMonthly = (semiMonthlyTaxable - 10417) * 0.15;
    } else if (semiMonthlyTaxable <= 33332) {
      autoTaxSemiMonthly = 937.5 + (semiMonthlyTaxable - 16667) * 0.2;
    } else if (semiMonthlyTaxable <= 83332) {
      autoTaxSemiMonthly = 4270.7 + (semiMonthlyTaxable - 33333) * 0.25;
    } else if (semiMonthlyTaxable <= 333332) {
      autoTaxSemiMonthly = 16770.7 + (semiMonthlyTaxable - 83333) * 0.3;
    } else {
      autoTaxSemiMonthly = 91770.7 + (semiMonthlyTaxable - 333333) * 0.35;
    }
  }
  const autoWithholdingTax = roundCents(Math.max(0, autoTaxSemiMonthly * semiMonthlyScale));

  const withholdingTax = !cfg.includeWithholdingTax
    ? 0
    : cfg.mode === "manual"
      ? (cfg.manualWithholdingTax ?? 0)
      : cfg.manualWithholdingTax !== null
        ? cfg.manualWithholdingTax
        : autoWithholdingTax;

  const totalEmployeeStatutory = roundCents(
    sssEmployee + philHealthEmployee + pagIbigEmployee + withholdingTax,
  );
  const totalEmployerStatutory = roundCents(sssEmployer + philHealthEmployer + pagIbigEmployer);

  const activeTags: string[] = [];
  if (sssEmployee > 0) activeTags.push("SSS");
  if (philHealthEmployee > 0) activeTags.push("PhilHealth");
  if (pagIbigEmployee > 0) activeTags.push("Pag-IBIG");
  if (withholdingTax > 0) activeTags.push("W/H Tax");

  return {
    mode: cfg.mode,
    taxStatus: cfg.taxStatus,
    sssEmployee,
    sssEmployer,
    philHealthEmployee,
    philHealthEmployer,
    pagIbigEmployee,
    pagIbigEmployer,
    withholdingTax,
    totalEmployeeStatutory,
    totalEmployerStatutory,
    activeTags,
  };
}

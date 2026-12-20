import { z } from "zod";

import {
  getCurrencyPolicy,
  minorToDecimal,
  parseDecimalToMinor,
  roundNumberToMinor,
  sumMinor,
} from "../money";
import type {
  CountryPayrollPack,
  PayrollEmployeeFieldDescriptor,
  PayrollPackUiMetadata,
  PayrollWarning,
  StatutoryCalculationInput,
  StatutoryCalculationResult,
  StatutoryDeductionMode,
  StatutoryLine,
  StatutoryRulesetRecord,
} from "../types";

export const PhBirBracketSchema = z.object({
  minExclusive: z.number().finite().nonnegative(),
  maxInclusive: z.number().finite().positive().nullable(),
  baseTax: z.number().finite().nonnegative(),
  excessOver: z.number().finite().nonnegative(),
  rate: z.number().finite().min(0).max(1),
});

export const PhStatutoryRulesetSchema = z.object({
  currency: z.string().regex(/^[A-Z]{3}$/),
  currencyMinorUnit: z.number().int().min(0).max(4),
  effectiveYears: z.array(z.number().int()).min(1),
  selectionRule: z.literal("period_end"),
  sss: z.object({
    employeeRate: z.number().finite().min(0).max(1),
    employerRate: z.number().finite().min(0).max(1),
    mscFloor: z.number().finite().nonnegative(),
    mscCeiling: z.number().finite().positive(),
    mscStep: z.number().finite().positive(),
    notes: z.string().optional(),
  }),
  philHealth: z.object({
    employeeRate: z.number().finite().min(0).max(1),
    employerRate: z.number().finite().min(0).max(1),
    salaryFloor: z.number().finite().nonnegative(),
    salaryCeiling: z.number().finite().positive(),
  }),
  pagIbig: z.object({
    lowIncomeThreshold: z.number().finite().nonnegative(),
    employeeRateLow: z.number().finite().min(0).max(1),
    employeeRateStandard: z.number().finite().min(0).max(1),
    employerRate: z.number().finite().min(0).max(1),
    mfsCeiling: z.number().finite().positive(),
  }),
  birWithholdingSemiMonthly: z.object({
    exemptTaxStatuses: z.array(z.string().min(1)).default(["MWE"]),
    exemptThreshold: z.number().finite().nonnegative(),
    brackets: z.array(PhBirBracketSchema).min(1),
    knownQuirks: z.array(z.string()).optional(),
  }),
  sources: z.array(z.string()).optional(),
});

export type PhStatutoryRuleset = z.infer<typeof PhStatutoryRulesetSchema>;

function parseOptionalManualMinor(
  raw: number | string | null | undefined,
  currencyCode: string,
): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return null;
  return roundNumberToMinor(num, currencyCode, "HALF_UP_ORACLE");
}

function normalizeMode(raw?: string | null): StatutoryDeductionMode {
  if (raw === "AUTO" || raw === "MANUAL" || raw === "OFF") return raw;
  return "OFF";
}

function normalizeTaxStatus(raw?: string | null): string {
  const trimmed = String(raw ?? "").trim();
  return trimmed ? trimmed.slice(0, 24) : "Regular";
}

function normalizeGrossMinor(
  raw: string | number,
  currencyCode: string,
): { grossMinor: number; grossDecimal: number } {
  const num = typeof raw === "string" ? (raw.trim() === "" ? 0 : Number(raw)) : raw;
  if (!Number.isFinite(num) || num <= 0) {
    return { grossMinor: 0, grossDecimal: 0 };
  }
  const grossMinor = parseDecimalToMinor(raw, currencyCode, "HALF_UP_ORACLE");
  return {
    grossMinor,
    grossDecimal: minorToDecimal(grossMinor, currencyCode),
  };
}

/**
 * Philippine statutory payroll pack (SSS, PhilHealth, Pag-IBIG, BIR withholding tax).
 *
 * Parity notes:
 * - Reads all rates, caps, floors, and brackets from the Zod-validated `statutory_rulesets` payload.
 * - Uses `HALF_UP_ORACLE` rounding and integer minor-unit component storage/summation to match
 *   the frozen legacy oracle (`computePhStatutoryDeductions`) to the exact centavo.
 * - Preserves the known BIR Bracket 2 fractional gap quirk (`16,666.01–16,666.99`) and emits
 *   a `KNOWN_QUIRK_APPLIED` warning whenever a taxable value hits that window.
 */
export class PHPack implements CountryPayrollPack<PhStatutoryRuleset> {
  readonly countryCode = "PH";
  readonly countryName = "Philippines";
  readonly label = "PH";
  readonly rulesetCode = "PH_STATUTORY";
  readonly currencyCode = "PHP";
  readonly version = "2025.1";
  readonly ui: PayrollPackUiMetadata = {
    shortLabel: "PH",
    sectionTitle: "PH Statutory & BIR Withholding Tax",
    offModeHelpText:
      "SSS, PhilHealth, Pag-IBIG, and BIR withholding tax are disabled for this employee. Switch to Auto (PH) to calculate using 2025/2026 Philippine contribution tables, or Manual to enter exact amounts.",
    autoModeHelpText:
      "Calculated automatically using the active 2025/2026 Philippine ruleset (SSS, PhilHealth, Pag-IBIG, and BIR TRAIN withholding table).",
    manualModeHelpText:
      "Manual mode applies the exact employee deduction amounts entered below for each enabled Philippine statutory component.",
    taxStatusOptions: [
      { value: "Regular", label: "Regular" },
      { value: "MWE", label: "MWE (Tax-Exempt)" },
      { value: "S", label: "S" },
      { value: "S-1", label: "S-1" },
      { value: "S-2", label: "S-2" },
      { value: "S-3", label: "S-3" },
      { value: "S-4", label: "S-4" },
      { value: "ME", label: "ME" },
      { value: "ME-1", label: "ME-1" },
      { value: "ME-2", label: "ME-2" },
      { value: "ME-3", label: "ME-3" },
      { value: "ME-4", label: "ME-4" },
    ],
    components: [
      {
        flagKey: "includeSss",
        manualKey: "manualSss",
        employeeLineCode: "SSS_EE",
        employerLineCode: "SSS_ER",
        label: "SSS Contribution",
        shortLabel: "SSS",
      },
      {
        flagKey: "includePhilHealth",
        manualKey: "manualPhilHealth",
        employeeLineCode: "PHILHEALTH_EE",
        employerLineCode: "PHILHEALTH_ER",
        label: "PhilHealth",
        shortLabel: "PhilHealth",
      },
      {
        flagKey: "includePagIbig",
        manualKey: "manualPagIbig",
        employeeLineCode: "PAGIBIG_EE",
        employerLineCode: "PAGIBIG_ER",
        label: "Pag-IBIG Fund",
        shortLabel: "Pag-IBIG",
      },
      {
        flagKey: "includeWithholdingTax",
        manualKey: "manualWithholdingTax",
        employeeLineCode: "BIR_WHT",
        label: "Withholding Tax (BIR)",
        shortLabel: "Tax (BIR)",
        isTax: true,
        exemptTaxStatuses: ["MWE"],
        exemptPlaceholder: "MWE exempt",
      },
    ],
    payslipTemplateKey: "PH",
  };
  readonly employeeFields: readonly PayrollEmployeeFieldDescriptor[] = [
    {
      idType: "SSS",
      label: "SSS Number",
      placeholder: "01-2345678-9",
      helpText: "10-digit Social Security System number.",
      pattern: "^\\d{2}-?\\d{7}-?\\d$",
      validationMessage: "Enter a valid 10-digit SSS number (e.g. 01-2345678-9).",
      sensitive: true,
    },
    {
      idType: "PHILHEALTH",
      label: "PhilHealth Number",
      placeholder: "12-345678901-2",
      helpText: "12-digit PhilHealth Identification Number (PIN).",
      pattern: "^\\d{2}-?\\d{9}-?\\d$",
      validationMessage: "Enter a valid 12-digit PhilHealth number (e.g. 12-345678901-2).",
      sensitive: true,
    },
    {
      idType: "PAGIBIG",
      label: "Pag-IBIG MID Number",
      placeholder: "1234-5678-9012",
      helpText: "12-digit HDMF / Pag-IBIG Membership ID.",
      pattern: "^\\d{4}-?\\d{4}-?\\d{4}$",
      validationMessage: "Enter a valid 12-digit Pag-IBIG MID number (e.g. 1234-5678-9012).",
      sensitive: true,
    },
    {
      idType: "TIN",
      label: "BIR TIN",
      placeholder: "123-456-789-000",
      helpText: "9- to 12-digit Bureau of Internal Revenue Tax Identification Number.",
      pattern: "^\\d{3}-?\\d{3}-?\\d{3}(?:-?\\d{3,5})?$",
      validationMessage: "Enter a valid BIR TIN (e.g. 123-456-789 or 123-456-789-000).",
      sensitive: true,
    },
  ];

  parseRuleset(data: unknown): PhStatutoryRuleset {
    return PhStatutoryRulesetSchema.parse(data);
  }

  jurisdictionFor(_componentCode: string): "work" | "residency" {
    return "work";
  }

  compute(
    input: StatutoryCalculationInput,
    ruleset: StatutoryRulesetRecord,
  ): StatutoryCalculationResult {
    const rules = this.parseRuleset(ruleset.data);
    const currencyCode = (input.currencyCode ?? rules.currency ?? this.currencyCode).toUpperCase();
    const policy = getCurrencyPolicy(currencyCode);
    const exponent = policy.exponent;

    const cfg = input.config;
    const mode = normalizeMode(cfg?.mode);
    const taxStatus = normalizeTaxStatus(cfg?.taxStatus);
    const includeSss = cfg?.componentFlags?.includeSss !== false;
    const includePhilHealth = cfg?.componentFlags?.includePhilHealth !== false;
    const includePagIbig = cfg?.componentFlags?.includePagIbig !== false;
    const includeWithholdingTax = cfg?.componentFlags?.includeWithholdingTax !== false;

    const manualSssMinor = parseOptionalManualMinor(cfg?.manualOverrides?.manualSss, currencyCode);
    const manualPhilHealthMinor = parseOptionalManualMinor(
      cfg?.manualOverrides?.manualPhilHealth,
      currencyCode,
    );
    const manualPagIbigMinor = parseOptionalManualMinor(
      cfg?.manualOverrides?.manualPagIbig,
      currencyCode,
    );
    const manualWithholdingTaxMinor = parseOptionalManualMinor(
      cfg?.manualOverrides?.manualWithholdingTax,
      currencyCode,
    );

    if (mode === "OFF") {
      return {
        countryCode: this.countryCode,
        rulesetId: ruleset.id,
        rulesetCode: ruleset.code,
        rulesetVersion: ruleset.version,
        currencyCode,
        currencyMinorUnit: exponent,
        mode,
        taxStatus,
        lines: [],
        totalEmployeeStatutoryMinor: 0,
        totalEmployerStatutoryMinor: 0,
        activeTags: [],
        warnings: [],
      };
    }

    const { grossMinor, grossDecimal } = normalizeGrossMinor(input.periodGrossPay, currencyCode);
    const factor =
      Number.isFinite(input.periodFactor) && input.periodFactor > 0 ? input.periodFactor : 0.5;
    const monthlySalary = factor > 0 ? grossDecimal / factor : grossDecimal;

    let autoSssEeMinor = 0;
    let autoSssErMinor = 0;
    let autoPhEeMinor = 0;
    let autoPhErMinor = 0;
    let autoPagIbigEeMinor = 0;
    let autoPagIbigErMinor = 0;

    if (monthlySalary > 0) {
      // SSS: rounded MSC step, clamped to [mscFloor, mscCeiling]
      const rawMsc = Math.round(monthlySalary / rules.sss.mscStep) * rules.sss.mscStep;
      const msc = Math.max(rules.sss.mscFloor, Math.min(rules.sss.mscCeiling, rawMsc));
      autoSssEeMinor = roundNumberToMinor(
        msc * rules.sss.employeeRate * factor,
        currencyCode,
        "HALF_UP_ORACLE",
      );
      autoSssErMinor = roundNumberToMinor(
        msc * rules.sss.employerRate * factor,
        currencyCode,
        "HALF_UP_ORACLE",
      );

      // PhilHealth: clamped to [salaryFloor, salaryCeiling]
      const phBase = Math.max(
        rules.philHealth.salaryFloor,
        Math.min(rules.philHealth.salaryCeiling, monthlySalary),
      );
      autoPhEeMinor = roundNumberToMinor(
        phBase * rules.philHealth.employeeRate * factor,
        currencyCode,
        "HALF_UP_ORACLE",
      );
      autoPhErMinor = roundNumberToMinor(
        phBase * rules.philHealth.employerRate * factor,
        currencyCode,
        "HALF_UP_ORACLE",
      );

      // Pag-IBIG (HDMF): low rate up to threshold, standard rate above, capped at mfsCeiling
      const mfs = Math.min(rules.pagIbig.mfsCeiling, monthlySalary);
      const eeRate =
        monthlySalary <= rules.pagIbig.lowIncomeThreshold
          ? rules.pagIbig.employeeRateLow
          : rules.pagIbig.employeeRateStandard;
      autoPagIbigEeMinor = roundNumberToMinor(
        mfs * eeRate * factor,
        currencyCode,
        "HALF_UP_ORACLE",
      );
      autoPagIbigErMinor = roundNumberToMinor(
        mfs * rules.pagIbig.employerRate * factor,
        currencyCode,
        "HALF_UP_ORACLE",
      );
    }

    const sssEeIsManual =
      includeSss && (mode === "MANUAL" || (mode === "AUTO" && manualSssMinor !== null));
    const sssEeMinor = !includeSss
      ? 0
      : mode === "MANUAL"
        ? (manualSssMinor ?? 0)
        : (manualSssMinor ?? autoSssEeMinor);
    const sssErMinor = includeSss ? autoSssErMinor : 0;

    const phEeIsManual =
      includePhilHealth &&
      (mode === "MANUAL" || (mode === "AUTO" && manualPhilHealthMinor !== null));
    const phEeMinor = !includePhilHealth
      ? 0
      : mode === "MANUAL"
        ? (manualPhilHealthMinor ?? 0)
        : (manualPhilHealthMinor ?? autoPhEeMinor);
    const phErMinor = includePhilHealth ? autoPhErMinor : 0;

    const pagIbigEeIsManual =
      includePagIbig && (mode === "MANUAL" || (mode === "AUTO" && manualPagIbigMinor !== null));
    const pagIbigEeMinor = !includePagIbig
      ? 0
      : mode === "MANUAL"
        ? (manualPagIbigMinor ?? 0)
        : (manualPagIbigMinor ?? autoPagIbigEeMinor);
    const pagIbigErMinor = includePagIbig ? autoPagIbigErMinor : 0;

    // BIR semi-monthly withholding tax.
    // PARITY SHIM (retire deliberately with accountant sign-off):
    // Reproduces the legacy oracle's exact IEEE-754 float subtraction order
    // (grossDecimal - sssEeDecimal - phEeDecimal - pagIbigEeDecimal) rather than
    // integer-minor subtraction. Integer subtraction yields 64,610.10 -> float
    // 12,089.974999999999 -> 12,089.97, whereas the oracle's float chain yields
    // 64,610.100000000006 -> 12,089.975000000002 -> 12,089.98 at gross 66,835.10.
    // Keep this shim until PHPack moves off HALF_UP_ORACLE with accountant sign-off.
    const sssEeDecimal = minorToDecimal(sssEeMinor, currencyCode);
    const phEeDecimal = minorToDecimal(phEeMinor, currencyCode);
    const pagIbigEeDecimal = minorToDecimal(pagIbigEeMinor, currencyCode);
    const taxableDecimal = Math.max(
      0,
      grossDecimal - sssEeDecimal - phEeDecimal - pagIbigEeDecimal,
    );
    const semiMonthlyScale = factor / 0.5;
    const semiMonthlyTaxable =
      semiMonthlyScale > 0 ? taxableDecimal / semiMonthlyScale : taxableDecimal;

    const warnings: PayrollWarning[] = [];
    const exemptStatuses = new Set(
      rules.birWithholdingSemiMonthly.exemptTaxStatuses.map((s) => s.toUpperCase()),
    );
    let autoTaxSemiMonthly = 0;

    if (
      !exemptStatuses.has(taxStatus.toUpperCase()) &&
      semiMonthlyTaxable > rules.birWithholdingSemiMonthly.exemptThreshold
    ) {
      const bracket = rules.birWithholdingSemiMonthly.brackets.find(
        (b) =>
          semiMonthlyTaxable > b.minExclusive &&
          (b.maxInclusive === null || semiMonthlyTaxable <= b.maxInclusive),
      );
      if (bracket) {
        if (semiMonthlyTaxable < bracket.excessOver) {
          warnings.push({
            code: "KNOWN_QUIRK_APPLIED",
            message:
              "Semi-monthly taxable compensation falls inside the legacy BIR Bracket 2 gap (16,666.01–16,666.99); preserved for oracle parity.",
            details: {
              semiMonthlyTaxable,
              bracketMinExclusive: bracket.minExclusive,
              bracketExcessOver: bracket.excessOver,
            },
          });
        }
        autoTaxSemiMonthly =
          bracket.baseTax + (semiMonthlyTaxable - bracket.excessOver) * bracket.rate;
      }
    }

    const autoTaxMinor = roundNumberToMinor(
      Math.max(0, autoTaxSemiMonthly * semiMonthlyScale),
      currencyCode,
      "HALF_UP_ORACLE",
    );

    const taxIsManual =
      includeWithholdingTax &&
      (mode === "MANUAL" || (mode === "AUTO" && manualWithholdingTaxMinor !== null));
    const taxMinor = !includeWithholdingTax
      ? 0
      : mode === "MANUAL"
        ? (manualWithholdingTaxMinor ?? 0)
        : (manualWithholdingTaxMinor ?? autoTaxMinor);

    const totalEmployeeStatutoryMinor = sumMinor([sssEeMinor, phEeMinor, pagIbigEeMinor, taxMinor]);
    const totalEmployerStatutoryMinor = sumMinor([sssErMinor, phErMinor, pagIbigErMinor]);

    const lines: StatutoryLine[] = [
      {
        componentCode: "SSS_EE",
        label: "SSS Contribution",
        side: "employee_deduction",
        amountMinor: sssEeMinor,
        currencyCode,
        currencyMinorUnit: exponent,
        isManualOverride: sssEeIsManual,
        jurisdiction: this.jurisdictionFor("SSS_EE"),
      },
      {
        componentCode: "SSS_ER",
        label: "SSS Contribution (Employer)",
        side: "employer_contribution",
        amountMinor: sssErMinor,
        currencyCode,
        currencyMinorUnit: exponent,
        isManualOverride: false,
        jurisdiction: this.jurisdictionFor("SSS_ER"),
      },
      {
        componentCode: "PHILHEALTH_EE",
        label: "PhilHealth",
        side: "employee_deduction",
        amountMinor: phEeMinor,
        currencyCode,
        currencyMinorUnit: exponent,
        isManualOverride: phEeIsManual,
        jurisdiction: this.jurisdictionFor("PHILHEALTH_EE"),
      },
      {
        componentCode: "PHILHEALTH_ER",
        label: "PhilHealth (Employer)",
        side: "employer_contribution",
        amountMinor: phErMinor,
        currencyCode,
        currencyMinorUnit: exponent,
        isManualOverride: false,
        jurisdiction: this.jurisdictionFor("PHILHEALTH_ER"),
      },
      {
        componentCode: "PAGIBIG_EE",
        label: "Pag-IBIG Fund",
        side: "employee_deduction",
        amountMinor: pagIbigEeMinor,
        currencyCode,
        currencyMinorUnit: exponent,
        isManualOverride: pagIbigEeIsManual,
        jurisdiction: this.jurisdictionFor("PAGIBIG_EE"),
      },
      {
        componentCode: "PAGIBIG_ER",
        label: "Pag-IBIG Fund (Employer)",
        side: "employer_contribution",
        amountMinor: pagIbigErMinor,
        currencyCode,
        currencyMinorUnit: exponent,
        isManualOverride: false,
        jurisdiction: this.jurisdictionFor("PAGIBIG_ER"),
      },
      {
        componentCode: "BIR_WHT",
        label: "Withholding Tax (BIR)",
        side: "tax",
        amountMinor: taxMinor,
        currencyCode,
        currencyMinorUnit: exponent,
        isManualOverride: taxIsManual,
        jurisdiction: this.jurisdictionFor("BIR_WHT"),
      },
    ];

    const activeTags: string[] = [];
    if (sssEeMinor > 0) activeTags.push("SSS");
    if (phEeMinor > 0) activeTags.push("PhilHealth");
    if (pagIbigEeMinor > 0) activeTags.push("Pag-IBIG");
    if (taxMinor > 0) activeTags.push("W/H Tax");

    return {
      countryCode: this.countryCode,
      rulesetId: ruleset.id,
      rulesetCode: ruleset.code,
      rulesetVersion: ruleset.version,
      currencyCode,
      currencyMinorUnit: exponent,
      mode,
      taxStatus,
      lines,
      totalEmployeeStatutoryMinor,
      totalEmployerStatutoryMinor,
      activeTags,
      warnings,
    };
  }
}

export const phPack = new PHPack();

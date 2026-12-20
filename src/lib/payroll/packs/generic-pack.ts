import { z } from "zod";

import {
  getCurrencyPolicy,
  numberToPlainDecimalString,
  parseDecimalToMinor,
  roundRationalHalfUpToMinor,
  sumMinor,
} from "../money";
import type {
  CountryPayrollPack,
  PayFrequency,
  PayrollWarning,
  StatutoryCalculationInput,
  StatutoryCalculationResult,
  StatutoryComponentSide,
  StatutoryLine,
  StatutoryRulesetRecord,
} from "../types";

export const GENERIC_RULESET_CODE = "GENERIC";
export const GENERIC_RULESET_MAX_COMPONENTS = 50;
export const GENERIC_RULESET_MAX_BRACKETS = 25;
export const GENERIC_RULESET_MAX_BYTES = 65_536;
export const GENERIC_RULES_UNVERIFIED_MESSAGE =
  "Admin-configured rules, not an official statutory table";

export const PAY_FREQUENCY_VALUES = ["monthly", "semi_monthly", "bi_weekly", "weekly"] as const;

const DECIMAL_STRING_RE = /^\d+(?:\.\d{1,10})?$/;
const COMPONENT_CODE_RE = /^[A-Z][A-Z0-9_]{1,47}$/;
const CURRENCY_CODE_RE = /^[A-Z]{3}$/;

interface Rational {
  num: bigint;
  den: bigint;
}

function parseNonNegativeDecimalToRational(raw: string, fieldName: string): Rational {
  const trimmed = raw.trim();
  if (!DECIMAL_STRING_RE.test(trimmed)) {
    throw new RangeError(`Invalid non-negative decimal string for ${fieldName}: "${raw}"`);
  }
  const [intPart = "0", fracPart = ""] = trimmed.split(".");
  const digits = `${intPart}${fracPart}`;
  const num = BigInt(digits || "0");
  const den = 10n ** BigInt(fracPart.length);
  return { num, den };
}

function compareRational(a: Rational, b: Rational): number {
  const left = a.num * b.den;
  const right = b.num * a.den;
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function addRational(a: Rational, b: Rational): Rational {
  if (a.den === b.den) {
    return { num: a.num + b.num, den: a.den };
  }
  return {
    num: a.num * b.den + b.num * a.den,
    den: a.den * b.den,
  };
}

function multiplyRational(a: Rational, b: Rational): Rational {
  return {
    num: a.num * b.num,
    den: a.den * b.den,
  };
}

function subtractRational(a: Rational, b: Rational): Rational {
  if (a.den === b.den) {
    return { num: a.num - b.num, den: a.den };
  }
  return {
    num: a.num * b.den - b.num * a.den,
    den: a.den * b.den,
  };
}

function parseBoundaryDecimalToRational(raw: string | number, fieldName: string): Rational {
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) {
      throw new RangeError(`Non-finite numeric input for ${fieldName}: ${String(raw)}`);
    }
    if (raw < 0) {
      throw new RangeError(`Negative monetary input is not allowed for ${fieldName}: ${raw}`);
    }
    return parseNonNegativeDecimalToRational(numberToPlainDecimalString(raw), fieldName);
  }
  return parseNonNegativeDecimalToRational(raw, fieldName);
}

function getUtf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

function isDecimalBetweenZeroAndOne(value: string): boolean {
  if (!DECIMAL_STRING_RE.test(value.trim())) return false;
  const r = parseNonNegativeDecimalToRational(value, "rate");
  return (
    compareRational(r, { num: 0n, den: 1n }) >= 0 && compareRational(r, { num: 1n, den: 1n }) <= 0
  );
}

const DecimalStringSchema = z
  .string()
  .trim()
  .regex(DECIMAL_STRING_RE, "Must be a non-negative decimal string (up to 10 fractional digits).");

const RateDecimalStringSchema = DecimalStringSchema.refine(
  isDecimalBetweenZeroAndOne,
  "Rate must be a decimal string between 0 and 1 (for example 0.05 for 5%).",
);

export const GenericBracketSchema = z
  .object({
    upTo: DecimalStringSchema.nullable(),
    rate: RateDecimalStringSchema,
    fixed: DecimalStringSchema.optional(),
  })
  .strict();

/**
 * V1 condition scope is strictly limited to `min_base`, `max_base`, and `pay_frequency`.
 * `employment_type` and `tax_status` are deliberately rejected in V1 (reserved for V2).
 */
export const GenericAppliesIfV1Schema = z
  .object({
    min_base: DecimalStringSchema.optional(),
    max_base: DecimalStringSchema.optional(),
    pay_frequency: z.array(z.enum(PAY_FREQUENCY_VALUES)).min(1).max(4).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.min_base !== undefined && val.max_base !== undefined) {
      const minR = parseNonNegativeDecimalToRational(val.min_base, "min_base");
      const maxR = parseNonNegativeDecimalToRational(val.max_base, "max_base");
      if (compareRational(maxR, minR) < 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["max_base"],
          message: "max_base must be greater than or equal to min_base.",
        });
      }
    }
  });

export const GenericComponentSchema = z
  .object({
    code: z
      .string()
      .trim()
      .regex(
        COMPONENT_CODE_RE,
        "Component code must start with A-Z and contain only A-Z, 0-9, or _ (2-48 chars).",
      ),
    label: z.string().trim().min(1, "Component label is required.").max(80),
    side: z.enum(["earning", "employee_deduction", "employer_contribution", "tax"]),
    basis: z.enum(["gross", "basic", "taxable"]),
    method: z.enum(["flat", "percent", "progressive_brackets"]),
    jurisdiction: z.enum(["work", "residency"]).optional().default("work"),
    amount: DecimalStringSchema.optional(),
    rate: RateDecimalStringSchema.optional(),
    brackets: z.array(GenericBracketSchema).min(1).max(GENERIC_RULESET_MAX_BRACKETS).optional(),
    floor: DecimalStringSchema.optional(),
    cap: DecimalStringSchema.optional(),
    reducesTaxableBase: z.boolean().optional(),
    isTaxable: z.boolean().optional(),
    applies_if: GenericAppliesIfV1Schema.optional(),
  })
  .strict()
  .superRefine((comp, ctx) => {
    if (comp.method === "flat") {
      if (comp.amount === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["amount"],
          message: "flat method requires an amount.",
        });
      }
    } else if (comp.method === "percent") {
      if (comp.rate === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["rate"],
          message: "percent method requires a rate between 0 and 1.",
        });
      }
    } else if (comp.method === "progressive_brackets") {
      if (!comp.brackets || comp.brackets.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["brackets"],
          message: "progressive_brackets method requires at least one bracket.",
        });
      } else {
        let prevUpTo: Rational | null = null;
        let seenOpenEnded = false;
        comp.brackets.forEach((b, idx) => {
          if (seenOpenEnded) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ["brackets", idx, "upTo"],
              message: "Only the final bracket may have upTo = null.",
            });
            return;
          }
          if (b.upTo === null) {
            seenOpenEnded = true;
            return;
          }
          const curr = parseNonNegativeDecimalToRational(b.upTo, `brackets[${idx}].upTo`);
          if (prevUpTo !== null && compareRational(curr, prevUpTo) <= 0) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ["brackets", idx, "upTo"],
              message: "Bracket upper bounds must be strictly increasing with no overlaps.",
            });
          }
          prevUpTo = curr;
        });
      }
    }

    if (comp.floor !== undefined && comp.cap !== undefined) {
      const floorR = parseNonNegativeDecimalToRational(comp.floor, "floor");
      const capR = parseNonNegativeDecimalToRational(comp.cap, "cap");
      if (compareRational(capR, floorR) < 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["cap"],
          message: "cap must be greater than or equal to floor.",
        });
      }
    }

    if (comp.side === "earning" && comp.basis === "taxable") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["basis"],
        message: "earning components cannot use taxable basis (circular dependency).",
      });
    }
    if (comp.side === "employee_deduction" && comp.basis === "taxable") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["basis"],
        message: "employee_deduction components cannot use taxable basis (circular dependency).",
      });
    }
    if (comp.reducesTaxableBase !== undefined && comp.side !== "employee_deduction") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["reducesTaxableBase"],
        message: "reducesTaxableBase is only valid on employee_deduction components.",
      });
    }
    if (comp.isTaxable !== undefined && comp.side !== "earning") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["isTaxable"],
        message: "isTaxable is only valid on earning components.",
      });
    }
  });

export const GenericRulesetV1Schema = z
  .object({
    schemaVersion: z.literal(1),
    currencyCode: z
      .string()
      .trim()
      .regex(CURRENCY_CODE_RE, "currencyCode must be a 3-letter uppercase ISO-4217 code."),
    notes: z.string().max(1000).optional(),
    components: z
      .array(GenericComponentSchema)
      .min(1, "At least one rule component is required.")
      .max(GENERIC_RULESET_MAX_COMPONENTS),
  })
  .strict()
  .superRefine((ruleset, ctx) => {
    const seen = new Set<string>();
    ruleset.components.forEach((comp, idx) => {
      if (seen.has(comp.code)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["components", idx, "code"],
          message: `Duplicate component code "${comp.code}".`,
        });
      }
      seen.add(comp.code);
    });
  });

export type GenericBracketV1 = z.infer<typeof GenericBracketSchema>;
export type GenericAppliesIfV1 = z.infer<typeof GenericAppliesIfV1Schema>;
export type GenericComponentV1 = z.infer<typeof GenericComponentSchema>;
export type GenericRulesetV1 = z.infer<typeof GenericRulesetV1Schema>;

/**
 * Validates and parses untrusted `data_json` for a Generic ruleset (including 64 KB cap).
 * Throws loudly on malformed payloads, unknown keys, or invalid bracket sequences.
 */
export function parseGenericRulesetV1(data: unknown): GenericRulesetV1 {
  const serialized = JSON.stringify(data);
  if (serialized === undefined) {
    throw new Error("Generic ruleset data_json must be JSON-serializable.");
  }
  if (getUtf8ByteLength(serialized) > GENERIC_RULESET_MAX_BYTES) {
    throw new Error(
      `Generic ruleset data_json exceeds maximum size of ${GENERIC_RULESET_MAX_BYTES} bytes.`,
    );
  }
  return GenericRulesetV1Schema.parse(data);
}

function matchesAppliesIf(
  appliesIf: GenericAppliesIfV1 | undefined,
  conditionBase: Rational,
  payFrequency?: PayFrequency | null,
): boolean {
  if (!appliesIf) return true;

  if (appliesIf.min_base !== undefined) {
    const minR = parseNonNegativeDecimalToRational(appliesIf.min_base, "applies_if.min_base");
    if (compareRational(conditionBase, minR) < 0) return false;
  }

  if (appliesIf.max_base !== undefined) {
    const maxR = parseNonNegativeDecimalToRational(appliesIf.max_base, "applies_if.max_base");
    if (compareRational(conditionBase, maxR) > 0) return false;
  }

  if (appliesIf.pay_frequency && appliesIf.pay_frequency.length > 0) {
    if (!payFrequency || !appliesIf.pay_frequency.includes(payFrequency)) {
      return false;
    }
  }

  return true;
}

function computeComponentRawMinor(
  comp: GenericComponentV1,
  basis: Rational,
  exponent: number,
): number {
  const scale = 10n ** BigInt(exponent);
  let rawAmount: Rational = { num: 0n, den: 1n };

  if (comp.method === "flat") {
    rawAmount = parseNonNegativeDecimalToRational(comp.amount!, `${comp.code}.amount`);
  } else if (comp.method === "percent") {
    const rateR = parseNonNegativeDecimalToRational(comp.rate!, `${comp.code}.rate`);
    rawAmount = multiplyRational(basis, rateR);
  } else {
    // Progressive marginal brackets: each bracket covers (prevUpTo, upTo].
    // `fixed` (if present) adds a base amount when basis enters the bracket.
    let prevUpTo: Rational = { num: 0n, den: 1n };
    let total: Rational = { num: 0n, den: 1n };

    for (const bracket of comp.brackets!) {
      if (compareRational(basis, prevUpTo) <= 0) break;

      const upper =
        bracket.upTo === null
          ? basis
          : parseNonNegativeDecimalToRational(bracket.upTo, `${comp.code}.brackets.upTo`);
      const sliceTop = compareRational(basis, upper) < 0 ? basis : upper;
      const slice = subtractRational(sliceTop, prevUpTo);

      if (compareRational(slice, { num: 0n, den: 1n }) > 0) {
        const rateR = parseNonNegativeDecimalToRational(bracket.rate, `${comp.code}.brackets.rate`);
        total = addRational(total, multiplyRational(slice, rateR));
        if (bracket.fixed !== undefined) {
          const fixedR = parseNonNegativeDecimalToRational(
            bracket.fixed,
            `${comp.code}.brackets.fixed`,
          );
          total = addRational(total, fixedR);
        }
      }

      if (bracket.upTo === null) break;
      prevUpTo = upper;
    }

    rawAmount = total;
  }

  if (comp.floor !== undefined) {
    const floorR = parseNonNegativeDecimalToRational(comp.floor, `${comp.code}.floor`);
    if (compareRational(rawAmount, floorR) < 0) {
      rawAmount = floorR;
    }
  }

  if (comp.cap !== undefined) {
    const capR = parseNonNegativeDecimalToRational(comp.cap, `${comp.code}.cap`);
    if (compareRational(rawAmount, capR) > 0) {
      rawAmount = capR;
    }
  }

  // Convert rational major currency amount to exact integer minor units via BigInt HALF_UP.
  return roundRationalHalfUpToMinor(rawAmount.num * scale, rawAmount.den);
}

/**
 * Pure declarative evaluator for `GenericRulesetV1`.
 * Uses strictly BigInt rational arithmetic with decimal HALF_UP rounding.
 * Zero floating-point math, zero formula strings, zero `eval`/`Function`.
 */
export function evaluateGenericRulesetV1(
  ruleset: GenericRulesetV1,
  input: StatutoryCalculationInput,
): {
  currencyCode: string;
  currencyMinorUnit: number;
  lines: StatutoryLine[];
  totalEmployeeStatutoryMinor: number;
  totalEmployerStatutoryMinor: number;
  taxableBaseMinor: number;
  warnings: PayrollWarning[];
} {
  const currencyCode = (input.currencyCode || ruleset.currencyCode).trim().toUpperCase();
  const policy = getCurrencyPolicy(currencyCode);
  const scale = 10n ** BigInt(policy.exponent);
  const mode = input.config?.mode ?? "AUTO";
  const componentFlags = input.config?.componentFlags ?? {};
  const manualOverrides = input.config?.manualOverrides ?? {};

  if (mode === "OFF") {
    return {
      currencyCode: policy.currencyCode,
      currencyMinorUnit: policy.exponent,
      lines: [],
      totalEmployeeStatutoryMinor: 0,
      totalEmployerStatutoryMinor: 0,
      taxableBaseMinor: 0,
      warnings: [],
    };
  }

  const grossR = parseBoundaryDecimalToRational(input.periodGrossPay, "periodGrossPay");
  const basicR =
    input.periodBasicPay !== null &&
    input.periodBasicPay !== undefined &&
    input.periodBasicPay !== ""
      ? parseBoundaryDecimalToRational(input.periodBasicPay, "periodBasicPay")
      : grossR;

  const grossMinor = roundRationalHalfUpToMinor(grossR.num * scale, grossR.den);

  const lines: StatutoryLine[] = [];
  let taxableEarningAddMinor = 0n;
  let preTaxDeductionMinor = 0n;

  const resolveAmountMinor = (
    comp: GenericComponentV1,
    basisR: Rational,
  ): { amountMinor: number; isManualOverride: boolean } | null => {
    if (componentFlags[comp.code] === false) {
      return null;
    }
    const override = manualOverrides[comp.code];
    if (mode === "MANUAL" || (override !== undefined && override !== null && override !== "")) {
      const parsed =
        override !== undefined && override !== null && override !== ""
          ? parseDecimalToMinor(override, policy.currencyCode, "HALF_UP")
          : 0;
      if (parsed < 0) {
        throw new RangeError(`Manual override for ${comp.code} cannot be negative.`);
      }
      return { amountMinor: parsed, isManualOverride: true };
    }
    if (!matchesAppliesIf(comp.applies_if, basisR, input.payFrequency)) {
      return null;
    }
    return {
      amountMinor: computeComponentRawMinor(comp, basisR, policy.exponent),
      isManualOverride: false,
    };
  };

  const pushLine = (
    comp: GenericComponentV1,
    resolved: { amountMinor: number; isManualOverride: boolean },
  ) => {
    lines.push({
      componentCode: comp.code,
      label: comp.label,
      side: comp.side as StatutoryComponentSide,
      amountMinor: resolved.amountMinor,
      currencyCode: policy.currencyCode,
      currencyMinorUnit: policy.exponent,
      isManualOverride: resolved.isManualOverride,
      jurisdiction: comp.jurisdiction ?? "work",
      metadata: {
        basis: comp.basis,
        method: comp.method,
        source: "generic_ruleset_v1",
      },
    });
  };

  // Pass 1: Earnings
  for (const comp of ruleset.components) {
    if (comp.side !== "earning") continue;
    const basisR = comp.basis === "basic" ? basicR : grossR;
    const resolved = resolveAmountMinor(comp, basisR);
    if (!resolved) continue;
    pushLine(comp, resolved);
    if (comp.isTaxable !== false) {
      taxableEarningAddMinor += BigInt(resolved.amountMinor);
    }
  }

  // Pass 2: Employee deductions (pre-tax by default)
  for (const comp of ruleset.components) {
    if (comp.side !== "employee_deduction") continue;
    const basisR = comp.basis === "basic" ? basicR : grossR;
    const resolved = resolveAmountMinor(comp, basisR);
    if (!resolved) continue;
    pushLine(comp, resolved);
    if (comp.reducesTaxableBase !== false) {
      preTaxDeductionMinor += BigInt(resolved.amountMinor);
    }
  }

  // Compute exact integer taxable base minor units clamped to >= 0
  const rawTaxableMinor = BigInt(grossMinor) + taxableEarningAddMinor - preTaxDeductionMinor;
  const taxableMinorBig = rawTaxableMinor > 0n ? rawTaxableMinor : 0n;
  const taxableR: Rational = { num: taxableMinorBig, den: scale };

  // Pass 3: Taxes & employer contributions
  for (const comp of ruleset.components) {
    if (comp.side !== "tax" && comp.side !== "employer_contribution") continue;
    const basisR = comp.basis === "taxable" ? taxableR : comp.basis === "basic" ? basicR : grossR;
    const resolved = resolveAmountMinor(comp, basisR);
    if (!resolved) continue;
    pushLine(comp, resolved);
  }

  const totalEmployeeStatutoryMinor = sumMinor(
    lines
      .filter((l) => l.side === "employee_deduction" || l.side === "tax")
      .map((l) => l.amountMinor),
  );
  const totalEmployerStatutoryMinor = sumMinor(
    lines.filter((l) => l.side === "employer_contribution").map((l) => l.amountMinor),
  );

  const warnings: PayrollWarning[] = [
    {
      code: "GENERIC_RULES_UNVERIFIED",
      message: GENERIC_RULES_UNVERIFIED_MESSAGE,
      details: {
        rulesetCode: GENERIC_RULESET_CODE,
        schemaVersion: ruleset.schemaVersion,
      },
    },
  ];

  return {
    currencyCode: policy.currencyCode,
    currencyMinorUnit: policy.exponent,
    lines,
    totalEmployeeStatutoryMinor,
    totalEmployerStatutoryMinor,
    taxableBaseMinor: Number(taxableMinorBig),
    warnings,
  };
}

/**
 * Declarative fallback `CountryPayrollPack` for countries without a built-in pack.
 * NEVER register this pack for a country that already has a dedicated pack (e.g. `PH`).
 */
export class GenericPack implements CountryPayrollPack<GenericRulesetV1> {
  readonly countryCode: string;
  readonly countryName: string;
  readonly label: string;
  readonly rulesetCode = GENERIC_RULESET_CODE;
  readonly currencyCode: string;
  readonly version: string;

  constructor(params: {
    countryCode: string;
    countryName?: string;
    currencyCode: string;
    version?: string;
  }) {
    const normalizedCountry = params.countryCode.trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(normalizedCountry)) {
      throw new RangeError(`Invalid ISO-3166-1 alpha-2 countryCode: "${params.countryCode}"`);
    }
    this.countryCode = normalizedCountry;
    this.countryName = params.countryName?.trim() || `${normalizedCountry} (Custom Rules)`;
    this.label = `${normalizedCountry} Custom`;
    this.currencyCode = getCurrencyPolicy(params.currencyCode).currencyCode;
    this.version = params.version?.trim() || "generic-v1";
  }

  parseRuleset(data: unknown): GenericRulesetV1 {
    return parseGenericRulesetV1(data);
  }

  compute(
    input: StatutoryCalculationInput,
    ruleset: StatutoryRulesetRecord,
  ): StatutoryCalculationResult {
    const parsed = this.parseRuleset(ruleset.data);
    const evaluated = evaluateGenericRulesetV1(parsed, input);
    const mode = input.config?.mode ?? "AUTO";
    const activeTags =
      mode === "OFF"
        ? []
        : [
            "GENERIC_CUSTOM",
            ...evaluated.lines.filter((l) => l.amountMinor > 0).map((l) => l.componentCode),
          ];

    return {
      countryCode: this.countryCode,
      rulesetId: ruleset.id,
      rulesetCode: ruleset.code,
      rulesetVersion: ruleset.version,
      currencyCode: evaluated.currencyCode,
      currencyMinorUnit: evaluated.currencyMinorUnit,
      mode,
      taxStatus: input.config?.taxStatus?.trim() || "Regular",
      lines: evaluated.lines,
      totalEmployeeStatutoryMinor: evaluated.totalEmployeeStatutoryMinor,
      totalEmployerStatutoryMinor: evaluated.totalEmployerStatutoryMinor,
      activeTags,
      warnings: evaluated.warnings,
    };
  }
}

export function createGenericPack(params: {
  countryCode: string;
  countryName?: string;
  currencyCode: string;
  version?: string;
}): GenericPack {
  return new GenericPack(params);
}

/**
 * Pure read-only preview helper used by the admin builder & activation confirmation modal.
 */
export function buildGenericSimulationPreview(params: {
  rulesetData: unknown;
  countryCode: string;
  sampleGrossPay: string;
  sampleBasicPay?: string | null;
  payFrequency?: PayFrequency;
}): {
  currencyCode: string;
  currencyMinorUnit: number;
  lines: StatutoryLine[];
  totalEmployeeStatutoryMinor: number;
  totalEmployerStatutoryMinor: number;
  taxableBaseMinor: number;
  warnings: PayrollWarning[];
} {
  const parsed = parseGenericRulesetV1(params.rulesetData);
  return evaluateGenericRulesetV1(parsed, {
    periodGrossPay: params.sampleGrossPay,
    periodBasicPay: params.sampleBasicPay ?? null,
    payFrequency: params.payFrequency ?? "monthly",
    periodFactor: 1,
    currencyCode: parsed.currencyCode,
    config: { mode: "AUTO" },
  });
}

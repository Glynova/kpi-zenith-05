export type RoundingMode = "HALF_UP" | "HALF_UP_ORACLE";

export interface CurrencyPolicy {
  currencyCode: string;
  exponent: number;
  defaultRoundingMode: RoundingMode;
}

const CURRENCY_POLICIES: Record<string, CurrencyPolicy> = {
  JPY: { currencyCode: "JPY", exponent: 0, defaultRoundingMode: "HALF_UP" },
  KRW: { currencyCode: "KRW", exponent: 0, defaultRoundingMode: "HALF_UP" },
  VND: { currencyCode: "VND", exponent: 0, defaultRoundingMode: "HALF_UP" },
  PHP: { currencyCode: "PHP", exponent: 2, defaultRoundingMode: "HALF_UP" },
  USD: { currencyCode: "USD", exponent: 2, defaultRoundingMode: "HALF_UP" },
  SGD: { currencyCode: "SGD", exponent: 2, defaultRoundingMode: "HALF_UP" },
  EUR: { currencyCode: "EUR", exponent: 2, defaultRoundingMode: "HALF_UP" },
  GBP: { currencyCode: "GBP", exponent: 2, defaultRoundingMode: "HALF_UP" },
  KWD: { currencyCode: "KWD", exponent: 3, defaultRoundingMode: "HALF_UP" },
  BHD: { currencyCode: "BHD", exponent: 3, defaultRoundingMode: "HALF_UP" },
  OMR: { currencyCode: "OMR", exponent: 3, defaultRoundingMode: "HALF_UP" },
};

const DEFAULT_CURRENCY_POLICY: CurrencyPolicy = {
  currencyCode: "USD",
  exponent: 2,
  defaultRoundingMode: "HALF_UP",
};

export function getCurrencyPolicy(currencyCode: string): CurrencyPolicy {
  const code = String(currencyCode || "")
    .trim()
    .toUpperCase();
  const known = CURRENCY_POLICIES[code];
  if (known) return known;
  return {
    ...DEFAULT_CURRENCY_POLICY,
    currencyCode: code || DEFAULT_CURRENCY_POLICY.currencyCode,
  };
}

function assertSafeMinor(value: bigint | number, context: string): number {
  const num = typeof value === "bigint" ? Number(value) : value;
  if (typeof value === "bigint") {
    if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
      throw new RangeError(`Minor-unit overflow in ${context}: ${value.toString()}`);
    }
  }
  if (!Number.isSafeInteger(num)) {
    throw new RangeError(`Unsafe minor-unit integer in ${context}: ${String(value)}`);
  }
  return Object.is(num, -0) ? 0 : num;
}

/**
 * Converts a finite JS number to a normalized base-10 decimal string
 * (expanding scientific notation such as `1e-7` or `1.5e20`).
 */
export function numberToPlainDecimalString(value: number): string {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Expected finite number, received ${String(value)}`);
  }
  if (value === 0) return "0";
  const sign = value < 0 ? "-" : "";
  const raw = Math.abs(value).toString().toLowerCase();
  if (!raw.includes("e")) return `${sign}${raw}`;

  const [mantissa = "0", expPart = "0"] = raw.split("e");
  const exp = Number.parseInt(expPart, 10);
  const dotIdx = mantissa.indexOf(".");
  const digits = dotIdx >= 0 ? mantissa.replace(".", "") : mantissa;
  const fracLen = dotIdx >= 0 ? mantissa.length - dotIdx - 1 : 0;
  const shifted = exp - fracLen;

  if (shifted >= 0) {
    return `${sign}${digits}${"0".repeat(shifted)}`;
  }
  const splitIdx = digits.length + shifted;
  if (splitIdx <= 0) {
    return `${sign}0.${"0".repeat(-splitIdx)}${digits}`;
  }
  return `${sign}${digits.slice(0, splitIdx)}.${digits.slice(splitIdx)}`;
}

/**
 * Exact BigInt HALF_UP rounding (ties away from zero) for a rational number
 * `numerator / denominator`.
 */
export function roundRationalHalfUpToMinor(numerator: bigint, denominator: bigint): number {
  if (denominator === 0n) {
    throw new RangeError("Division by zero in roundRationalHalfUpToMinor");
  }
  const negative = numerator < 0n !== denominator < 0n;
  const absNum = numerator < 0n ? -numerator : numerator;
  const absDen = denominator < 0n ? -denominator : denominator;

  const quotient = absNum / absDen;
  const remainder = absNum % absDen;
  const rounded = remainder * 2n >= absDen ? quotient + 1n : quotient;
  return assertSafeMinor(negative ? -rounded : rounded, "roundRationalHalfUpToMinor");
}

/**
 * Parses a decimal string (e.g. `"16666.50"`, `"1.005"`) or number into integer
 * minor units for the given currency **without** `x * 100` float multiplication.
 */
export function parseDecimalToMinor(
  raw: string | number,
  currencyCode: string,
  mode?: RoundingMode,
): number {
  const policy = getCurrencyPolicy(currencyCode);
  const roundingMode = mode ?? policy.defaultRoundingMode;

  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return 0;
    if (roundingMode === "HALF_UP_ORACLE") {
      return roundNumberToMinor(raw, currencyCode, "HALF_UP_ORACLE");
    }
    return parseDecimalToMinor(numberToPlainDecimalString(raw), currencyCode, "HALF_UP");
  }

  const trimmed = raw.trim();
  if (!trimmed) return 0;
  if (!/^[+-]?\d+(\.\d+)?$/.test(trimmed)) {
    throw new RangeError(`Invalid decimal monetary string: "${raw}"`);
  }

  if (roundingMode === "HALF_UP_ORACLE") {
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) return 0;
    return roundNumberToMinor(parsed, currencyCode, "HALF_UP_ORACLE");
  }

  const negative = trimmed.startsWith("-");
  const unsigned = trimmed.replace(/^[+-]/, "");
  const [intPart = "0", fracPart = ""] = unsigned.split(".");
  const allDigits = `${intPart}${fracPart}`;
  const scalePower = fracPart.length;
  const targetExp = policy.exponent;

  if (targetExp >= scalePower) {
    const padded = `${allDigits}${"0".repeat(targetExp - scalePower)}`;
    const value = BigInt(padded || "0");
    return assertSafeMinor(negative ? -value : value, "parseDecimalToMinor");
  }

  const numerator = BigInt(allDigits || "0");
  const denominator = 10n ** BigInt(scalePower - targetExp);
  return roundRationalHalfUpToMinor(negative ? -numerator : numerator, denominator);
}

/**
 * Rounds an intermediate floating-point value to integer minor units under the
 * requested policy:
 * - `HALF_UP_ORACLE`: reproduces legacy `Math.round((v + Number.EPSILON) * 10**exp)`
 *   exactly for PHPack centavo parity.
 * - `HALF_UP`: converts via plain decimal string and applies exact BigInt half-up.
 */
export function roundNumberToMinor(
  value: number,
  currencyCode: string,
  mode?: RoundingMode,
): number {
  const policy = getCurrencyPolicy(currencyCode);
  const roundingMode = mode ?? policy.defaultRoundingMode;
  if (!Number.isFinite(value) || value === 0) return 0;

  if (roundingMode === "HALF_UP_ORACLE") {
    const scale = 10 ** policy.exponent;
    // Matches legacy src/lib/payroll-statutory.ts roundCents():
    //   Math.round((value + Number.EPSILON) * 100) / 100
    const rounded = Math.round((value + Number.EPSILON) * scale);
    return assertSafeMinor(rounded, "roundNumberToMinor(HALF_UP_ORACLE)");
  }

  return parseDecimalToMinor(numberToPlainDecimalString(value), currencyCode, "HALF_UP");
}

/**
 * Formats integer minor units as a plain decimal string (e.g. `1434380` -> `"14343.80"`).
 */
export function minorToDecimalString(amountMinor: number, currencyCode: string): string {
  const safe = assertSafeMinor(amountMinor, "minorToDecimalString");
  const policy = getCurrencyPolicy(currencyCode);
  if (policy.exponent === 0) return String(safe);

  const negative = safe < 0;
  const digits = String(Math.abs(safe)).padStart(policy.exponent + 1, "0");
  const intPart = digits.slice(0, digits.length - policy.exponent);
  const fracPart = digits.slice(digits.length - policy.exponent);
  return `${negative ? "-" : ""}${intPart}.${fracPart}`;
}

/**
 * Converts integer minor units back to a boundary JS number via decimal string parsing.
 */
export function minorToDecimal(amountMinor: number, currencyCode: string): number {
  return Number(minorToDecimalString(amountMinor, currencyCode));
}

/**
 * Sums pre-rounded integer minor-unit components safely.
 */
export function sumMinor(values: readonly number[]): number {
  let total = 0n;
  for (const v of values) {
    total += BigInt(assertSafeMinor(v, "sumMinor"));
  }
  return assertSafeMinor(total, "sumMinor");
}

export interface OracleVsDecimalDiff {
  input: string;
  currencyCode: string;
  oracleMinor: number;
  decimalMinor: number;
  differs: boolean;
}

/**
 * Diagnostic helper comparing legacy `HALF_UP_ORACLE` against exact decimal `HALF_UP`
 * for a decimal string input (e.g. `"2.675"`).
 */
export function compareOracleVsDecimal(
  decimalInput: string,
  currencyCode = "PHP",
): OracleVsDecimalDiff {
  const oracleMinor = parseDecimalToMinor(decimalInput, currencyCode, "HALF_UP_ORACLE");
  const decimalMinor = parseDecimalToMinor(decimalInput, currencyCode, "HALF_UP");
  return {
    input: decimalInput,
    currencyCode: getCurrencyPolicy(currencyCode).currencyCode,
    oracleMinor,
    decimalMinor,
    differs: oracleMinor !== decimalMinor,
  };
}

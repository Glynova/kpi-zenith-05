/**
 * Zero-dependency exact decimal arithmetic engine backed by JavaScript BigInt.
 *
 * Every financial calculation (rate multiplication, tax-inclusive extraction,
 * compound tax, multi-component splitting, rounding, and return aggregation)
 * operates purely on exact decimal strings and BigInt values — never JS floats.
 */

export type DecimalRoundingMode = "HALF_UP" | "HALF_EVEN" | "DOWN" | "UP";

export type DecimalInput = Decimal | string | bigint;

/** Internal immutable representation: value = coeff * 10^(-scale), scale >= 0 */
export class Decimal {
  readonly coeff: bigint;
  readonly scale: number;

  private constructor(coeff: bigint, scale: number) {
    if (!Number.isInteger(scale) || scale < 0) {
      throw new RangeError(`Invalid decimal scale: ${scale}`);
    }
    this.coeff = coeff === 0n ? 0n : coeff;
    this.scale = coeff === 0n ? 0 : scale;
  }

  static readonly ZERO = new Decimal(0n, 0);
  static readonly ONE = new Decimal(1n, 0);
  static readonly HUNDRED = new Decimal(100n, 0);

  static from(input: DecimalInput): Decimal {
    if (input instanceof Decimal) return input;
    if (typeof input === "bigint") return new Decimal(input, 0);
    return Decimal.parse(input);
  }

  /**
   * Parses a base-10 decimal string (e.g. "100.00", "-9.975", "1e-4").
   * Intentionally rejects `number` at the type level to forbid accidental float entry.
   */
  static parse(raw: string): Decimal {
    if (typeof raw !== "string") {
      throw new TypeError(`Decimal.parse expects a string, received ${typeof raw}`);
    }
    const trimmed = raw.trim();
    if (!trimmed) {
      throw new RangeError("Cannot parse empty string as Decimal");
    }
    const match = trimmed.match(/^([+-]?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/);
    if (!match) {
      throw new RangeError(`Invalid decimal string: "${raw}"`);
    }
    const [, signStr = "", intPart = "0", fracPart = "", expStr] = match;
    const negative = signStr === "-";
    const digits = `${intPart}${fracPart}`;
    let scale = fracPart.length;

    if (expStr !== undefined) {
      const exp = Number.parseInt(expStr, 10);
      if (!Number.isSafeInteger(exp)) {
        throw new RangeError(`Invalid exponent in decimal string: "${raw}"`);
      }
      if (exp >= 0) {
        if (exp <= scale) {
          scale -= exp;
        } else {
          const pad = exp - scale;
          const scaledCoeff = BigInt(`${digits}${"0".repeat(pad)}`);
          return new Decimal(negative ? -scaledCoeff : scaledCoeff, 0);
        }
      } else {
        scale += -exp;
      }
    }

    const coeff = BigInt(digits || "0");
    return new Decimal(negative ? -coeff : coeff, scale);
  }

  /** Normalizes a finite boundary JS number ONLY for legacy adapters. */
  static fromNumberBoundary(value: number): Decimal {
    if (!Number.isFinite(value)) {
      throw new RangeError(`Expected finite number, received ${String(value)}`);
    }
    if (value === 0) return Decimal.ZERO;
    return Decimal.parse(value.toString());
  }

  /** Creates a Decimal from integer minor units (e.g. 12345, 2 -> 123.45). */
  static fromMinor(minor: bigint | number, decimals = 2): Decimal {
    if (typeof minor === "number" && !Number.isSafeInteger(minor)) {
      throw new RangeError(`Minor unit must be a safe integer: ${minor}`);
    }
    return new Decimal(BigInt(minor), decimals);
  }

  isZero(): boolean {
    return this.coeff === 0n;
  }

  isNegative(): boolean {
    return this.coeff < 0n;
  }

  isPositive(): boolean {
    return this.coeff > 0n;
  }

  abs(): Decimal {
    return this.coeff < 0n ? new Decimal(-this.coeff, this.scale) : this;
  }

  negate(): Decimal {
    return this.coeff === 0n ? Decimal.ZERO : new Decimal(-this.coeff, this.scale);
  }

  private static align(a: Decimal, b: Decimal): [bigint, bigint, number] {
    const scale = Math.max(a.scale, b.scale);
    const ca = a.scale === scale ? a.coeff : a.coeff * 10n ** BigInt(scale - a.scale);
    const cb = b.scale === scale ? b.coeff : b.coeff * 10n ** BigInt(scale - b.scale);
    return [ca, cb, scale];
  }

  cmp(other: DecimalInput): -1 | 0 | 1 {
    const [a, b] = Decimal.align(this, Decimal.from(other));
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  }

  eq(other: DecimalInput): boolean {
    return this.cmp(other) === 0;
  }

  gt(other: DecimalInput): boolean {
    return this.cmp(other) === 1;
  }

  gte(other: DecimalInput): boolean {
    return this.cmp(other) >= 0;
  }

  lt(other: DecimalInput): boolean {
    return this.cmp(other) === -1;
  }

  lte(other: DecimalInput): boolean {
    return this.cmp(other) <= 0;
  }

  add(other: DecimalInput): Decimal {
    const [a, b, scale] = Decimal.align(this, Decimal.from(other));
    return new Decimal(a + b, scale);
  }

  sub(other: DecimalInput): Decimal {
    const [a, b, scale] = Decimal.align(this, Decimal.from(other));
    return new Decimal(a - b, scale);
  }

  mul(other: DecimalInput): Decimal {
    const b = Decimal.from(other);
    return new Decimal(this.coeff * b.coeff, this.scale + b.scale);
  }

  /**
   * Divides `this` by `other` to `precision` fractional decimal places using
   * exact BigInt rational division and the specified rounding mode.
   */
  div(other: DecimalInput, precision = 12, rounding: DecimalRoundingMode = "HALF_UP"): Decimal {
    const divisor = Decimal.from(other);
    if (divisor.coeff === 0n) {
      throw new RangeError("Division by zero in Decimal.div");
    }
    if (this.coeff === 0n) return Decimal.ZERO;
    if (!Number.isInteger(precision) || precision < 0) {
      throw new RangeError(`Invalid division precision: ${precision}`);
    }

    const negative = this.coeff < 0n !== divisor.coeff < 0n;
    const absA = this.coeff < 0n ? -this.coeff : this.coeff;
    const absB = divisor.coeff < 0n ? -divisor.coeff : divisor.coeff;

    // (absA / 10^a.scale) / (absB / 10^b.scale) * 10^precision
    const shift = precision + divisor.scale - this.scale;
    const numerator = shift >= 0 ? absA * 10n ** BigInt(shift) : absA;
    const denominator = shift >= 0 ? absB : absB * 10n ** BigInt(-shift);

    const rounded = divideBigIntRounded(numerator, denominator, rounding);
    return new Decimal(negative ? -rounded : rounded, precision);
  }

  /**
   * Rounds to `decimals` fractional digits with the chosen rounding mode.
   */
  round(decimals: number, mode: DecimalRoundingMode = "HALF_UP"): Decimal {
    if (!Number.isInteger(decimals) || decimals < 0) {
      throw new RangeError(`Invalid rounding decimals: ${decimals}`);
    }
    if (this.coeff === 0n) return new Decimal(0n, 0);
    if (this.scale <= decimals) {
      return new Decimal(this.coeff * 10n ** BigInt(decimals - this.scale), decimals);
    }
    const negative = this.coeff < 0n;
    const absCoeff = negative ? -this.coeff : this.coeff;
    const factor = 10n ** BigInt(this.scale - decimals);
    const rounded = divideBigIntRounded(absCoeff, factor, mode);
    return new Decimal(negative ? -rounded : rounded, decimals);
  }

  /** Formats with exact `decimals` fractional digits (PostgreSQL NUMERIC-ready). */
  toFixed(decimals: number, mode: DecimalRoundingMode = "HALF_UP"): string {
    const rounded = this.round(decimals, mode);
    const negative = rounded.coeff < 0n;
    const absStr = (negative ? -rounded.coeff : rounded.coeff).toString();
    if (decimals === 0) return `${negative ? "-" : ""}${absStr}`;
    const padded = absStr.padStart(decimals + 1, "0");
    const intPart = padded.slice(0, padded.length - decimals);
    const fracPart = padded.slice(padded.length - decimals);
    return `${negative ? "-" : ""}${intPart}.${fracPart}`;
  }

  /** Normalized plain decimal string without trailing fractional zeros. */
  toString(): string {
    if (this.coeff === 0n) return "0";
    const negative = this.coeff < 0n;
    const absStr = (negative ? -this.coeff : this.coeff).toString();
    if (this.scale === 0) return `${negative ? "-" : ""}${absStr}`;
    const padded = absStr.padStart(this.scale + 1, "0");
    const intPart = padded.slice(0, padded.length - this.scale);
    const fracPart = padded.slice(padded.length - this.scale).replace(/0+$/, "");
    return fracPart
      ? `${negative ? "-" : ""}${intPart}.${fracPart}`
      : `${negative ? "-" : ""}${intPart}`;
  }

  /** Converts to exact integer minor units at `decimals` precision. */
  toMinor(decimals = 2, mode: DecimalRoundingMode = "HALF_UP"): bigint {
    return this.round(decimals, mode).coeff;
  }

  /** Boundary conversion to JS number (for display charts / legacy interop only). */
  toNumberUnsafe(): number {
    return Number(this.toString());
  }
}

/** Exact positive BigInt quotient rounded per DecimalRoundingMode. */
function divideBigIntRounded(absNum: bigint, absDen: bigint, mode: DecimalRoundingMode): bigint {
  const quotient = absNum / absDen;
  const remainder = absNum % absDen;
  if (remainder === 0n) return quotient;

  switch (mode) {
    case "DOWN":
      return quotient;
    case "UP":
      return quotient + 1n;
    case "HALF_UP":
      return remainder * 2n >= absDen ? quotient + 1n : quotient;
    case "HALF_EVEN": {
      const doubled = remainder * 2n;
      if (doubled > absDen) return quotient + 1n;
      if (doubled < absDen) return quotient;
      return quotient % 2n === 0n ? quotient : quotient + 1n;
    }
  }
}

/** Shorthand constructor. */
export function dec(input: DecimalInput): Decimal {
  return Decimal.from(input);
}

/** Exact sum of zero or more Decimal values. */
export function sumDecimals(values: readonly DecimalInput[]): Decimal {
  let acc = Decimal.ZERO;
  for (const v of values) acc = acc.add(v);
  return acc;
}

/** Exact percentage calculation: base * (ratePercent / 100), rounded at `decimals`. */
export function percentOf(
  base: DecimalInput,
  ratePercent: DecimalInput,
  decimals = 2,
  mode: DecimalRoundingMode = "HALF_UP",
): Decimal {
  return dec(base)
    .mul(ratePercent)
    .div(Decimal.HUNDRED, decimals + 8, mode)
    .round(decimals, mode);
}

/**
 * Exact tax extraction from a tax-inclusive gross amount:
 *   tax = gross - gross / (1 + combinedRatePercent / 100)
 * Computed using rational BigInt arithmetic so e.g. AU 10% (`gross / 11`) has zero float error.
 */
export function extractInclusiveTax(
  grossInclusive: DecimalInput,
  combinedRatePercent: DecimalInput,
  decimals = 2,
  mode: DecimalRoundingMode = "HALF_UP",
): { net: Decimal; tax: Decimal; gross: Decimal } {
  const gross = dec(grossInclusive).round(decimals, mode);
  const rate = dec(combinedRatePercent);
  if (rate.isZero()) {
    return { net: gross, tax: Decimal.ZERO.round(decimals, mode), gross };
  }
  const divisor = Decimal.ONE.add(rate.div(Decimal.HUNDRED, 12, mode));
  const net = gross.div(divisor, decimals + 8, mode).round(decimals, mode);
  const tax = gross.sub(net).round(decimals, mode);
  return { net, tax, gross };
}

/** Currency minor-unit exponents for supported global GST/VAT/SST currencies. */
const CURRENCY_EXPONENTS: Record<string, number> = {
  AUD: 2,
  BDT: 2,
  CAD: 2,
  EUR: 2,
  GBP: 2,
  INR: 2,
  JPY: 0,
  KRW: 0,
  MYR: 2,
  NZD: 2,
  PHP: 2,
  PKR: 2,
  SAR: 2,
  SGD: 2,
  USD: 2,
  AED: 2,
  KWD: 3,
  BHD: 3,
  OMR: 3,
};

export function getCurrencyMinorUnits(currencyCode: string): number {
  const key = currencyCode.trim().toUpperCase();
  return CURRENCY_EXPONENTS[key] ?? 2;
}

/** Formats an exact decimal string with currency symbol without converting to float. */
export function formatExactDecimalMoney(
  amount: DecimalInput,
  currencyCode: string,
  symbol?: string,
  mode: DecimalRoundingMode = "HALF_UP",
): string {
  const decimals = getCurrencyMinorUnits(currencyCode);
  const d = dec(amount).round(decimals, mode);
  const negative = d.isNegative();
  const absFixed = d.abs().toFixed(decimals, mode);
  const [intPart = "0", fracPart] = absFixed.split(".");
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const formatted = fracPart !== undefined ? `${grouped}.${fracPart}` : grouped;
  const prefix = symbol ? `${symbol}` : `${currencyCode.toUpperCase()} `;
  return `${negative ? "-" : ""}${prefix}${formatted}`;
}

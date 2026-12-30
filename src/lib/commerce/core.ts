import type {
  AccountingMinorUnitSnapshot,
  CommerceProvider,
  DecimalMoney,
  ExchangeRateDecimal,
  ExternalDecimalSnapshot,
  MinorUnitMoney,
  ExternalOrder,
  ExternalOrderStatus,
  ListingMapping,
  SyncJobKind,
} from "./types";

const ORDER_TRANSITIONS: Record<ExternalOrderStatus, readonly ExternalOrderStatus[]> = {
  received: [
    "awaiting_mapping",
    "pending_payment",
    "cancelled",
    "payment_failed",
    "expired",
    "failed_reconciliation",
  ],
  awaiting_mapping: [
    "pending_payment",
    "cancelled",
    "payment_failed",
    "expired",
    "failed_reconciliation",
  ],
  pending_payment: [
    "payment_confirmed",
    "cancelled",
    "payment_failed",
    "expired",
    "failed_reconciliation",
  ],
  payment_confirmed: ["processing", "failed_reconciliation"],
  processing: ["completed", "fulfilled", "refund_pending", "failed_reconciliation"],
  completed: ["fulfilled", "refund_pending", "partially_refunded", "refunded"],
  fulfilled: ["refund_pending", "partially_refunded", "refunded"],
  cancelled: [],
  payment_failed: [],
  expired: [],
  refund_pending: [
    "completed",
    "fulfilled",
    "partially_refunded",
    "refunded",
    "failed_reconciliation",
  ],
  partially_refunded: ["refund_pending", "partially_refunded", "refunded"],
  refunded: [],
  failed_reconciliation: [
    "awaiting_mapping",
    "pending_payment",
    "payment_confirmed",
    "cancelled",
    "payment_failed",
    "expired",
  ],
};

export function canTransitionExternalOrder(
  from: ExternalOrderStatus,
  to: ExternalOrderStatus,
): boolean {
  return ORDER_TRANSITIONS[from].includes(to);
}

export function webhookDedupeKey(provider: CommerceProvider, providerEventId: string): string {
  if (!providerEventId.trim()) throw new Error("Webhook event id is required");
  return `${provider}:${providerEventId.trim()}`;
}

export function syncJobKey(kind: SyncJobKind, connectionId: string, subject: string): string {
  if (!connectionId || !subject) throw new Error("Job key needs connection and subject");
  return `${kind}:${connectionId}:${subject}`;
}

export type OrderResolution =
  | { status: "held_unmapped"; unmapped: string[] }
  | {
      status: "ready";
      lines: { productId: string; variantId: string | null; quantity: number; unitPrice: number }[];
    };

/** Unmapped or paused listings hold the whole order; no sale and no stock change. */
export function resolveOrderLines(
  order: ExternalOrder,
  mappings: ListingMapping[],
): OrderResolution {
  const byVariant = new Map(
    mappings
      .filter((m) => m.connectionId === order.connectionId)
      .map((m) => [m.externalVariantId, m]),
  );
  const unmapped: string[] = [];
  const lines = [];
  for (const line of order.lines) {
    const m = byVariant.get(line.externalVariantId);
    if (!m || m.status !== "mapped" || !m.productId) {
      unmapped.push(line.externalVariantId);
      continue;
    }
    if (!(line.quantity > 0)) throw new Error("Order line quantity must be positive");
    lines.push({
      productId: m.productId,
      variantId: m.variantId,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
    });
  }
  if (unmapped.length || lines.length === 0) return { status: "held_unmapped", unmapped };
  return { status: "ready", lines };
}

/** Quantity published to a channel: balance − active reservations − buffer, capped, never negative. */
export function publishableQty(
  balance: number,
  reserved: number,
  buffer: number,
  maxPublish: number | null,
): number {
  const q = Math.max(0, Math.floor(balance - reserved - buffer));
  return maxPublish == null ? q : Math.min(q, maxPublish);
}

/** A parent item cannot stand in for stock when it has active sellable variants. */
export function listingTargetIsValid(
  hasActiveVariants: boolean,
  variantId: string | null,
): boolean {
  return !hasActiveVariants || Boolean(variantId?.trim());
}

export function canReserveQty(
  onHand: number,
  activeReservations: number,
  buffer: number,
  requested: number,
): boolean {
  return (
    [onHand, activeReservations, buffer, requested].every(Number.isFinite) &&
    onHand >= 0 &&
    activeReservations >= 0 &&
    buffer >= 0 &&
    requested > 0 &&
    requested <= Math.max(onHand - activeReservations - buffer, 0)
  );
}

export function nextRetryDelaySeconds(attempts: number): number {
  return Math.min(3600, 30 * 2 ** Math.max(0, attempts));
}

export function isWebhookIdentityValid(input: {
  providerEventId: string;
  eventType: string;
  providerAccountId: string;
  expectedProviderAccountId: string;
  allowedEventTypes: readonly string[];
}): boolean {
  const eventId = input.providerEventId.trim();
  const eventType = input.eventType.trim();
  const accountId = input.providerAccountId.trim();
  return (
    eventId.length > 0 &&
    eventType.length > 0 &&
    accountId.length > 0 &&
    accountId === input.expectedProviderAccountId.trim() &&
    input.allowedEventTypes.includes(eventType)
  );
}

/** @deprecated Legacy number-based compatibility API; use ExchangeRateDecimal. */
export interface ExchangeRateSnapshot {
  source: string;
  rate: number;
  observedAt: string;
}

/** @deprecated Legacy number-based compatibility API; use ExternalDecimalSnapshot. */
export interface ExternalMonetarySnapshot {
  currency: string;
  subtotal: number;
  discount: number;
  discountType?: "amount" | "percent";
  shipping: number;
  tax: number;
  total: number;
}

/** @deprecated Legacy number-based compatibility API; use AccountingMinorUnitSnapshot. */
export interface AccountingMonetarySnapshot {
  currency: string;
  subtotal: number;
  discount: number;
  shipping: number;
  tax: number;
  total: number;
}

function decimalParts(value: number): { integer: bigint; fraction: bigint; scale: number } {
  if (!Number.isFinite(value)) throw new Error("Monetary amount must be finite");
  const text = value.toString().toLowerCase();
  if (text.includes("e")) {
    const [coefficient, exponentText] = text.split("e");
    const exponent = Number(exponentText);
    const [whole, fraction = ""] = coefficient.split(".");
    const digits = `${whole}${fraction}`;
    const decimalPosition = whole.length + exponent;
    if (decimalPosition <= 0) {
      return {
        integer: 0n,
        fraction: BigInt(`0${"0".repeat(-decimalPosition)}${digits}`),
        scale: 0,
      };
    }
    const left = digits.slice(0, decimalPosition);
    const right = digits.slice(decimalPosition);
    return {
      integer: BigInt(left || "0"),
      fraction: right ? BigInt(right) : 0n,
      scale: right.length,
    };
  }
  const [whole, fraction = ""] = text.split(".");
  return {
    integer: BigInt(whole),
    fraction: fraction ? BigInt(fraction) : 0n,
    scale: fraction.length,
  };
}

function decimalNumberToMinor(value: number, currency: string): bigint {
  const minorUnits = minorUnitsForCurrency(currency);
  const { integer, fraction, scale } = decimalParts(value);
  const sign = integer < 0n ? -1n : 1n;
  const absoluteInteger = integer < 0n ? -integer : integer;
  const sourceUnits = absoluteInteger * 10n ** BigInt(scale) + fraction;
  const targetScale = 10n ** BigInt(minorUnits);
  const sourceScale = 10n ** BigInt(scale);
  const numerator = sourceUnits * targetScale;
  const quotient = numerator / sourceScale;
  const remainder = numerator % sourceScale;
  const rounded = remainder * 2n >= sourceScale ? quotient + 1n : quotient;
  return sign * rounded;
}

function legacyDecimalMultiplyAndQuantize(amount: number, rate: number, currency: string): number {
  const amountParts = decimalParts(amount);
  const rateParts = decimalParts(rate);
  const amountNegative = amountParts.integer < 0n;
  const rateNegative = rateParts.integer < 0n;
  const amountInteger = amountNegative ? -amountParts.integer : amountParts.integer;
  const rateInteger = rateNegative ? -rateParts.integer : rateParts.integer;
  const amountUnits = amountInteger * 10n ** BigInt(amountParts.scale) + amountParts.fraction;
  const rateUnits = rateInteger * 10n ** BigInt(rateParts.scale) + rateParts.fraction;
  const product = amountUnits * rateUnits;
  const sourceScale = 10n ** BigInt(amountParts.scale) * 10n ** BigInt(rateParts.scale);
  const minorUnits = minorUnitsForCurrency(currency);
  const scaled = product * 10n ** BigInt(minorUnits);
  const quotient = scaled / sourceScale;
  const remainder = scaled % sourceScale;
  const rounded = remainder * 2n >= sourceScale ? quotient + 1n : quotient;
  const signed = amountNegative !== rateNegative ? -rounded : rounded;
  return Number(signed) / 10 ** minorUnits;
}

/** @deprecated Number-based compatibility helper; use the strict decimal API for commerce. */
export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) throw new Error("Monetary amount must be finite");
  const minor = decimalNumberToMinor(value, "USD");
  return Number(minor) / 100;
}

/** @deprecated Number-based compatibility API; it is not the authoritative commerce boundary. */
export function convertExternalMonetarySnapshot(
  provider: ExternalMonetarySnapshot,
  baseCurrency: string,
  exchangeRate: ExchangeRateSnapshot,
): AccountingMonetarySnapshot {
  if (!provider.currency.trim() || !baseCurrency.trim()) throw new Error("Currencies are required");
  if (!exchangeRate.source.trim() || !exchangeRate.observedAt.trim()) {
    throw new Error("Exchange-rate source and observation time are required");
  }
  if (!(exchangeRate.rate > 0) || !Number.isFinite(exchangeRate.rate)) {
    throw new Error("Exchange rate must be positive and finite");
  }
  const amounts = [
    provider.subtotal,
    provider.discount,
    provider.shipping,
    provider.tax,
    provider.total,
  ];
  if (amounts.some((amount) => !Number.isFinite(amount) || amount < 0)) {
    throw new Error("Provider monetary amounts must be non-negative and finite");
  }
  if (
    provider.currency.trim().toUpperCase() === baseCurrency.trim().toUpperCase() &&
    exchangeRate.rate !== 1
  ) {
    throw new Error("A same-currency transaction must use exchange rate 1");
  }
  const convert = (amount: number) =>
    legacyDecimalMultiplyAndQuantize(amount, exchangeRate.rate, baseCurrency);
  const sourceDiscount = calculateSourceCurrencyDiscount({
    subtotal: provider.subtotal,
    discount: provider.discount,
    discountType: provider.discountType ?? "amount",
    currency: provider.currency,
  });
  return {
    currency: baseCurrency.trim().toUpperCase(),
    subtotal: convert(provider.subtotal),
    discount: convert(sourceDiscount),
    shipping: convert(provider.shipping),
    tax: convert(provider.tax),
    total: convert(provider.total),
  };
}

/** @deprecated Number-based compatibility API; use reconcileMinorUnitSnapshots for strict amounts. */
export function reconcileExternalTotals(
  provider: AccountingMonetarySnapshot,
  erp: AccountingMonetarySnapshot,
  tolerance = 0.01,
): boolean {
  if (!Number.isFinite(tolerance) || tolerance < 0)
    throw new Error("Reconciliation tolerance is invalid");
  if (provider.currency.toUpperCase() !== erp.currency.toUpperCase()) return false;
  const toleranceMinor = decimalNumberToMinor(tolerance, provider.currency);
  const fields: (keyof Omit<AccountingMonetarySnapshot, "currency">)[] = [
    "subtotal",
    "discount",
    "shipping",
    "tax",
    "total",
  ];
  return fields.every((field) => {
    const providerMinor = decimalNumberToMinor(provider[field], provider.currency);
    const erpMinor = decimalNumberToMinor(erp[field], erp.currency);
    const difference = providerMinor - erpMinor;
    const absolute = difference < 0n ? -difference : difference;
    return absolute <= toleranceMinor;
  });
}

export const CURRENCY_MINOR_UNITS: Readonly<Record<string, number>> = Object.freeze({
  JPY: 0,
  KRW: 0,
  PHP: 2,
  USD: 2,
  EUR: 2,
  KWD: 3,
  BHD: 3,
  OMR: 3,
});

export function minorUnitsForCurrency(currency: string): number {
  const normalized = currency.trim().toUpperCase();
  if (!normalized) throw new Error("Currency is required");
  if (!Object.prototype.hasOwnProperty.call(CURRENCY_MINOR_UNITS, normalized)) {
    throw new Error(`Unsupported commerce currency: ${normalized}`);
  }
  return CURRENCY_MINOR_UNITS[normalized];
}

/** @deprecated Number-based compatibility helper; use decimalStringToMinorUnitString. */
export function quantizeCurrencyAmount(value: number, currency: string): number {
  if (!Number.isFinite(value)) throw new Error("Monetary amount must be finite");
  const minor = decimalNumberToMinor(value, currency);
  const scale = 10 ** minorUnitsForCurrency(currency);
  return Number(minor) / scale;
}

export const STRICT_MONEY_MAX_INTEGER_DIGITS = 12;
export const STRICT_EXCHANGE_RATE_MAX_INTEGER_DIGITS = 12;
export const STRICT_EXCHANGE_RATE_MAX_FRACTION_DIGITS = 12;

const STRICT_MAX_INTEGER_PART = 10n ** BigInt(STRICT_MONEY_MAX_INTEGER_DIGITS) - 1n;

function assertStrictCurrency(currency: string): string {
  const normalized = currency.trim().toUpperCase();
  minorUnitsForCurrency(normalized);
  return normalized;
}

function maxMinorUnits(currency: string): bigint {
  const scale = 10n ** BigInt(minorUnitsForCurrency(currency));
  return STRICT_MAX_INTEGER_PART * scale + scale - 1n;
}

function assertSupportedMinorUnits(value: bigint, currency: string): bigint {
  if (value < 0n) throw new Error("Monetary amount must be non-negative");
  if (value > maxMinorUnits(currency)) {
    throw new Error(
      `Monetary amount exceeds the supported ${STRICT_MONEY_MAX_INTEGER_DIGITS}-integer-digit limit`,
    );
  }
  return value;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function assertExactKeys(
  value: Record<string, unknown>,
  keys: readonly string[],
  label: string,
): void {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) {
    throw new Error(`${label} has an unsupported payload shape`);
  }
}

function parseUnsignedDecimal(
  value: unknown,
  label: string,
  maxIntegerDigits: number,
  maxFractionDigits: number,
): { whole: bigint; fraction: bigint; fractionDigits: number; text: string } {
  if (typeof value !== "string" || value.length > maxIntegerDigits + maxFractionDigits + 2) {
    throw new Error(`${label} must be a bounded decimal string`);
  }
  const match = /^(0|[1-9]\d*)(?:\.(\d+))?$/.exec(value);
  if (!match) throw new Error(`${label} must be a non-negative decimal string`);
  const wholeText = match[1]!;
  const fractionText = match[2] ?? "";
  if (wholeText.length > maxIntegerDigits || fractionText.length > maxFractionDigits) {
    throw new Error(`${label} exceeds the supported precision`);
  }
  return {
    whole: BigInt(wholeText),
    fraction: fractionText ? BigInt(fractionText) : 0n,
    fractionDigits: fractionText.length,
    text: value,
  };
}

function decimalStringToMinorUnits(decimal: string, currency: string): bigint {
  const normalizedCurrency = assertStrictCurrency(currency);
  const scale = minorUnitsForCurrency(normalizedCurrency);
  const parsed = parseUnsignedDecimal(
    decimal,
    "Monetary amount",
    STRICT_MONEY_MAX_INTEGER_DIGITS,
    scale,
  );
  const fractionText = decimal.split(".")[1] ?? "";
  const paddedFraction = fractionText.padEnd(scale, "0");
  const minor =
    parsed.whole * 10n ** BigInt(scale) + (paddedFraction ? BigInt(paddedFraction) : 0n);
  return assertSupportedMinorUnits(minor, normalizedCurrency);
}

export function decimalStringToMinorUnitString(decimal: string, currency: string): string {
  return decimalStringToMinorUnits(decimal, currency).toString();
}

function minorUnitsToDecimalString(minorUnits: bigint, currency: string): string {
  const normalizedCurrency = assertStrictCurrency(currency);
  const validated = assertSupportedMinorUnits(minorUnits, normalizedCurrency);
  const digits = minorUnitsForCurrency(normalizedCurrency);
  if (digits === 0) return validated.toString();
  const scale = 10n ** BigInt(digits);
  const whole = validated / scale;
  const fraction = (validated % scale).toString().padStart(digits, "0");
  return `${whole}.${fraction}`;
}

export function minorUnitStringToDecimalString(minorUnits: string, currency: string): string {
  if (
    typeof minorUnits !== "string" ||
    !/^(0|[1-9]\d*)$/.test(minorUnits) ||
    minorUnits.length > STRICT_MONEY_MAX_INTEGER_DIGITS + 3
  ) {
    throw new Error("Minor-unit value must be a bounded non-negative integer string");
  }
  const normalizedCurrency = assertStrictCurrency(currency);
  return minorUnitsToDecimalString(BigInt(minorUnits), normalizedCurrency);
}

export function createDecimalMoney(decimal: string, currency: string): DecimalMoney {
  const normalizedCurrency = assertStrictCurrency(currency);
  const minor = decimalStringToMinorUnits(decimal, normalizedCurrency);
  return {
    currency: normalizedCurrency,
    decimal: minorUnitsToDecimalString(minor, normalizedCurrency),
  };
}

export function createMinorUnitMoney(decimal: string, currency: string): MinorUnitMoney {
  const normalizedCurrency = assertStrictCurrency(currency);
  const minorUnits = decimalStringToMinorUnits(decimal, normalizedCurrency);
  return { currency: normalizedCurrency, minorUnits: minorUnits.toString() };
}

function readDecimalMoney(value: unknown): { currency: string; decimal: string } {
  if (!isPlainRecord(value)) throw new Error("Decimal money has an unsupported payload shape");
  assertExactKeys(value, ["currency", "decimal"], "Decimal money");
  if (typeof value.currency !== "string")
    throw new Error("Decimal money currency must be a string");
  const currency = assertStrictCurrency(value.currency);
  if (typeof value.decimal !== "string")
    throw new Error("Decimal money value must be a decimal string");
  return { currency, decimal: value.decimal };
}

export function parseDecimalMoney(value: unknown): DecimalMoney {
  const money = readDecimalMoney(value);
  return createDecimalMoney(money.decimal, money.currency);
}

export function parseMinorUnitMoney(value: unknown): MinorUnitMoney {
  if (!isPlainRecord(value)) throw new Error("Minor-unit money has an unsupported payload shape");
  assertExactKeys(value, ["currency", "minorUnits"], "Minor-unit money");
  if (typeof value.currency !== "string" || typeof value.minorUnits !== "string") {
    throw new Error("Minor-unit money currency and value must be strings");
  }
  const currency = assertStrictCurrency(value.currency);
  if (
    !/^(0|[1-9]\d*)$/.test(value.minorUnits) ||
    value.minorUnits.length > STRICT_MONEY_MAX_INTEGER_DIGITS + 3
  ) {
    throw new Error("Minor-unit value must be a bounded non-negative integer string");
  }
  const minorUnits = assertSupportedMinorUnits(BigInt(value.minorUnits), currency);
  return { currency, minorUnits: minorUnits.toString() };
}

function parsePercentage(value: unknown): { units: bigint; scale: bigint } {
  const parsed = parseUnsignedDecimal(value, "Percentage discount", 3, 12);
  const fractionText = parsed.text.split(".")[1] ?? "";
  const scale = 10n ** BigInt(fractionText.length);
  const units = parsed.whole * scale + parsed.fraction;
  if (units > 100n * scale) throw new Error("Percentage discount cannot exceed 100");
  return { units, scale };
}

export function parseExternalDecimalSnapshot(value: unknown): ExternalDecimalSnapshot {
  if (!isPlainRecord(value))
    throw new Error("External financial snapshot has an unsupported payload shape");
  assertExactKeys(
    value,
    ["currency", "subtotal", "discount", "discountType", "shipping", "tax", "total"],
    "External financial snapshot",
  );
  if (typeof value.currency !== "string") throw new Error("Snapshot currency must be a string");
  const currency = assertStrictCurrency(value.currency);
  if (value.discountType !== "amount" && value.discountType !== "percent") {
    throw new Error("Unsupported discount type");
  }
  const parseAmount = (field: string): DecimalMoney => {
    const money = parseDecimalMoney(value[field]);
    if (money.currency !== currency)
      throw new Error("Snapshot monetary values must use the provider currency");
    return money;
  };
  const discountInput = readDecimalMoney(value.discount);
  if (discountInput.currency !== currency) {
    throw new Error("Snapshot monetary values must use the provider currency");
  }
  let discount: DecimalMoney;
  if (value.discountType === "percent") {
    parsePercentage(discountInput.decimal);
    discount = discountInput;
  } else {
    discount = createDecimalMoney(discountInput.decimal, currency);
  }
  return {
    currency,
    subtotal: parseAmount("subtotal"),
    discount,
    discountType: value.discountType,
    shipping: parseAmount("shipping"),
    tax: parseAmount("tax"),
    total: parseAmount("total"),
  };
}

export function convertExternalDecimalSnapshot(
  input: ExternalDecimalSnapshot,
  baseCurrency: string,
  exchangeRate: ExchangeRateDecimal,
): AccountingMinorUnitSnapshot {
  const provider = parseExternalDecimalSnapshot(input);
  const providerCurrency = provider.currency;
  const accountingCurrency = assertStrictCurrency(baseCurrency);
  if (
    !exchangeRate ||
    typeof exchangeRate.source !== "string" ||
    typeof exchangeRate.observedAt !== "string" ||
    !exchangeRate.source.trim() ||
    !exchangeRate.observedAt.trim()
  ) {
    throw new Error("Exchange-rate source and observation time are required");
  }
  const rate = parseUnsignedDecimal(
    exchangeRate.rate,
    "Exchange rate",
    STRICT_EXCHANGE_RATE_MAX_INTEGER_DIGITS,
    STRICT_EXCHANGE_RATE_MAX_FRACTION_DIGITS,
  );
  const rateScale = 10n ** BigInt(rate.fractionDigits);
  const rateUnits = rate.whole * rateScale + rate.fraction;
  if (rateUnits <= 0n) throw new Error("Exchange rate must be positive");
  if (providerCurrency === accountingCurrency && rateUnits !== rateScale) {
    throw new Error("Same-currency external orders require exchange rate exactly 1");
  }

  const subtotal = decimalStringToMinorUnits(provider.subtotal.decimal, providerCurrency);
  const shipping = decimalStringToMinorUnits(provider.shipping.decimal, providerCurrency);
  const tax = decimalStringToMinorUnits(provider.tax.decimal, providerCurrency);
  const total = decimalStringToMinorUnits(provider.total.decimal, providerCurrency);

  let discount: bigint;
  if (provider.discountType === "percent") {
    const percentage = parsePercentage(provider.discount.decimal);
    const numerator = subtotal * percentage.units;
    const denominator = 100n * percentage.scale;
    const quotient = numerator / denominator;
    const remainder = numerator % denominator;
    discount = remainder * 2n >= denominator ? quotient + 1n : quotient;
  } else {
    discount = decimalStringToMinorUnits(provider.discount.decimal, providerCurrency);
    if (discount > subtotal) {
      throw new Error("Fixed discount cannot exceed the source-currency subtotal");
    }
  }

  const convert = (sourceMinor: bigint): bigint => {
    const providerScale = 10n ** BigInt(minorUnitsForCurrency(providerCurrency));
    const accountingScale = 10n ** BigInt(minorUnitsForCurrency(accountingCurrency));
    const sourceValue = sourceMinor * rateUnits * accountingScale;
    const denominator = providerScale * rateScale;
    const quotient = sourceValue / denominator;
    const remainder = sourceValue % denominator;
    const rounded = remainder * 2n >= denominator ? quotient + 1n : quotient;
    return assertSupportedMinorUnits(rounded, accountingCurrency);
  };

  return {
    currency: accountingCurrency,
    subtotal: { currency: accountingCurrency, minorUnits: convert(subtotal).toString() },
    discount: { currency: accountingCurrency, minorUnits: convert(discount).toString() },
    shipping: { currency: accountingCurrency, minorUnits: convert(shipping).toString() },
    tax: { currency: accountingCurrency, minorUnits: convert(tax).toString() },
    total: { currency: accountingCurrency, minorUnits: convert(total).toString() },
  };
}

export function reconcileMinorUnitSnapshots(
  provider: AccountingMinorUnitSnapshot,
  erp: AccountingMinorUnitSnapshot,
  tolerance?: MinorUnitMoney,
): boolean {
  const providerCurrency = assertStrictCurrency(provider.currency);
  const erpCurrency = assertStrictCurrency(erp.currency);
  if (providerCurrency !== erpCurrency) return false;
  const currency = providerCurrency;
  const toleranceMoney =
    tolerance === undefined ? { currency, minorUnits: "1" } : parseMinorUnitMoney(tolerance);
  if (toleranceMoney.currency !== currency) {
    throw new Error("Reconciliation tolerance currency must match the snapshots");
  }
  const toleranceMinor = BigInt(toleranceMoney.minorUnits);
  const fields: (keyof Omit<AccountingMinorUnitSnapshot, "currency">)[] = [
    "subtotal",
    "discount",
    "shipping",
    "tax",
    "total",
  ];
  return fields.every((field) => {
    const providerMoney = parseMinorUnitMoney(provider[field]);
    const erpMoney = parseMinorUnitMoney(erp[field]);
    if (providerMoney.currency !== currency || erpMoney.currency !== currency) {
      throw new Error("Snapshot monetary values must use the snapshot currency");
    }
    const difference = BigInt(providerMoney.minorUnits) - BigInt(erpMoney.minorUnits);
    return (difference < 0n ? -difference : difference) <= toleranceMinor;
  });
}

/** @deprecated Number-based compatibility API; use convertExternalDecimalSnapshot. */
export function calculateSourceCurrencyDiscount(input: {
  subtotal: number;
  discount: number;
  discountType: "amount" | "percent";
  currency: string;
}): number {
  const currency = input.currency.trim().toUpperCase();
  minorUnitsForCurrency(currency);
  if (!Number.isFinite(input.discount) || input.discount < 0) {
    throw new Error("Discount must be non-negative");
  }
  if (input.discountType === "percent") {
    if (input.discount > 100) throw new Error("Percentage discount cannot exceed 100");
    const percentage = decimalParts(input.discount);
    const percentageUnits =
      percentage.integer * 10n ** BigInt(percentage.scale) + percentage.fraction;
    const percentScale = 10n ** BigInt(percentage.scale);
    const subtotalMinor = decimalNumberToMinor(input.subtotal, currency);
    const numerator = subtotalMinor * percentageUnits;
    const denominator = 100n * percentScale;
    const discountMinor = numerator / denominator;
    const remainder = numerator % denominator;
    const rounded = remainder * 2n >= denominator ? discountMinor + 1n : discountMinor;
    return Number(rounded) / 10 ** minorUnitsForCurrency(currency);
  }
  const fixed = quantizeCurrencyAmount(input.discount, currency);
  const subtotal = quantizeCurrencyAmount(input.subtotal, currency);
  const fixedMinor = decimalNumberToMinor(fixed, currency);
  const subtotalMinor = decimalNumberToMinor(subtotal, currency);
  if (fixedMinor > subtotalMinor) {
    throw new Error("Fixed discount cannot exceed the source-currency subtotal");
  }
  return fixed;
}

export function isWebhookVerificationFresh(
  verifiedAt: string,
  now: string,
  maxAgeSeconds = 900,
  clockSkewSeconds = 300,
): boolean {
  const verified = Date.parse(verifiedAt);
  const current = Date.parse(now);
  if (!Number.isFinite(verified) || !Number.isFinite(current)) return false;
  const ageSeconds = (current - verified) / 1000;
  return ageSeconds >= -clockSkewSeconds && ageSeconds <= maxAgeSeconds + clockSkewSeconds;
}

export const COMMERCE_HANDLER_EVENT_TYPES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    ingest_order: ["order.created", "orders/create"],
    confirm_payment: ["payment.confirmed", "order.paid", "payment.succeeded"],
    confirm_cod: ["cod.collection_confirmed"],
    update_fulfillment: ["fulfillment.updated", "order.fulfilled"],
    cancel_order: ["order.cancelled", "payment.cancelled", "order.expired"],
    record_refund: ["refund.posted", "refund.completed", "payment.refunded"],
  });

export function isCommerceEventAllowed(handler: string, topic: string): boolean {
  const normalized = topic.trim().toLowerCase();
  return (COMMERCE_HANDLER_EVENT_TYPES[handler] ?? []).some(
    (allowed) => allowed.toLowerCase() === normalized,
  );
}

export interface ExternalReservationLine {
  lineId: string;
  businessId: string;
  orderId: string;
  productId: string;
  variantId: string | null;
  warehouseId: string;
  quantity: number;
  tracked: boolean;
}

export interface ActiveReservation {
  lineId: string;
  businessId: string;
  orderId: string;
  productId: string;
  variantId: string | null;
  warehouseId: string;
  quantity: number;
  status: "active" | "released";
}

export function validateExactReservationSet(
  lines: readonly ExternalReservationLine[],
  reservations: readonly ActiveReservation[],
): { valid: boolean; missing: string[]; extraneous: string[]; mismatched: string[] } {
  const active = reservations.filter((reservation) => reservation.status === "active");
  const expected = lines.filter((line) => line.tracked);
  const missing: string[] = [];
  const mismatched: string[] = [];
  for (const line of expected) {
    const matches = active.filter((reservation) => reservation.lineId === line.lineId);
    if (matches.length === 0) missing.push(line.lineId);
    else if (matches.length !== 1) mismatched.push(line.lineId);
    else {
      const reservation = matches[0];
      if (
        reservation.businessId !== line.businessId ||
        reservation.orderId !== line.orderId ||
        reservation.productId !== line.productId ||
        reservation.variantId !== line.variantId ||
        reservation.warehouseId !== line.warehouseId ||
        reservation.quantity !== line.quantity
      )
        mismatched.push(line.lineId);
    }
  }
  const expectedIds = new Set(expected.map((line) => line.lineId));
  const extraneous = active
    .filter((reservation) => !expectedIds.has(reservation.lineId))
    .map((reservation) => reservation.lineId);
  return {
    valid: missing.length === 0 && mismatched.length === 0 && extraneous.length === 0,
    missing,
    extraneous,
    mismatched,
  };
}

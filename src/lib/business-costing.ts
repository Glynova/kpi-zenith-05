import { csvCell } from "@/lib/csv";
import { getAllCurrencyOptions, getCurrencySymbol } from "@/lib/locale-catalog";

export type CostingCurrency = string;
export type CostingPresetKey = "retail" | "cafe" | "dropship" | "services";
export type PricingMode = "margin" | "price";
export type TaxMode = "inclusive" | "exclusive" | "non_vat";

export type CurrencySpec = {
  code: CostingCurrency;
  name: string;
  symbol: string;
  label: string;
  locale?: string;
  /** Approximate multiplier relative to USD used strictly to seed practical preset defaults. */
  presetScale: number;
};

export const POPULAR_COSTING_CURRENCY_CODES: readonly string[] = [
  "USD",
  "PHP",
  "SGD",
  "EUR",
  "GBP",
  "AUD",
  "CAD",
  "JPY",
  "INR",
  "MYR",
  "IDR",
  "AED",
] as const;

/** Approximate starter scales relative to USD so preset numbers look natural in common currencies. */
const PRESET_SCALE_BY_CURRENCY: Record<string, number> = {
  USD: 1,
  PHP: 58,
  SGD: 1.35,
  EUR: 0.92,
  GBP: 0.79,
  AUD: 1.54,
  CAD: 1.39,
  NZD: 1.68,
  HKD: 7.8,
  TWD: 32,
  JPY: 152,
  KRW: 1380,
  CNY: 7.25,
  INR: 84,
  THB: 34,
  VND: 25000,
  MYR: 4.4,
  IDR: 15800,
  AED: 3.67,
  SAR: 3.75,
  QAR: 3.64,
  BHD: 0.38,
  KWD: 0.31,
  OMR: 0.38,
  CHF: 0.88,
  SEK: 10.6,
  NOK: 10.9,
  DKK: 6.9,
  PLN: 4.0,
  BRL: 5.8,
  MXN: 20,
  ZAR: 18,
  NGN: 1650,
  KES: 130,
  PKR: 278,
  BDT: 120,
  LKR: 295,
  TRY: 34,
  ILS: 3.7,
  EGP: 49,
  COP: 4300,
  CLP: 960,
  ARS: 1000,
  PEN: 3.75,
  UAH: 41,
  CZK: 23.5,
  HUF: 375,
  RON: 4.6,
};

const fractionDigitsCache = new Map<string, number>();

export function getCostingCurrencySymbol(currency: string): string {
  return getCurrencySymbol(resolveSupportedCostingCurrency(currency));
}

export function getCurrencyFractionDigits(currency: string): number {
  const code = resolveSupportedCostingCurrency(currency);
  const cached = fractionDigitsCache.get(code);
  if (cached !== undefined) return cached;
  let digits = 2;
  try {
    const resolved = new Intl.NumberFormat("en", {
      style: "currency",
      currency: code,
    }).resolvedOptions().maximumFractionDigits;
    if (typeof resolved === "number" && Number.isFinite(resolved)) {
      digits = resolved;
    }
  } catch {
    digits = 2;
  }
  fractionDigitsCache.set(code, digits);
  return digits;
}

export function getCostingCurrencyScale(currency: string): number {
  const code = resolveSupportedCostingCurrency(currency);
  return PRESET_SCALE_BY_CURRENCY[code] ?? 1;
}

export const COSTING_CURRENCIES: readonly CurrencySpec[] = POPULAR_COSTING_CURRENCY_CODES.map(
  (code) => {
    const symbol = getCurrencySymbol(code);
    return {
      code,
      name: code,
      symbol,
      label: symbol === code ? code : `${code} (${symbol})`,
      presetScale: PRESET_SCALE_BY_CURRENCY[code] ?? 1,
    };
  },
);

export const CURRENCY_BY_CODE = new Map<CostingCurrency, CurrencySpec>(
  COSTING_CURRENCIES.map((c) => [c.code, c]),
);

let knownIsoCurrencySet: Set<string> | null = null;

function getKnownIsoCurrencySet(): Set<string> {
  if (knownIsoCurrencySet) return knownIsoCurrencySet;
  knownIsoCurrencySet = new Set(getAllCurrencyOptions().map((c) => c.code.toUpperCase()));
  return knownIsoCurrencySet;
}

export function resolveSupportedCostingCurrency(raw?: string | null): CostingCurrency {
  const upper = (raw ?? "").trim().toUpperCase();
  if (!upper) return "USD";
  if (getKnownIsoCurrencySet().has(upper)) {
    return upper;
  }
  if (/^[A-Z]{3}$/.test(upper)) {
    return upper;
  }
  return "USD";
}

export function formatCostingMoney(
  amount: number,
  currency: CostingCurrency,
  opts?: { decimals?: number },
): string {
  const code = resolveSupportedCostingCurrency(currency);
  const safe = Number.isFinite(amount) ? amount : 0;
  const decimals = opts?.decimals ?? getCurrencyFractionDigits(code);
  try {
    return new Intl.NumberFormat("en", {
      style: "currency",
      currency: code,
      currencyDisplay: "narrowSymbol",
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(safe);
  } catch {
    const symbol = getCurrencySymbol(code);
    const num = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(safe);
    return symbol === code ? `${code} ${num}` : `${symbol}${num}`;
  }
}

export type BusinessCostingInput = {
  currency: CostingCurrency;
  preset: CostingPresetKey;
  pricingMode: PricingMode;
  targetMarginPct: number;
  directSellingPrice: number;
  unitCost: number;
  packagingCost: number;
  laborCost: number;
  shippingCost: number;
  wastagePct: number;
  returnsPct: number;
  discountPct: number;
  paymentFeePct: number;
  marketingCostPerOrder: number;
  taxMode: TaxMode;
  taxRatePct: number;
  ordersPerMonth: number;
  operatingDaysPerMonth: number;
  overheadRent: number;
  overheadUtilities: number;
  overheadSalaries: number;
  overheadSoftwareOther: number;
  marketplaceCommissionPct: number;
  marketplaceExtraFeePct: number;
  marketplaceSubsidyPerOrder: number;
};

export type CostingChannelSummary = {
  id: "pos" | "marketplace";
  label: string;
  stickerPrice: number;
  customerPrice: number;
  netRevenue: number;
  taxAmount: number;
  feePctTotal: number;
  feeAmount: number;
  subsidyAmount: number;
  returnDrag: number;
  totalUnitCost: number;
  profitPerUnit: number;
  netMarginPct: number;
  markupPct: number;
  monthlyProfit: number;
};

export type CostingStackSegment = {
  key: "direct" | "fulfillment" | "risk_ads" | "fees" | "tax" | "profit";
  label: string;
  color: string;
  amount: number;
  pct: number;
};

export type BusinessCostingResult = {
  infeasibleMargin: boolean;
  isLossPerUnit: boolean;
  effectiveUnitCost: number;
  wastageCost: number;
  fulfillmentPerUnit: number;
  baseVariablePerUnit: number;
  stickerPrice: number;
  discountedPrice: number;
  customerPrice: number;
  netRevenue: number;
  taxAmount: number;
  paymentFeeAmount: number;
  returnDrag: number;
  totalVariableCostPerUnit: number;
  contributionPerUnit: number;
  netMarginPct: number;
  markupPct: number;
  monthlyOverhead: number;
  monthlyRevenue: number;
  monthlyGrossSales: number;
  monthlyVariableCosts: number;
  monthlyContribution: number;
  monthlyNetProfit: number;
  breakEvenUnitsMonth: number | null;
  breakEvenUnitsDay: number | null;
  breakEvenRevenueMonth: number | null;
  posChannel: CostingChannelSummary;
  marketplaceChannel: CostingChannelSummary;
  monthlyChannelDiff: number;
  segments: CostingStackSegment[];
};

export type BusinessPresetSpec = {
  key: CostingPresetKey;
  label: string;
  summary: string;
  baseUsd: Omit<BusinessCostingInput, "currency" | "preset">;
};

export const BUSINESS_COSTING_PRESETS: readonly BusinessPresetSpec[] = [
  {
    key: "retail",
    label: "Retail",
    summary: "Shelf goods, barcode POS & optional online listings",
    baseUsd: {
      pricingMode: "margin",
      targetMarginPct: 32,
      directSellingPrice: 35,
      unitCost: 16,
      packagingCost: 0.75,
      laborCost: 0.5,
      shippingCost: 0,
      wastagePct: 1,
      returnsPct: 1.5,
      discountPct: 0,
      paymentFeePct: 2.5,
      marketingCostPerOrder: 0.5,
      taxMode: "inclusive",
      taxRatePct: 12,
      ordersPerMonth: 650,
      operatingDaysPerMonth: 26,
      overheadRent: 1200,
      overheadUtilities: 280,
      overheadSalaries: 2200,
      overheadSoftwareOther: 120,
      marketplaceCommissionPct: 6,
      marketplaceExtraFeePct: 2,
      marketplaceSubsidyPerOrder: 1.5,
    },
  },
  {
    key: "cafe",
    label: "Cafe / F&B",
    summary: "Food cost, cups/packaging, spoilage & dine-in/delivery",
    baseUsd: {
      pricingMode: "margin",
      targetMarginPct: 28,
      directSellingPrice: 6.5,
      unitCost: 1.9,
      packagingCost: 0.45,
      laborCost: 0.75,
      shippingCost: 0,
      wastagePct: 5,
      returnsPct: 0.5,
      discountPct: 0,
      paymentFeePct: 2,
      marketingCostPerOrder: 0.25,
      taxMode: "inclusive",
      taxRatePct: 12,
      ordersPerMonth: 2400,
      operatingDaysPerMonth: 30,
      overheadRent: 1800,
      overheadUtilities: 520,
      overheadSalaries: 3200,
      overheadSoftwareOther: 140,
      marketplaceCommissionPct: 18,
      marketplaceExtraFeePct: 2,
      marketplaceSubsidyPerOrder: 0.35,
    },
  },
  {
    key: "dropship",
    label: "Dropship",
    summary: "Supplier landed cost, shipping, ads & marketplace fees",
    baseUsd: {
      pricingMode: "margin",
      targetMarginPct: 25,
      directSellingPrice: 49,
      unitCost: 18,
      packagingCost: 1,
      laborCost: 0,
      shippingCost: 5,
      wastagePct: 0,
      returnsPct: 4,
      discountPct: 5,
      paymentFeePct: 3,
      marketingCostPerOrder: 6,
      taxMode: "exclusive",
      taxRatePct: 8,
      ordersPerMonth: 500,
      operatingDaysPerMonth: 30,
      overheadRent: 0,
      overheadUtilities: 60,
      overheadSalaries: 900,
      overheadSoftwareOther: 180,
      marketplaceCommissionPct: 7,
      marketplaceExtraFeePct: 2,
      marketplaceSubsidyPerOrder: 2.5,
    },
  },
  {
    key: "services",
    label: "Services",
    summary: "Labor-heavy jobs, supplies, client discounts & invoicing",
    baseUsd: {
      pricingMode: "margin",
      targetMarginPct: 40,
      directSellingPrice: 120,
      unitCost: 12,
      packagingCost: 0,
      laborCost: 38,
      shippingCost: 0,
      wastagePct: 0,
      returnsPct: 1,
      discountPct: 0,
      paymentFeePct: 3,
      marketingCostPerOrder: 4,
      taxMode: "exclusive",
      taxRatePct: 12,
      ordersPerMonth: 120,
      operatingDaysPerMonth: 22,
      overheadRent: 650,
      overheadUtilities: 180,
      overheadSalaries: 1600,
      overheadSoftwareOther: 160,
      marketplaceCommissionPct: 8,
      marketplaceExtraFeePct: 1.5,
      marketplaceSubsidyPerOrder: 0,
    },
  },
] as const;

function roundCurrency(value: number, currency: CostingCurrency): number {
  const code = resolveSupportedCostingCurrency(currency);
  const digits = getCurrencyFractionDigits(code);
  if (digits === 0 || code === "PHP") {
    return Math.round(value);
  }
  const factor = Math.pow(10, digits);
  return Math.round(value * factor) / factor;
}

export function buildPresetInput(
  presetKey: CostingPresetKey,
  currency: CostingCurrency,
): BusinessCostingInput {
  const preset =
    BUSINESS_COSTING_PRESETS.find((p) => p.key === presetKey) ?? BUSINESS_COSTING_PRESETS[0];
  const resolvedCurrency = resolveSupportedCostingCurrency(currency);
  const s = getCostingCurrencyScale(resolvedCurrency);
  const b = preset.baseUsd;
  return {
    currency: resolvedCurrency,
    preset: preset.key,
    pricingMode: b.pricingMode,
    targetMarginPct: b.targetMarginPct,
    directSellingPrice: roundCurrency(b.directSellingPrice * s, currency),
    unitCost: roundCurrency(b.unitCost * s, currency),
    packagingCost: roundCurrency(b.packagingCost * s, currency),
    laborCost: roundCurrency(b.laborCost * s, currency),
    shippingCost: roundCurrency(b.shippingCost * s, currency),
    wastagePct: b.wastagePct,
    returnsPct: b.returnsPct,
    discountPct: b.discountPct,
    paymentFeePct: b.paymentFeePct,
    marketingCostPerOrder: roundCurrency(b.marketingCostPerOrder * s, currency),
    taxMode: b.taxMode,
    taxRatePct: b.taxRatePct,
    ordersPerMonth: b.ordersPerMonth,
    operatingDaysPerMonth: b.operatingDaysPerMonth,
    overheadRent: roundCurrency(b.overheadRent * s, currency),
    overheadUtilities: roundCurrency(b.overheadUtilities * s, currency),
    overheadSalaries: roundCurrency(b.overheadSalaries * s, currency),
    overheadSoftwareOther: roundCurrency(b.overheadSoftwareOther * s, currency),
    marketplaceCommissionPct: b.marketplaceCommissionPct,
    marketplaceExtraFeePct: b.marketplaceExtraFeePct,
    marketplaceSubsidyPerOrder: roundCurrency(b.marketplaceSubsidyPerOrder * s, currency),
  };
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));

function evaluateChannel(params: {
  id: "pos" | "marketplace";
  label: string;
  stickerPrice: number;
  taxMode: TaxMode;
  taxRate: number;
  discountRate: number;
  feeRate: number;
  returnRate: number;
  baseVariableBeforeSubsidy: number;
  subsidyAmount: number;
  ordersPerMonth: number;
}): CostingChannelSummary {
  const stickerPrice = Math.max(0, params.stickerPrice);
  const discountedPrice = stickerPrice * (1 - params.discountRate);
  let netRevenue = discountedPrice;
  let taxAmount = 0;
  let customerPrice = discountedPrice;

  if (params.taxMode === "inclusive" && params.taxRate > 0) {
    customerPrice = discountedPrice;
    netRevenue = discountedPrice / (1 + params.taxRate);
    taxAmount = customerPrice - netRevenue;
  } else if (params.taxMode === "exclusive" && params.taxRate > 0) {
    netRevenue = discountedPrice;
    taxAmount = discountedPrice * params.taxRate;
    customerPrice = netRevenue + taxAmount;
  }

  const feeAmount = customerPrice * params.feeRate;
  const returnDrag = netRevenue * params.returnRate;
  const baseWithSubsidy = params.baseVariableBeforeSubsidy + params.subsidyAmount;
  const totalUnitCost = baseWithSubsidy + feeAmount + returnDrag;
  const profitPerUnit = netRevenue - totalUnitCost;
  const netMarginPct = netRevenue > 0 ? (profitPerUnit / netRevenue) * 100 : 0;
  const markupPct =
    baseWithSubsidy > 0 ? ((netRevenue - baseWithSubsidy) / baseWithSubsidy) * 100 : 0;

  return {
    id: params.id,
    label: params.label,
    stickerPrice,
    customerPrice,
    netRevenue,
    taxAmount,
    feePctTotal: params.feeRate * 100,
    feeAmount,
    subsidyAmount: params.subsidyAmount,
    returnDrag,
    totalUnitCost,
    profitPerUnit,
    netMarginPct,
    markupPct,
    monthlyProfit: profitPerUnit * params.ordersPerMonth,
  };
}

export function calculateBusinessCosting(input: BusinessCostingInput): BusinessCostingResult {
  const unitCost = Math.max(0, input.unitCost);
  const packagingCost = Math.max(0, input.packagingCost);
  const laborCost = Math.max(0, input.laborCost);
  const shippingCost = Math.max(0, input.shippingCost);
  const marketingCostPerOrder = Math.max(0, input.marketingCostPerOrder);

  const wastageRate = clamp(input.wastagePct, 0, 60) / 100;
  const returnRate = clamp(input.returnsPct, 0, 50) / 100;
  const discountRate = clamp(input.discountPct, 0, 75) / 100;
  const paymentFeeRate = clamp(input.paymentFeePct, 0, 45) / 100;
  const marketplaceCommissionRate = clamp(input.marketplaceCommissionPct, 0, 45) / 100;
  const marketplaceExtraFeeRate = clamp(input.marketplaceExtraFeePct, 0, 25) / 100;
  const marketplaceSubsidy = Math.max(0, input.marketplaceSubsidyPerOrder);
  const targetMarginRate =
    Math.max(0, Number.isFinite(input.targetMarginPct) ? input.targetMarginPct : 0) / 100;

  const taxRate = input.taxMode === "non_vat" ? 0 : clamp(input.taxRatePct, 0, 40) / 100;
  const ordersPerMonth = Math.max(0, Math.round(input.ordersPerMonth));
  const operatingDaysPerMonth = Math.max(1, Math.min(31, Math.round(input.operatingDaysPerMonth)));

  const monthlyOverhead =
    Math.max(0, input.overheadRent) +
    Math.max(0, input.overheadUtilities) +
    Math.max(0, input.overheadSalaries) +
    Math.max(0, input.overheadSoftwareOther);

  // Yield-adjusted cost: losing w% of stock means purchasing 1/(1-w) per sold unit.
  const effectiveUnitCost = wastageRate > 0 ? unitCost / (1 - wastageRate) : unitCost;
  const wastageCost = effectiveUnitCost - unitCost;
  const fulfillmentPerUnit = packagingCost + laborCost + shippingCost;
  const baseVariablePerUnit = effectiveUnitCost + fulfillmentPerUnit + marketingCostPerOrder;

  // Tax multiplier on net revenue to get checkout total charged to card/e-wallet fees.
  // For non_vat, taxRate is already 0. For both inclusive and exclusive, customerPrice = netRevenue * (1 + taxRate).
  const checkoutMultiplier = 1 + taxRate;

  let infeasibleMargin = false;
  let stickerPrice = 0;

  if (input.pricingMode === "margin") {
    const rawDenom = 1 - checkoutMultiplier * paymentFeeRate - returnRate - targetMarginRate;
    if (rawDenom <= 0.0001) {
      infeasibleMargin = true;
    }
    const safeDenom = Math.max(0.0001, rawDenom);
    const requiredNetRevenue = baseVariablePerUnit / safeDenom;
    const discountedPrice =
      input.taxMode === "inclusive" ? requiredNetRevenue * (1 + taxRate) : requiredNetRevenue;
    stickerPrice = discountRate < 1 ? discountedPrice / (1 - discountRate) : discountedPrice;
  } else {
    stickerPrice = Math.max(0, input.directSellingPrice);
  }

  const posChannel = evaluateChannel({
    id: "pos",
    label: "Walk-in POS",
    stickerPrice,
    taxMode: input.taxMode,
    taxRate,
    discountRate,
    feeRate: paymentFeeRate,
    returnRate,
    baseVariableBeforeSubsidy: baseVariablePerUnit,
    subsidyAmount: 0,
    ordersPerMonth,
  });

  const marketplaceFeeRate = Math.min(
    0.85,
    paymentFeeRate + marketplaceCommissionRate + marketplaceExtraFeeRate,
  );
  const marketplaceChannel = evaluateChannel({
    id: "marketplace",
    label: "Online Marketplace",
    stickerPrice,
    taxMode: input.taxMode,
    taxRate,
    discountRate,
    feeRate: marketplaceFeeRate,
    returnRate,
    baseVariableBeforeSubsidy: baseVariablePerUnit,
    subsidyAmount: marketplaceSubsidy,
    ordersPerMonth,
  });

  const discountedPrice = posChannel.stickerPrice * (1 - discountRate);
  const contributionPerUnit = posChannel.profitPerUnit;
  const isLossPerUnit = contributionPerUnit < -0.005;

  const monthlyRevenue = posChannel.netRevenue * ordersPerMonth;
  const monthlyGrossSales = posChannel.customerPrice * ordersPerMonth;
  const monthlyVariableCosts = posChannel.totalUnitCost * ordersPerMonth;
  const monthlyContribution = contributionPerUnit * ordersPerMonth;
  const monthlyNetProfit = monthlyContribution - monthlyOverhead;

  const breakEvenUnitsMonth =
    contributionPerUnit > 0
      ? monthlyOverhead > 0
        ? Math.ceil(monthlyOverhead / contributionPerUnit)
        : 0
      : null;
  const breakEvenUnitsDay =
    breakEvenUnitsMonth !== null ? Math.ceil(breakEvenUnitsMonth / operatingDaysPerMonth) : null;
  const breakEvenRevenueMonth =
    breakEvenUnitsMonth !== null ? breakEvenUnitsMonth * posChannel.netRevenue : null;

  const positiveProfit = Math.max(0, posChannel.profitPerUnit);
  const stackTotal =
    unitCost +
    fulfillmentPerUnit +
    (wastageCost + posChannel.returnDrag + marketingCostPerOrder) +
    posChannel.feeAmount +
    posChannel.taxAmount +
    positiveProfit;
  const divisor = stackTotal > 0 ? stackTotal : 1;

  const segments: CostingStackSegment[] = [
    {
      key: "direct",
      label: "Item cost",
      color: "#1e3a8a",
      amount: unitCost,
      pct: (unitCost / divisor) * 100,
    },
    {
      key: "fulfillment",
      label: "Packing & labor",
      color: "#2563eb",
      amount: fulfillmentPerUnit,
      pct: (fulfillmentPerUnit / divisor) * 100,
    },
    {
      key: "risk_ads",
      label: "Waste & ads",
      color: "#60a5fa",
      amount: wastageCost + posChannel.returnDrag + marketingCostPerOrder,
      pct: ((wastageCost + posChannel.returnDrag + marketingCostPerOrder) / divisor) * 100,
    },
    {
      key: "fees",
      label: "Fees",
      color: "#f59e0b",
      amount: posChannel.feeAmount,
      pct: (posChannel.feeAmount / divisor) * 100,
    },
    {
      key: "tax",
      label: "Tax",
      color: "#64748b",
      amount: posChannel.taxAmount,
      pct: (posChannel.taxAmount / divisor) * 100,
    },
    {
      key: "profit",
      label: "Your profit",
      color: "#10b981",
      amount: positiveProfit,
      pct: (positiveProfit / divisor) * 100,
    },
  ];

  return {
    infeasibleMargin,
    isLossPerUnit,
    effectiveUnitCost,
    wastageCost,
    fulfillmentPerUnit,
    baseVariablePerUnit,
    stickerPrice: posChannel.stickerPrice,
    discountedPrice,
    customerPrice: posChannel.customerPrice,
    netRevenue: posChannel.netRevenue,
    taxAmount: posChannel.taxAmount,
    paymentFeeAmount: posChannel.feeAmount,
    returnDrag: posChannel.returnDrag,
    totalVariableCostPerUnit: posChannel.totalUnitCost,
    contributionPerUnit,
    netMarginPct: posChannel.netMarginPct,
    markupPct: posChannel.markupPct,
    monthlyOverhead,
    monthlyRevenue,
    monthlyGrossSales,
    monthlyVariableCosts,
    monthlyContribution,
    monthlyNetProfit,
    breakEvenUnitsMonth,
    breakEvenUnitsDay,
    breakEvenRevenueMonth,
    posChannel,
    marketplaceChannel,
    monthlyChannelDiff: marketplaceChannel.monthlyProfit - posChannel.monthlyProfit,
    segments,
  };
}

export function formatCostingSummaryReport(
  input: BusinessCostingInput,
  result: BusinessCostingResult,
): string {
  const code = resolveSupportedCostingCurrency(input.currency);
  const fmt = (n: number) => formatCostingMoney(n, code);
  const presetLabel =
    BUSINESS_COSTING_PRESETS.find((p) => p.key === input.preset)?.label ?? input.preset;
  const taxLabel =
    input.taxMode === "non_vat"
      ? "No tax"
      : `${input.taxRatePct}% (${input.taxMode === "inclusive" ? "Tax included" : "Added at checkout"})`;

  const lines = [
    `Daraven Price & Profit Summary (${presetLabel} · ${code})`,
    `Mode: ${input.pricingMode === "margin" ? `Profit goal (${input.targetMarginPct}%)` : "Your selling price"} · Tax: ${taxLabel}${input.discountPct > 0 ? ` · Discount: ${input.discountPct}%` : ""}`,
    ``,
    `Per Sale (In-store)`,
    `- Your selling price: ${fmt(result.stickerPrice)}`,
    `- Customer pays: ${fmt(result.customerPrice)}`,
    `- What you keep after tax: ${fmt(result.netRevenue)} (Tax: ${fmt(result.taxAmount)})`,
    `- Total cost per sale: ${fmt(result.totalVariableCostPerUnit)} (Item ${fmt(input.unitCost)}, Damaged/waste ${fmt(result.wastageCost)}, Packing/labor/delivery ${fmt(result.fulfillmentPerUnit)}, Ads ${fmt(input.marketingCostPerOrder)}, Card/fees ${fmt(result.paymentFeeAmount)}, Refunds ${fmt(result.returnDrag)})`,
    `- Profit per sale: ${fmt(result.contributionPerUnit)} · Profit margin: ${result.netMarginPct.toFixed(1)}% · Markup: ${result.markupPct.toFixed(1)}%`,
    ``,
    `Monthly Outlook (${input.ordersPerMonth.toLocaleString("en-US")} sales / ${input.operatingDaysPerMonth} open days)`,
    `- Monthly bills: ${fmt(result.monthlyOverhead)}`,
    `- Monthly sales after tax: ${fmt(result.monthlyRevenue)}`,
    `- Monthly profit after bills: ${fmt(result.monthlyNetProfit)}`,
    result.breakEvenUnitsMonth !== null
      ? `- Sales needed to cover bills: ${result.breakEvenUnitsMonth.toLocaleString("en-US")} / month (${result.breakEvenUnitsDay?.toLocaleString("en-US")} / day) · Sales ${fmt(result.breakEvenRevenueMonth ?? 0)}`
      : `- Sales needed to cover bills: Not possible while losing money per sale`,
    ``,
    `In-store vs Online Apps`,
    `- In-store (${result.posChannel.feePctTotal.toFixed(1)}% fees): ${fmt(result.posChannel.profitPerUnit)}/sale (${result.posChannel.netMarginPct.toFixed(1)}%) · ${fmt(result.posChannel.monthlyProfit)}/month`,
    `- Online apps (${result.marketplaceChannel.feePctTotal.toFixed(1)}% fees + ${fmt(result.marketplaceChannel.subsidyAmount)} shipping help): ${fmt(result.marketplaceChannel.profitPerUnit)}/sale (${result.marketplaceChannel.netMarginPct.toFixed(1)}%) · ${fmt(result.marketplaceChannel.monthlyProfit)}/month`,
  ];
  return lines.join("\n");
}

function roundForCsv(value: number, digits: number): number {
  const safe = Number.isFinite(value) ? value : 0;
  const factor = Math.pow(10, digits);
  return Math.round(safe * factor) / factor;
}

export function buildCostingCsv(
  input: BusinessCostingInput,
  result: BusinessCostingResult,
): string {
  const code = resolveSupportedCostingCurrency(input.currency);
  const d = getCurrencyFractionDigits(code);
  const r = (n: number) => roundForCsv(n, d);

  const rows: Array<[string, string | number, string]> = [
    ["Section", "Item", "Value"],
    ["Setup", "Currency", code],
    ["Setup", "Business Type", input.preset],
    [
      "Setup",
      "Pricing Mode",
      input.pricingMode === "margin" ? "Profit Goal (%)" : "Your Selling Price",
    ],
    [
      "Setup",
      "Tax Option",
      input.taxMode === "non_vat"
        ? "No tax"
        : input.taxMode === "inclusive"
          ? "Tax included"
          : "Added at checkout",
    ],
    ["Setup", "Tax Rate (%)", input.taxMode === "non_vat" ? 0 : input.taxRatePct],
    ["Setup", "Promo Discount (%)", input.discountPct],
    ["Per Sale", "Item Cost", r(input.unitCost)],
    ["Per Sale", "Damaged / Wasted Stock", r(result.wastageCost)],
    ["Per Sale", "Packaging", r(input.packagingCost)],
    ["Per Sale", "Making / Labor", r(input.laborCost)],
    ["Per Sale", "Shipping / Delivery", r(input.shippingCost)],
    ["Per Sale", "Ads per Order", r(input.marketingCostPerOrder)],
    ["Per Sale", "Refunds & Returns Buffer", r(result.returnDrag)],
    ["Per Sale", "Card / Payment Fee", r(result.paymentFeeAmount)],
    ["Per Sale", "Total Cost per Sale", r(result.totalVariableCostPerUnit)],
    ["Per Sale", "Your Selling Price", r(result.stickerPrice)],
    ["Per Sale", "Customer Pays", r(result.customerPrice)],
    ["Per Sale", "What You Keep After Tax", r(result.netRevenue)],
    ["Per Sale", "Tax Collected", r(result.taxAmount)],
    ["Per Sale", "Profit per Sale (In-store)", r(result.contributionPerUnit)],
    ["Per Sale", "Profit Margin (%)", roundForCsv(result.netMarginPct, 2)],
    ["Per Sale", "Markup (%)", roundForCsv(result.markupPct, 2)],
    ["Monthly", "Expected Sales / Month", input.ordersPerMonth],
    ["Monthly", "Open Days / Month", input.operatingDaysPerMonth],
    ["Monthly", "Rent", r(input.overheadRent)],
    ["Monthly", "Utilities", r(input.overheadUtilities)],
    ["Monthly", "Staff Pay", r(input.overheadSalaries)],
    ["Monthly", "Software & Other Bills", r(input.overheadSoftwareOther)],
    ["Monthly", "Total Monthly Bills", r(result.monthlyOverhead)],
    ["Monthly", "Monthly Sales After Tax", r(result.monthlyRevenue)],
    ["Monthly", "Monthly Item & Order Costs", r(result.monthlyVariableCosts)],
    ["Monthly", "Monthly Profit After Bills", r(result.monthlyNetProfit)],
    ["Break-Even", "Sales Needed / Month", result.breakEvenUnitsMonth ?? "Not achievable"],
    ["Break-Even", "Sales Needed / Day", result.breakEvenUnitsDay ?? "Not achievable"],
    [
      "Break-Even",
      "Monthly Sales Needed",
      result.breakEvenRevenueMonth !== null ? r(result.breakEvenRevenueMonth) : "Not achievable",
    ],
    ["Compare", "In-store Fees (%)", roundForCsv(result.posChannel.feePctTotal, 2)],
    ["Compare", "In-store Profit / Sale", r(result.posChannel.profitPerUnit)],
    ["Compare", "In-store Margin (%)", roundForCsv(result.posChannel.netMarginPct, 2)],
    ["Compare", "In-store Profit / Month", r(result.posChannel.monthlyProfit)],
    ["Compare", "Online Apps Fees (%)", roundForCsv(result.marketplaceChannel.feePctTotal, 2)],
    ["Compare", "Online Apps Shipping Help", r(result.marketplaceChannel.subsidyAmount)],
    ["Compare", "Online Apps Profit / Sale", r(result.marketplaceChannel.profitPerUnit)],
    ["Compare", "Online Apps Margin (%)", roundForCsv(result.marketplaceChannel.netMarginPct, 2)],
    ["Compare", "Online Apps Profit / Month", r(result.marketplaceChannel.monthlyProfit)],
    ["Compare", "Monthly Difference (Online - In-store)", r(result.monthlyChannelDiff)],
  ];

  return rows.map((row) => row.map((cell) => csvCell(cell)).join(",")).join("\n");
}

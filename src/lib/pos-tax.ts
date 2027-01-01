import { resolvePackCountryCode } from "@/lib/locale-catalog";
import { computeDiscountAmount, type ActiveDiscount } from "@/lib/pos-discount";
import type { CartLine } from "@/lib/sales";
import { scaleUnitCost } from "@/lib/selling-units";
import type { UnitConversionRule } from "@/lib/units";
import {
  buildPackTaxCodesForProfile,
  createDefaultBusinessTaxProfile,
  getCountryPack,
  resolveInvoiceTitleForPack,
  SEEDED_REGIMES,
  SEEDED_RULES,
  SEEDED_WITHHOLDING_CATEGORIES,
} from "@/lib/tax/packs";
import { getTaxProviderForCountry } from "@/lib/tax/provider";
import { buildPackReceiptTaxBreakdown } from "@/lib/tax/receipt-template";
import type { TaxWorkspaceData } from "@/lib/tax/service";
import type {
  BusinessTaxCode,
  BusinessTaxProfile,
  CountryPackConfig,
  StatutoryDiscountType,
  TaxCalculationContext,
  TaxCalculationLineInput,
  TaxCalculationResult,
  TaxOverride,
  TaxRegime,
  TaxRule,
  TaxStatus,
  WithholdingCategory,
} from "@/lib/tax/types";
import {
  calculateUsOrderSalesTax,
  formatUsRatePercent,
  type UsOrderTaxResult,
  type UsProductTaxCategory,
  type UsTenantTaxSettings,
} from "@/lib/tax/us-sales-tax";
import type { ThermalReceiptTaxBreakdownLine } from "@/lib/thermal-printer";

const round2 = (n: number): number => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

export type PosTaxSaleLineInput = {
  itemId: string;
  name: string;
  qty: number;
  price: number;
  unit?: string;
  note?: string;
  serialIds?: string[];
  serialNumbers?: string[];
};

export type PosTaxCatalogItem = {
  id: string;
  categoryId?: string | null;
  sellBy?: string | null;
  cost?: number | null;
  taxRate?: number | null;
  defaultTaxType?: string | null;
  taxabilityCategory?: UsProductTaxCategory | string | null;
};

export type PosTaxCustomerInput = {
  id: string;
  name?: string | null;
  notes?: string | null;
  taxExemptId?: string | null;
} | null;

export type PosFallbackShopProfile = {
  businessId: string;
  country?: string | null;
  taxStatus?: string | null;
  vatRegistered?: boolean;
  tin?: string | null;
  address?: string | null;
  shopName?: string | null;
  currencyCode?: string | null;
};

export type PosOrderTaxEvaluation = {
  profile: BusinessTaxProfile;
  countryPack: CountryPackConfig;
  regimes: TaxRegime[];
  rules: TaxRule[];
  withholdingCategories: WithholdingCategory[];
  businessTaxCodes: BusinessTaxCode[];
  overrides: TaxOverride[];
  calculation: TaxCalculationResult | null;
  taxBreakdown: ThermalReceiptTaxBreakdownLine[];
  taxLines: TaxCalculationLineInput[];
  dbCartLines: CartLine[];
  dbSubmissionLines: CartLine[];
  dbOrderDiscount: number;
  dbOrderDiscountType: "amount" | "percent";
  dbStatutoryDiscountAmount: number;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  total: number;
  priceIncludesTax: boolean;
  invoiceTitle: string;
  summaryLabel: string;
  buyerTaxId: string | null;
  shipToState: string | null;
  statutoryDiscountType: StatutoryDiscountType | null;
  statutoryBuyerId: string | null;
  itemTaxCodes: string[];
  usTaxResult?: UsOrderTaxResult | null;
};

export function extractCustomerTaxIdentifiers(
  notes?: string | null,
  fallbackHomeState?: string | null,
): { buyerTaxId: string | null; shipToState: string | null } {
  const raw = typeof notes === "string" ? notes : "";
  const buyerTaxId =
    raw.match(/(?:TIN|UEN|EIN|VAT|GST|TAX ID)[:\s#]*([A-Z0-9-]{4,})/i)?.[1]?.trim() ?? null;
  const shipToState =
    raw
      .match(/(?:State|Ship-to|Ship to)[:\s]*([A-Z]{2})\b/i)?.[1]
      ?.trim()
      .toUpperCase() ??
    (fallbackHomeState?.trim().toUpperCase() || null);
  return { buyerTaxId, shipToState };
}

export function resolveStatutoryDiscountTypeFromActiveDiscount(
  countryCode: string,
  activeDiscount?: ActiveDiscount | null,
): StatutoryDiscountType | null {
  if (!activeDiscount || countryCode !== "PH") return null;
  const label = (activeDiscount.label || "").toLowerCase();
  const hasId = Boolean(activeDiscount.idNumber?.trim());
  const looksLikeStatutory =
    hasId ||
    (!activeDiscount.promoId &&
      activeDiscount.source === undefined &&
      (label.includes("pwd") || label.includes("senior") || /\bsc\b/.test(label)));
  if (!looksLikeStatutory) return null;
  return label.includes("pwd") ? "pwd" : "senior_citizen";
}

export function allocateOrderDiscountAcrossLines(
  lineGrosses: number[],
  targetDiscount: number,
): number[] {
  const totalGross = round2(lineGrosses.reduce((sum, g) => sum + Math.max(0, Number(g) || 0), 0));
  const clampedTarget = round2(Math.min(totalGross, Math.max(0, Number(targetDiscount) || 0)));
  if (clampedTarget <= 0 || totalGross <= 0 || lineGrosses.length === 0) {
    return lineGrosses.map(() => 0);
  }

  const allocated = lineGrosses.map((g) => {
    const safeGross = Math.max(0, Number(g) || 0);
    return Math.min(safeGross, round2((clampedTarget * safeGross) / totalGross));
  });

  let diff = round2(clampedTarget - allocated.reduce((sum, d) => sum + d, 0));
  if (Math.abs(diff) > 0.001) {
    for (let i = allocated.length - 1; i >= 0; i--) {
      const cap = Math.max(0, Number(lineGrosses[i]) || 0);
      const next = round2(allocated[i] + diff);
      if (next >= 0 && next <= cap) {
        allocated[i] = next;
        diff = 0;
        break;
      }
    }
  }
  return allocated;
}

export function buildFallbackTaxWorkspace(
  fallback: PosFallbackShopProfile,
): Pick<
  TaxWorkspaceData,
  "profile" | "regimes" | "rules" | "withholdingCategories" | "businessTaxCodes" | "overrides"
> {
  const countryCode = resolvePackCountryCode(fallback.country || "PH");
  const pack = getCountryPack(countryCode);
  const candidateStatus = fallback.taxStatus?.trim() as TaxStatus | undefined;
  const taxStatus: TaxStatus =
    candidateStatus && pack.statuses.some((s) => s.value === candidateStatus)
      ? candidateStatus
      : fallback.vatRegistered === false
        ? countryCode === "PH"
          ? "non_vat"
          : countryCode === "SG"
            ? "non_gst"
            : countryCode === "US"
              ? "not_collecting"
              : "not_registered"
        : pack.defaultTaxStatus;

  const profile = createDefaultBusinessTaxProfile(fallback.businessId || "preview", {
    countryCode,
    taxStatus,
    tin: fallback.tin?.trim() ?? "",
    registeredAddress: fallback.address?.trim() ?? "",
    legalEntityName: fallback.shopName?.trim() ?? "",
  });

  return {
    profile,
    regimes: SEEDED_REGIMES,
    rules: SEEDED_RULES,
    withholdingCategories: SEEDED_WITHHOLDING_CATEGORIES,
    businessTaxCodes: buildPackTaxCodesForProfile(profile, [], SEEDED_RULES, SEEDED_REGIMES),
    overrides: [],
  };
}

export function formatPosTaxSummaryLabel(
  profile: BusinessTaxProfile,
  calculation: TaxCalculationResult | null,
): string {
  const pack = getCountryPack(profile.countryCode);
  const inclusiveTag = profile.priceIncludesTax ? "incl." : "added";

  if (profile.countryCode === "PH") {
    if (profile.taxStatus === "vat_registered") {
      if (calculation && calculation.totals.taxAmount <= 0 && calculation.totals.exemptSales > 0) {
        return calculation.totals.statutoryDiscount > 0
          ? "Tax (VAT-exempt SC/PWD)"
          : "Tax (VAT-exempt)";
      }
      if (
        calculation &&
        calculation.totals.taxAmount <= 0 &&
        calculation.totals.zeroRatedSales > 0
      ) {
        return "Tax (Zero-rated 0% VAT)";
      }
      return `Tax (12% VAT ${inclusiveTag})`;
    }
    if (profile.taxStatus === "non_vat") {
      return profile.eightPercentIncomeTaxOption ? "Non-VAT (8% tax option)" : "Non-VAT (3% PT)";
    }
    return "Tax (VAT-exempt)";
  }

  if (profile.countryCode === "SG") {
    if (profile.taxStatus === "gst_registered") {
      return `Tax (9% GST ${inclusiveTag})`;
    }
    return "GST (Not registered)";
  }

  if (profile.countryCode === "US") {
    if (profile.taxStatus === "sales_tax_registered") {
      const rate = calculation?.lines.find((l) => l.rate > 0)?.rate;
      return rate != null ? `Sales tax (${rate}% ${inclusiveTag})` : `Sales tax (${inclusiveTag})`;
    }
    return profile.taxStatus === "exempt" ? "Sales tax (Exempt)" : "Sales tax (Not collecting)";
  }

  if (profile.taxStatus === "vat_registered") {
    const rate =
      calculation?.lines.find((l) => l.rate > 0)?.rate ??
      profile.other?.rateTable?.standard ??
      pack.statutoryConfig.standardRate ??
      0;
    return `Tax (${rate}% VAT/GST ${inclusiveTag})`;
  }
  return "Tax (Not registered)";
}

export function evaluatePosOrderTax(input: {
  businessId: string;
  documentId?: string;
  documentNumber?: string;
  documentDate?: string;
  taxWorkspace?: Pick<
    TaxWorkspaceData,
    "profile" | "regimes" | "rules" | "withholdingCategories" | "businessTaxCodes" | "overrides"
  > | null;
  fallbackShop?: Partial<PosFallbackShopProfile>;
  lines: PosTaxSaleLineInput[];
  items?: PosTaxCatalogItem[];
  unitConversions?: readonly UnitConversionRule[];
  customer?: PosTaxCustomerInput;
  activeDiscount?: ActiveDiscount | null;
  usTaxConfig?: UsTenantTaxSettings | null;
  taxExemptOverride?: boolean;
  exemptionCertificateNo?: string | null;
}): PosOrderTaxEvaluation {
  const ws =
    input.taxWorkspace ??
    buildFallbackTaxWorkspace({
      businessId: input.businessId,
      ...input.fallbackShop,
    });
  const profile = ws.profile;
  const countryPack = getCountryPack(profile.countryCode);
  const regimes = ws.regimes?.length ? ws.regimes : SEEDED_REGIMES;
  const rules = ws.rules?.length ? ws.rules : SEEDED_RULES;
  const withholdingCategories = ws.withholdingCategories?.length
    ? ws.withholdingCategories
    : SEEDED_WITHHOLDING_CATEGORIES;
  const businessTaxCodes = buildPackTaxCodesForProfile(
    profile,
    ws.businessTaxCodes ?? [],
    rules,
    regimes,
  );
  const overrides = ws.overrides ?? [];

  const itemById = new Map<string, PosTaxCatalogItem>((input.items ?? []).map((it) => [it.id, it]));
  const docDate = input.documentDate || new Date().toISOString().slice(0, 10);
  const { buyerTaxId, shipToState } = extractCustomerTaxIdentifiers(
    input.customer?.notes ?? null,
    profile.us?.homeState ?? null,
  );
  const statutoryDiscountType = resolveStatutoryDiscountTypeFromActiveDiscount(
    profile.countryCode,
    input.activeDiscount,
  );
  const statutoryBuyerId = input.activeDiscount?.idNumber?.trim() || null;

  const grossSubtotal = round2(input.lines.reduce((sum, l) => sum + l.qty * l.price, 0));
  const invoiceTitle = resolveInvoiceTitleForPack(profile);

  if (input.lines.length === 0) {
    return {
      profile,
      countryPack,
      regimes,
      rules,
      withholdingCategories,
      businessTaxCodes,
      overrides,
      calculation: null,
      taxBreakdown: [],
      taxLines: [],
      dbCartLines: [],
      dbSubmissionLines: [],
      dbOrderDiscount: 0,
      dbOrderDiscountType: "amount",
      dbStatutoryDiscountAmount: 0,
      subtotal: 0,
      discountAmount: 0,
      taxAmount: 0,
      total: 0,
      priceIncludesTax: profile.priceIncludesTax,
      invoiceTitle,
      summaryLabel: formatPosTaxSummaryLabel(profile, null),
      buyerTaxId,
      shipToState,
      statutoryDiscountType,
      statutoryBuyerId,
      itemTaxCodes: [],
    };
  }

  const regularOrderDiscount = statutoryDiscountType
    ? 0
    : computeDiscountAmount(grossSubtotal, input.activeDiscount);
  const lineGrosses = input.lines.map((l) => round2(l.qty * l.price));
  const allocatedDiscounts = allocateOrderDiscountAcrossLines(lineGrosses, regularOrderDiscount);

  const taxLines: TaxCalculationLineInput[] = input.lines.map((line, idx) => {
    const product = itemById.get(line.itemId);
    return {
      lineId: `${input.documentId || "pos"}-${idx}`,
      productId: line.itemId,
      categoryId: product?.categoryId ?? null,
      description: line.name,
      quantity: line.qty,
      unitPrice: line.price,
      lineDiscount: allocatedDiscounts[idx] ?? 0,
    };
  });

  const ctx: TaxCalculationContext = {
    businessId: input.businessId,
    documentType: "pos_sale",
    documentId: input.documentId,
    documentNumber: input.documentNumber,
    documentDate: docDate,
    scope: "sales",
    customerId: input.customer?.id ?? null,
    customerName: input.customer?.name?.trim() || "Walk-in",
    customerTaxId: buyerTaxId,
    shipToState,
    statutoryDiscountType,
    statutoryBuyerId,
    profile,
    countryPack,
    regimes,
    rules,
    withholdingCategories,
    businessTaxCodes,
    overrides,
  };

  const provider = getTaxProviderForCountry(profile.countryCode);
  const calculation = provider.calculateTax(ctx, taxLines);
  const effectiveUsConfig =
    profile.countryCode === "US" ? (input.usTaxConfig ?? profile.us?.usTaxConfig ?? null) : null;
  const effectiveCertNo =
    input.exemptionCertificateNo?.trim() || input.customer?.taxExemptId?.trim() || null;
  const effectiveTaxExempt =
    Boolean(input.taxExemptOverride) || Boolean(input.customer?.taxExemptId?.trim());

  const usTaxResult =
    profile.countryCode === "US" && (effectiveUsConfig || effectiveTaxExempt)
      ? calculateUsOrderSalesTax({
          settings: effectiveUsConfig ?? {
            countryCode: "US",
            stateCode: profile.us?.homeState ?? "",
            city: profile.us?.city ?? "",
            county: profile.us?.county ?? "",
            postalCode: profile.us?.postalCode ?? "",
            sourcingRule: profile.us?.sourcingRule ?? "ORIGIN",
            taxInclusivePricing: false,
            presetKey: "custom_us",
            defaultTaxGroupId: "us-fallback",
            activeGroup: {
              id: "us-fallback",
              name: "U.S. Sales Tax",
              stateCode: profile.us?.homeState ?? "",
              sourcingRule: profile.us?.sourcingRule ?? "ORIGIN",
              combinedRate: 0,
              isActive: true,
              isDefault: true,
              components: [],
            },
          },
          lines: input.lines.map((line, idx) => {
            const product = itemById.get(line.itemId);
            const gross = round2(line.qty * line.price);
            const disc = allocatedDiscounts[idx] ?? 0;
            return {
              itemId: line.itemId,
              name: line.name,
              lineTotalAfterDiscount: round2(Math.max(0, gross - disc)),
              taxabilityCategory: product?.taxabilityCategory ?? "TAXABLE_GOODS",
            };
          }),
          destinationStateCode: shipToState,
          taxExempt: effectiveTaxExempt,
          exemptionCertificateNo: effectiveCertNo,
        })
      : null;

  const taxBreakdown: ThermalReceiptTaxBreakdownLine[] = usTaxResult
    ? usTaxResult.receiptLines.map((l) => ({
        label: l.label,
        amount: l.amount,
        rate: l.rate,
        taxCode: l.code,
      }))
    : buildPackReceiptTaxBreakdown(profile, calculation);
  const discountAmount = round2(
    calculation.totals.regularDiscount + calculation.totals.statutoryDiscount,
  );
  const itemTaxCodes = calculation.lines.map((l) => (l.taxCode ?? "").trim());

  const dbCartLines: CartLine[] = input.lines.map((line, idx) => {
    const product = itemById.get(line.itemId);
    const calcLine = calculation.lines[idx];
    const isInclusivePt3 =
      profile.countryCode === "PH" &&
      calcLine?.taxCode === "PT3" &&
      Boolean(profile.priceIncludesTax);
    const dbTaxType: CartLine["tax_type"] =
      calcLine?.taxCategory === "zero_rated"
        ? "ZERO_RATED"
        : calcLine?.taxCategory === "exempt" || isInclusivePt3
          ? "VAT_EXEMPT"
          : "VAT";
    const dbTaxRate = dbTaxType === "VAT" ? Number(calcLine?.rate ?? 0) : 0;
    const rawLineDiscount = calcLine
      ? round2(calcLine.regularDiscount + calcLine.statutoryDiscountAmount)
      : round2(allocatedDiscounts[idx] ?? 0);
    // When PH SC/PWD strips inclusive 12% VAT on a shelf item, reflect net VAT-exempt payable in DB line discount.
    const dbDiscount =
      calcLine &&
      dbTaxType === "VAT_EXEMPT" &&
      calcLine.statutoryDiscountAmount > 0 &&
      profile.priceIncludesTax
        ? round2(Math.max(0, calcLine.grossAmount - calcLine.lineTotal))
        : rawLineDiscount;

    const baseUnit = product?.sellBy ?? "pc";
    const soldUnit = line.unit?.trim() || baseUnit;
    const scaledCost = scaleUnitCost(
      Number(product?.cost ?? 0),
      soldUnit,
      baseUnit,
      input.unitConversions ?? [],
      line.itemId,
    );

    return {
      key: `${line.itemId}-${idx}`,
      product_id: line.itemId,
      product_name: line.name,
      unit: soldUnit,
      quantity: line.qty,
      unit_price: line.price,
      unit_cost: scaledCost,
      discount: dbDiscount,
      discount_type: "amount",
      tax_rate: dbTaxRate,
      tax_type: dbTaxType,
      serial_ids: line.serialIds?.length ? line.serialIds : null,
      notes: line.note ?? null,
    };
  });

  const statutoryRatePct = statutoryDiscountType
    ? Number(calculation.lines.find((l) => l.statutoryDiscountRate > 0)?.statutoryDiscountRate ?? 0)
    : 0;
  const dbStatutoryDiscountAmount = statutoryDiscountType
    ? round2(calculation.totals.statutoryDiscount)
    : 0;
  const useCanonicalStatutoryOrderDiscount =
    Boolean(statutoryDiscountType) && statutoryRatePct > 0 && dbStatutoryDiscountAmount > 0;

  const dbSubmissionLines: CartLine[] = useCanonicalStatutoryOrderDiscount
    ? input.lines.map((line, idx) => {
        const product = itemById.get(line.itemId);
        const calcLine = calculation.lines[idx];
        const qty = Math.max(0.0001, Number(line.qty) || 1);
        const preDiscountNet = calcLine
          ? round2(calcLine.lineTotal + calcLine.statutoryDiscountAmount)
          : round2(line.qty * line.price);
        const netUnitPrice = Math.round((preDiscountNet / qty) * 10000) / 10000;
        const baseUnit = product?.sellBy ?? "pc";
        const soldUnit = line.unit?.trim() || baseUnit;
        const scaledCost = scaleUnitCost(
          Number(product?.cost ?? 0),
          soldUnit,
          baseUnit,
          input.unitConversions ?? [],
          line.itemId,
        );
        return {
          key: `${line.itemId}-${idx}`,
          product_id: line.itemId,
          product_name: line.name,
          unit: soldUnit,
          quantity: line.qty,
          unit_price: netUnitPrice,
          unit_cost: scaledCost,
          discount: 0,
          discount_type: "amount",
          tax_rate: 0,
          tax_type: "VAT_EXEMPT",
          serial_ids: line.serialIds?.length ? line.serialIds : null,
          notes: line.note ?? null,
        };
      })
    : dbCartLines;

  return {
    profile,
    countryPack,
    regimes,
    rules,
    withholdingCategories,
    businessTaxCodes,
    overrides,
    calculation,
    taxBreakdown,
    taxLines,
    dbCartLines,
    dbSubmissionLines,
    dbOrderDiscount: useCanonicalStatutoryOrderDiscount ? statutoryRatePct : 0,
    dbOrderDiscountType: useCanonicalStatutoryOrderDiscount ? "percent" : "amount",
    dbStatutoryDiscountAmount,
    subtotal: usTaxResult ? grossSubtotal : round2(calculation.totals.gross),
    discountAmount,
    taxAmount: usTaxResult ? usTaxResult.totalTax : round2(calculation.totals.taxAmount),
    total: usTaxResult
      ? round2(usTaxResult.grossAmount + usTaxResult.totalTax)
      : round2(calculation.totals.total),
    priceIncludesTax: usTaxResult ? false : profile.priceIncludesTax,
    invoiceTitle,
    summaryLabel: usTaxResult
      ? usTaxResult.taxExempt
        ? usTaxResult.exemptionCertificateNo
          ? `Sales Tax (Exempt · ${usTaxResult.exemptionCertificateNo})`
          : "Sales Tax (Exempt)"
        : `Sales Tax (${formatUsRatePercent(usTaxResult.combinedRate)})`
      : formatPosTaxSummaryLabel(profile, calculation),
    buyerTaxId: usTaxResult?.exemptionCertificateNo ?? buyerTaxId,
    shipToState,
    statutoryDiscountType,
    statutoryBuyerId,
    itemTaxCodes,
    usTaxResult,
  };
}

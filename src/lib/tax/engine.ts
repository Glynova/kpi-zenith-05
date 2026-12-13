import {
  buildPresetBusinessTaxCodes,
  defaultRegimeForCountryAndStatus,
  getCountryPack,
} from "./packs";
import type {
  BusinessTaxCode,
  CalculatedTaxLine,
  DocumentTaxSnapshot,
  JournalLineDraft,
  TaxCalculationContext,
  TaxCalculationLineInput,
  TaxCalculationResult,
  TaxDeterminationLine,
  TaxOverride,
  TaxPostingArtifacts,
  TaxResolutionLayer,
  TaxRule,
} from "./types";

export const round2 = (n: number): number => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/** Format current or given timestamp cleanly in Philippine Time (Asia/Manila). */
export function formatManilaTimestamp(dateInput: Date | string = new Date()): string {
  const d = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  if (Number.isNaN(d.getTime())) return String(dateInput);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  })
    .format(d)
    .replace(", ", " ");
}

export function toManilaDate(dateInput: Date | string = new Date()): string {
  const d = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

function isEffectiveOn(
  validFrom: string,
  validTo: string | null | undefined,
  docDate: string,
): boolean {
  if (docDate < validFrom) return false;
  if (validTo && docDate > validTo) return false;
  return true;
}

function pickLatestRuleVersion(rules: TaxRule[], docDate: string): TaxRule[] {
  const active = rules.filter(
    (r) => !r.isArchived && isEffectiveOn(r.validFrom, r.validTo, docDate),
  );
  const byGroup = new Map<string, TaxRule>();
  for (const r of active) {
    const prev = byGroup.get(r.ruleGroupKey);
    if (
      !prev ||
      r.version > prev.version ||
      (r.version === prev.version && r.validFrom > prev.validFrom)
    ) {
      byGroup.set(r.ruleGroupKey, r);
    }
  }
  return [...byGroup.values()];
}

function resolveBusinessCodes(ctx: TaxCalculationContext): BusinessTaxCode[] {
  const seededCodes = buildPresetBusinessTaxCodes(
    ctx.businessId,
    ctx.profile.countryCode,
    ctx.rules,
    ctx.regimes,
  );
  if (ctx.businessTaxCodes.length === 0) return seededCodes;

  // Map every historical rule ID to its ruleGroupKey, then resolve the latest effective version on documentDate
  const groupKeyByRuleId = new Map(ctx.rules.map((r) => [r.id, r.ruleGroupKey]));
  const latestByGroupKey = new Map(
    pickLatestRuleVersion(ctx.rules, ctx.documentDate).map((r) => [r.ruleGroupKey, r]),
  );

  const customOrStored = ctx.businessTaxCodes
    .filter(
      (c) => c.isActive && !c.isArchived && isEffectiveOn(c.validFrom, c.validTo, ctx.documentDate),
    )
    .map((c) => {
      const groupKey = c.presetRuleId ? groupKeyByRuleId.get(c.presetRuleId) : undefined;
      const latestRule = groupKey ? latestByGroupKey.get(groupKey) : undefined;
      if (latestRule) {
        return {
          ...c,
          presetRuleId: latestRule.id,
          rate: latestRule.rate,
          issuanceNote: latestRule.issuanceNote,
        };
      }
      return {
        ...c,
        rate: c.customRate != null ? Number(c.customRate) : Number(c.rate),
      };
    });
  return customOrStored.length > 0 ? customOrStored : seededCodes;
}

function findMatchingOverride(
  overrides: TaxOverride[],
  targetType: TaxOverride["targetType"],
  targetId: string | null | undefined,
  docDate: string,
): TaxOverride | undefined {
  if (!targetId) return undefined;
  return overrides
    .filter(
      (o) =>
        !o.isArchived &&
        o.targetType === targetType &&
        o.targetId === targetId &&
        isEffectiveOn(o.validFrom, o.validTo, docDate),
    )
    .sort((a, b) => (b.validFrom > a.validFrom ? 1 : -1))[0];
}

/**
 * Step 1: DETERMINATION
 * Precedence: transaction override > customer override > item/category override > business default > country preset.
 */
export function determineTax(
  ctx: TaxCalculationContext,
  lines: TaxCalculationLineInput[],
): TaxDeterminationLine[] {
  const docDate = ctx.documentDate;
  const countryPack = ctx.countryPack ?? getCountryPack(ctx.profile.countryCode);
  const codes = resolveBusinessCodes(ctx);
  const codeById = new Map(codes.map((c) => [c.id, c]));
  const effectiveRules = pickLatestRuleVersion(ctx.rules, docDate);
  const ruleById = new Map(effectiveRules.map((r) => [r.id, r]));
  const groupKeyByRuleId = new Map(ctx.rules.map((r) => [r.id, r.ruleGroupKey]));
  const ruleByGroupKey = new Map(effectiveRules.map((r) => [r.ruleGroupKey, r]));

  const activeRegime =
    ctx.regimes.find((r) => r.id === ctx.profile.regimeId) ??
    defaultRegimeForCountryAndStatus(ctx.profile.countryCode, ctx.profile.taxStatus, ctx.regimes);

  // Determine country preset default rule for this regime + scope
  const countryPresetRule =
    effectiveRules.find(
      (r) =>
        r.regimeId === activeRegime?.id &&
        (r.scope === ctx.scope || r.scope === "both") &&
        (r.taxCategory === "output_tax" || r.taxCategory === "input_tax"),
    ) ??
    effectiveRules.find((r) => r.regimeId === activeRegime?.id) ??
    effectiveRules[0];

  // Determine business default tax code respecting status effective date
  const statusActive =
    !ctx.profile.statusEffectiveFrom || docDate >= ctx.profile.statusEffectiveFrom;
  const businessDefaultId =
    ctx.scope === "sales"
      ? ctx.profile.defaultSalesTaxCodeId
      : ctx.profile.defaultPurchaseTaxCodeId;
  let businessDefaultCode =
    (businessDefaultId ? codeById.get(businessDefaultId) : undefined) ??
    codes.find((c) => (ctx.scope === "sales" ? c.isDefaultSales : c.isDefaultPurchase)) ??
    undefined;

  // Enforce taxpayer status defaults per country pack when status is active
  // For PH non_vat / exempt, enforce unconditionally so Non-VAT businesses never charge 12% VAT.
  const isPhNonVatOrExempt =
    ctx.profile.countryCode === "PH" &&
    (ctx.profile.taxStatus === "non_vat" || ctx.profile.taxStatus === "exempt");
  if (ctx.scope === "sales" && (statusActive || isPhNonVatOrExempt)) {
    if (ctx.profile.countryCode === "PH") {
      if (ctx.profile.taxStatus === "non_vat") {
        if (ctx.profile.eightPercentIncomeTaxOption) {
          businessDefaultCode = codes.find((c) => c.code === "NVEX") ?? {
            id: `preset-ph-NVEX`,
            businessId: ctx.businessId,
            presetRuleId: "20000000-0000-4000-8000-000000000107",
            code: "NVEX",
            name: "8% Income Tax Option (0% PT)",
            rate: 0,
            taxCategory: "exempt",
            scope: "sales",
            validFrom: "2024-01-01",
            isActive: true,
            isDefaultSales: true,
            isDefaultPurchase: false,
            isLocked: true,
            isArchived: false,
          };
        } else {
          const ptCode =
            codes.find((c) => c.code === "PT3") ??
            (countryPresetRule && countryPresetRule.code !== "VAT12"
              ? {
                  id: `preset-${countryPresetRule.id}`,
                  businessId: ctx.businessId,
                  presetRuleId: countryPresetRule.id,
                  code: countryPresetRule.code,
                  name: countryPresetRule.name,
                  rate: countryPresetRule.rate,
                  taxCategory: countryPresetRule.taxCategory,
                  scope: countryPresetRule.scope,
                  validFrom: countryPresetRule.validFrom,
                  isActive: true,
                  isDefaultSales: true,
                  isDefaultPurchase: false,
                  isLocked: true,
                  isArchived: false,
                }
              : {
                  id: `preset-ph-PT3`,
                  businessId: ctx.businessId,
                  presetRuleId: "20000000-0000-4000-8000-000000000105",
                  code: "PT3",
                  name: "3% Percentage Tax",
                  rate: 3,
                  taxCategory: "output_tax",
                  scope: "sales",
                  validFrom: "2024-01-01",
                  isActive: true,
                  isDefaultSales: true,
                  isDefaultPurchase: false,
                  isLocked: true,
                  isArchived: false,
                });
          if (
            !businessDefaultCode ||
            businessDefaultCode.code === "VAT12" ||
            (businessDefaultCode.taxCategory === "output_tax" && businessDefaultCode.rate === 12)
          ) {
            businessDefaultCode = ptCode;
          }
        }
      } else if (ctx.profile.taxStatus === "exempt") {
        businessDefaultCode =
          codes.find((c) => c.code === "VATEX") ??
          codes.find((c) => c.taxCategory === "exempt") ??
          businessDefaultCode;
      }
    } else if (ctx.profile.countryCode === "SG" && ctx.profile.taxStatus !== "gst_registered") {
      businessDefaultCode =
        codes.find((c) => c.code === "OS") ??
        codes.find((c) => c.taxCategory === "exempt") ??
        businessDefaultCode;
    } else if (ctx.profile.countryCode === "US" && ctx.profile.taxStatus === "exempt") {
      businessDefaultCode =
        codes.find((c) => c.code === "US_RESALE") ??
        codes.find((c) => c.taxCategory === "exempt") ??
        businessDefaultCode;
    } else if (
      ctx.profile.countryCode === "XX" &&
      (ctx.profile.taxStatus === "non_vat" || ctx.profile.taxStatus === "exempt")
    ) {
      businessDefaultCode =
        codes.find((c) => c.code === "EXEMPT") ??
        codes.find((c) => c.taxCategory === "exempt") ??
        businessDefaultCode;
    }
  }

  // Statutory discount rate lookup (e.g., PH SC / PWD 20%)
  const statutoryRule = ctx.statutoryDiscountType
    ? ctx.profile.statutoryDiscountConfig?.[ctx.statutoryDiscountType]
    : undefined;
  const statutoryDiscountRate =
    ctx.statutoryDiscountType && statutoryRule?.enabled !== false
      ? Number(statutoryRule?.rate ?? (ctx.profile.countryCode === "PH" ? 20 : 0))
      : 0;

  return lines.map((line) => {
    let resolvedCode: BusinessTaxCode | undefined;
    let layer: TaxResolutionLayer = "country_preset";
    let reason = `Country pack preset (${countryPack.countryCode})`;
    let certNo: string | null = null;

    // 1) Transaction override
    const txnOverride =
      (line.transactionOverrideCodeId ? codeById.get(line.transactionOverrideCodeId) : undefined) ??
      (() => {
        const ov = findMatchingOverride(ctx.overrides, "transaction", line.lineId, docDate);
        return ov ? codeById.get(ov.taxCodeId) : undefined;
      })();

    // 2) Customer override (validates certificate expiry if present)
    const custOv = findMatchingOverride(ctx.overrides, "customer", ctx.customerId, docDate);
    const custCertValid =
      !custOv?.exemptionCertificateExpiry || docDate <= custOv.exemptionCertificateExpiry;
    const customerOverrideCode =
      custOv && custCertValid ? codeById.get(custOv.taxCodeId) : undefined;

    // 3) Item override then Category override
    const itemOv = findMatchingOverride(ctx.overrides, "item", line.productId, docDate);
    const catOv = findMatchingOverride(ctx.overrides, "category", line.categoryId, docDate);
    const itemOrCatOv = itemOv ?? catOv;
    const itemOrCatCode = itemOrCatOv ? codeById.get(itemOrCatOv.taxCodeId) : undefined;

    if (txnOverride) {
      resolvedCode = txnOverride;
      layer = "transaction_override";
      reason = "Transaction-level tax override";
    } else if (customerOverrideCode) {
      resolvedCode = customerOverrideCode;
      layer = "customer_override";
      certNo = custOv?.exemptionCertificateNumber ?? null;
      reason = custOv?.reason || "Customer override / exemption certificate";
    } else if (itemOrCatCode) {
      resolvedCode = itemOrCatCode;
      layer = "item_category_override";
      reason = itemOrCatOv?.reason || (itemOv ? "Item-level override" : "Category-level override");
    } else if (businessDefaultCode && (statusActive || isPhNonVatOrExempt)) {
      resolvedCode = businessDefaultCode;
      layer = "business_default";
      reason = `Business default (${ctx.profile.taxStatus})`;
    }

    const resolvedGroupKey = resolvedCode?.presetRuleId
      ? groupKeyByRuleId.get(resolvedCode.presetRuleId)
      : undefined;
    const presetRule = resolvedCode?.presetRuleId
      ? (ruleById.get(resolvedCode.presetRuleId) ??
        (resolvedGroupKey ? ruleByGroupKey.get(resolvedGroupKey) : undefined))
      : countryPresetRule;

    let finalCode = resolvedCode?.code ?? presetRule?.code ?? "NONE";
    let finalCategory = resolvedCode?.taxCategory ?? presetRule?.taxCategory ?? "exempt";
    let finalRate = Number(resolvedCode?.rate ?? presetRule?.rate ?? 0);

    // A PH Non-VAT or VAT-exempt entity is legally barred from charging 12% VAT on sales,
    // even if a product/item/category or seeded default code carried VAT12.
    if (
      ctx.scope === "sales" &&
      isPhNonVatOrExempt &&
      (finalCode === "VAT12" || (finalCategory === "output_tax" && finalRate === 12))
    ) {
      if (ctx.profile.taxStatus === "non_vat") {
        resolvedCode = businessDefaultCode;
        finalCode =
          businessDefaultCode?.code ?? (ctx.profile.eightPercentIncomeTaxOption ? "NVEX" : "PT3");
        finalCategory =
          businessDefaultCode?.taxCategory ??
          (ctx.profile.eightPercentIncomeTaxOption ? "exempt" : "output_tax");
        finalRate = Number(
          businessDefaultCode?.rate ?? (ctx.profile.eightPercentIncomeTaxOption ? 0 : 3),
        );
        reason = `${reason} -> Non-VAT entity (12% VAT suppressed)`;
      } else {
        resolvedCode = businessDefaultCode;
        finalCode = "VATEX";
        finalCategory = "exempt";
        finalRate = 0;
        reason = `${reason} -> VAT-exempt entity`;
      }
    }

    // Statutory discount treatment (PH SC/PWD removes VAT when rule is eligible_items_exempt)
    if (
      ctx.profile.countryCode === "PH" &&
      ctx.statutoryDiscountType &&
      statutoryDiscountRate > 0 &&
      (statutoryRule?.vatTreatment ?? "eligible_items_exempt") === "eligible_items_exempt" &&
      finalCategory === "output_tax" &&
      finalCode === "VAT12"
    ) {
      finalCode = "SCPWD_EX";
      finalCategory = "exempt";
      finalRate = 0;
      reason = `${reason} -> SC/PWD VAT-exempt reclassification`;
    }

    // Withholding Tax determination (if seller/buyer acts as withholding agent and ATC selected)
    let withholdingRate = 0;
    let withholdingAtcCode: string | null = null;
    if (ctx.profile.isWithholdingAgent && line.withholdingAtcCode) {
      const cat = ctx.withholdingCategories.find(
        (w) =>
          w.atcCode === line.withholdingAtcCode &&
          !w.isArchived &&
          isEffectiveOn(w.validFrom, w.validTo, docDate),
      );
      if (cat && ctx.profile.enabledWithholdingCategoryIds.includes(cat.id)) {
        withholdingRate = cat.rate;
        withholdingAtcCode = cat.atcCode;
      }
    }

    return {
      lineId: line.lineId,
      ruleId: presetRule?.id ?? null,
      ruleVersion: presetRule?.version ?? 1,
      businessTaxCodeId: resolvedCode?.id ?? null,
      taxCode: finalCode,
      taxCategory: finalCategory,
      rate: finalRate,
      resolutionLayer: layer,
      resolutionReason: reason,
      exemptionCertificateNumber: certNo,
      statutoryDiscountRate,
      withholdingAtcCode,
      withholdingRate,
    };
  });
}

/**
 * Step 2: CALCULATION
 * Computes inclusive/exclusive pricing, per-line vs per-document rounding, statutory discounts, and withholding tax.
 */
export function calculateTax(
  ctx: TaxCalculationContext,
  lines: TaxCalculationLineInput[],
): TaxCalculationResult {
  const determinations = determineTax(ctx, lines);
  const roundingMode = ctx.profile.roundingMode ?? ctx.countryPack.defaultRoundingMode;
  const inclusive = ctx.profile.priceIncludesTax;

  // Baseline statutory VAT rate to strip when SC/PWD shelf prices are VAT-inclusive
  const countryVatRate =
    ctx.countryPack.countryCode === "PH" && ctx.profile.taxStatus === "vat_registered" ? 12 : 0;

  // First pass: unrounded line figures for document-level rounding accuracy
  const rawLines = lines.map((line, index) => {
    const det = determinations[index];
    const gross = round2(Number(line.quantity || 0) * Number(line.unitPrice || 0));
    const regularDiscount = round2(Math.min(Math.max(Number(line.lineDiscount || 0), 0), gross));
    const afterRegular = round2(gross - regularDiscount);

    let taxableBaseRaw = 0;
    let exemptRaw = 0;
    let zeroRatedRaw = 0;
    let statutoryDiscountAmount = 0;
    let taxRaw = 0;

    const isScPwdExempt =
      det.statutoryDiscountRate > 0 &&
      det.taxCode === "SCPWD_EX" &&
      ctx.countryPack.countryCode === "PH";

    if (isScPwdExempt) {
      const baseExVat =
        inclusive && countryVatRate > 0 ? afterRegular / (1 + countryVatRate / 100) : afterRegular;
      const baseRounded = round2(baseExVat);
      statutoryDiscountAmount = round2((baseRounded * det.statutoryDiscountRate) / 100);
      exemptRaw = round2(baseRounded - statutoryDiscountAmount);
      taxRaw = 0;
    } else if (det.taxCategory === "exempt") {
      if (det.statutoryDiscountRate > 0) {
        statutoryDiscountAmount = round2((afterRegular * det.statutoryDiscountRate) / 100);
      }
      exemptRaw = round2(afterRegular - statutoryDiscountAmount);
      taxRaw = 0;
    } else if (det.taxCategory === "zero_rated") {
      zeroRatedRaw = afterRegular;
      taxRaw = 0;
    } else {
      const r = det.rate / 100;
      const isInclusiveNonVatPt = inclusive && det.taxCode === "PT3";
      if (isInclusiveNonVatPt) {
        taxableBaseRaw = afterRegular;
        taxRaw = afterRegular * r;
      } else if (inclusive && r > 0) {
        const net = afterRegular / (1 + r);
        taxableBaseRaw = net;
        taxRaw = afterRegular - net;
      } else {
        taxableBaseRaw = afterRegular;
        taxRaw = afterRegular * r;
      }
    }

    const baseForWht =
      taxableBaseRaw > 0 ? taxableBaseRaw : exemptRaw > 0 ? exemptRaw : zeroRatedRaw;
    const whtRaw = det.withholdingRate > 0 ? (baseForWht * det.withholdingRate) / 100 : 0;

    return {
      line,
      det,
      gross,
      regularDiscount,
      statutoryDiscountAmount,
      taxableBaseRaw,
      exemptRaw,
      zeroRatedRaw,
      taxRaw,
      whtRaw,
      afterRegular,
    };
  });

  // Apply line vs document rounding reconciliation
  let docRoundedTaxTotal = 0;
  let docTaxRemainder = 0;

  if (roundingMode === "document") {
    const sumRawTax = rawLines.reduce((s, r) => s + r.taxRaw, 0);
    docRoundedTaxTotal = round2(sumRawTax);
    const lineRoundedSum = rawLines.reduce((s, r) => s + round2(r.taxRaw), 0);
    docTaxRemainder = round2(docRoundedTaxTotal - lineRoundedSum);
  }

  const usStateRate = ctx.stateRate ?? ctx.countryPack.statutoryConfig.stateRate ?? 6.25;
  const usLocalRate = ctx.localRate ?? ctx.countryPack.statutoryConfig.localRate ?? 2.0;
  const isUsPack = ctx.profile.countryCode === "US";

  const splitUsLineTax = (base: number, totalLineTax: number, lineRate: number) => {
    if (!isUsPack || totalLineTax <= 0) {
      return { stateTaxAmount: 0, localTaxAmount: 0 };
    }
    const configuredSum = usStateRate + usLocalRate;
    const stateTaxAmount =
      configuredSum > 0 && Math.abs(lineRate - configuredSum) < 0.01 && !inclusive
        ? round2((base * usStateRate) / 100)
        : configuredSum > 0
          ? round2((totalLineTax * usStateRate) / configuredSum)
          : totalLineTax;
    const localTaxAmount = round2(Math.max(0, totalLineTax - stateTaxAmount));
    return { stateTaxAmount, localTaxAmount };
  };

  const calculatedLines: CalculatedTaxLine[] = rawLines.map((r, idx) => {
    let taxAmount = round2(r.taxRaw);
    if (
      roundingMode === "document" &&
      docTaxRemainder !== 0 &&
      idx === rawLines.length - 1 &&
      r.taxRaw > 0
    ) {
      taxAmount = round2(taxAmount + docTaxRemainder);
      docTaxRemainder = 0;
    }
    // If document rounding remainder wasn't consumed on the last line because it was 0-tax, add to first taxable line
    const isInclusiveNonVatPt = inclusive && r.det.taxCode === "PT3";
    const taxableBase =
      r.taxableBaseRaw > 0
        ? isInclusiveNonVatPt
          ? round2(r.taxableBaseRaw)
          : inclusive && r.det.rate > 0
            ? round2(r.afterRegular - taxAmount)
            : round2(r.taxableBaseRaw)
        : 0;
    const exemptAmount = round2(r.exemptRaw);
    const zeroRatedAmount = round2(r.zeroRatedRaw);
    const withholdingAmount = round2(r.whtRaw);
    const lineTotal = isInclusiveNonVatPt
      ? round2(taxableBase + exemptAmount + zeroRatedAmount)
      : round2(taxableBase + exemptAmount + zeroRatedAmount + taxAmount);
    const netPayable = round2(Math.max(0, lineTotal - withholdingAmount));
    const usSplit = splitUsLineTax(taxableBase, taxAmount, r.det.rate);

    return {
      ...r.det,
      description: r.line.description,
      quantity: r.line.quantity,
      unitPrice: r.line.unitPrice,
      grossAmount: r.gross,
      regularDiscount: r.regularDiscount,
      statutoryDiscountAmount: r.statutoryDiscountAmount,
      taxableBase,
      exemptAmount,
      zeroRatedAmount,
      taxAmount,
      ...(isUsPack
        ? {
            stateTaxAmount: usSplit.stateTaxAmount,
            localTaxAmount: usSplit.localTaxAmount,
          }
        : {}),
      withholdingAmount,
      lineTotal,
      netPayable,
    };
  });

  // Ensure document rounding delta applied even if final line had 0 tax
  if (roundingMode === "document" && docTaxRemainder !== 0) {
    const target = calculatedLines.find((l) => l.taxAmount > 0);
    if (target) {
      target.taxAmount = round2(target.taxAmount + docTaxRemainder);
      if (inclusive) {
        target.taxableBase = round2(target.taxableBase - docTaxRemainder);
      } else {
        target.lineTotal = round2(target.lineTotal + docTaxRemainder);
        target.netPayable = round2(Math.max(0, target.lineTotal - target.withholdingAmount));
      }
      if (isUsPack) {
        const resplit = splitUsLineTax(target.taxableBase, target.taxAmount, target.rate);
        target.stateTaxAmount = resplit.stateTaxAmount;
        target.localTaxAmount = resplit.localTaxAmount;
      }
    }
  }

  const baseTotals = calculatedLines.reduce(
    (acc, l) => ({
      gross: round2(acc.gross + l.grossAmount),
      regularDiscount: round2(acc.regularDiscount + l.regularDiscount),
      statutoryDiscount: round2(acc.statutoryDiscount + l.statutoryDiscountAmount),
      vatableSales: round2(acc.vatableSales + l.taxableBase),
      exemptSales: round2(acc.exemptSales + l.exemptAmount),
      zeroRatedSales: round2(acc.zeroRatedSales + l.zeroRatedAmount),
      taxAmount: round2(acc.taxAmount + l.taxAmount),
      stateTaxAmount: round2(acc.stateTaxAmount + (l.stateTaxAmount ?? 0)),
      localTaxAmount: round2(acc.localTaxAmount + (l.localTaxAmount ?? 0)),
      withholdingAmount: round2(acc.withholdingAmount + l.withholdingAmount),
      total: round2(acc.total + l.lineTotal),
      netPayable: round2(acc.netPayable + l.netPayable),
    }),
    {
      gross: 0,
      regularDiscount: 0,
      statutoryDiscount: 0,
      vatableSales: 0,
      exemptSales: 0,
      zeroRatedSales: 0,
      taxAmount: 0,
      stateTaxAmount: 0,
      localTaxAmount: 0,
      withholdingAmount: 0,
      total: 0,
      netPayable: 0,
    },
  );

  const totals = isUsPack
    ? baseTotals
    : {
        gross: baseTotals.gross,
        regularDiscount: baseTotals.regularDiscount,
        statutoryDiscount: baseTotals.statutoryDiscount,
        vatableSales: baseTotals.vatableSales,
        exemptSales: baseTotals.exemptSales,
        zeroRatedSales: baseTotals.zeroRatedSales,
        taxAmount: baseTotals.taxAmount,
        withholdingAmount: baseTotals.withholdingAmount,
        total: baseTotals.total,
        netPayable: baseTotals.netPayable,
      };

  return {
    countryCode: ctx.profile.countryCode,
    roundingMode,
    priceIncludesTax: inclusive,
    lines: calculatedLines,
    totals,
  };
}

/**
 * Step 3: POSTING
 * Builds immutable tax snapshots, balanced double-entry journal lines, and tax return transactions.
 */
export function buildTaxPostingArtifacts(
  ctx: TaxCalculationContext,
  calculation: TaxCalculationResult,
): TaxPostingArtifacts {
  const activePack = ctx.countryPack ?? getCountryPack(ctx.profile.countryCode);
  const countryPackName = activePack.countryName;
  const documentId = ctx.documentId ?? crypto.randomUUID();
  const documentNumber = ctx.documentNumber ?? `DOC-${documentId.slice(0, 8).toUpperCase()}`;
  const computedAt = new Date().toISOString();
  const manilaComputedAt = formatManilaTimestamp(computedAt);

  const snapshots: Omit<DocumentTaxSnapshot, "id">[] = calculation.lines.map((line) => ({
    businessId: ctx.businessId,
    documentType: ctx.documentType,
    documentId,
    documentNumber,
    documentDate: ctx.documentDate,
    lineId: line.lineId,
    ruleId: line.ruleId,
    ruleVersion: line.ruleVersion,
    businessTaxCodeId: line.businessTaxCodeId,
    resolutionLayer: line.resolutionLayer,
    taxCode: line.taxCode,
    rate: line.rate,
    baseAmount: round2(line.taxableBase + line.exemptAmount + line.zeroRatedAmount),
    taxAmount: line.taxAmount,
    withholdingAmount: line.withholdingAmount,
    statutoryDiscountAmount: line.statutoryDiscountAmount,
    inputsJson: {
      countryCode: ctx.profile.countryCode,
      countryName: countryPackName,
      currencyCode: activePack.currencyCode,
      taxStatus: ctx.profile.taxStatus,
      eightPercentIncomeTaxOption:
        ctx.profile.countryCode === "PH" && ctx.profile.taxStatus === "non_vat"
          ? !!ctx.profile.eightPercentIncomeTaxOption
          : false,
      invoiceTitle: ctx.profile.invoiceTemplateConfig?.title ?? null,
      invoiceNumber: documentNumber,
      internalDocumentId: documentId,
      priceIncludesTax: calculation.priceIncludesTax,
      roundingMode: calculation.roundingMode,
      description: line.description,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      regularDiscount: line.regularDiscount,
      taxCategory: line.taxCategory,
      taxableBase: line.taxableBase,
      exemptAmount: line.exemptAmount,
      zeroRatedAmount: line.zeroRatedAmount,
      lineTotal: line.lineTotal,
      netPayable: line.netPayable,
      stateTaxAmount: line.stateTaxAmount ?? 0,
      localTaxAmount: line.localTaxAmount ?? 0,
      shipToState: ctx.shipToState ?? ctx.profile.us?.homeState ?? null,
      customerId: ctx.customerId ?? null,
      customerName: ctx.customerName ?? null,
      customerTaxId: ctx.customerTaxId ?? ctx.customerTin ?? null,
      resolutionReason: line.resolutionReason,
      exemptionCertificateNumber: line.exemptionCertificateNumber ?? null,
      withholdingAtcCode: line.withholdingAtcCode ?? null,
      ...(ctx.receiptPresentation ? { receiptPresentation: ctx.receiptPresentation } : {}),
    },
    computedAt,
    manilaComputedAt,
    isVoided: false,
  }));

  const journalLines: JournalLineDraft[] = [];
  const isSales = ctx.scope === "sales";
  const netReceivableOrPayable = calculation.totals.netPayable;
  const revenueOrExpense = round2(
    calculation.totals.vatableSales +
      calculation.totals.exemptSales +
      calculation.totals.zeroRatedSales,
  );

  if (isSales) {
    if (netReceivableOrPayable > 0) {
      journalLines.push({
        accountCode: "1100",
        accountName: "Cash / Accounts Receivable",
        counterpartyType: "customer",
        counterpartyId: ctx.customerId ?? null,
        counterpartyName: ctx.customerName ?? "Walk-in Customer",
        debit: netReceivableOrPayable,
        credit: 0,
      });
    }
    if (calculation.totals.withholdingAmount > 0) {
      journalLines.push({
        accountCode: "1350",
        accountName: "Creditable Withholding Tax Receivable (Form 2307)",
        counterpartyType: "tax_authority",
        counterpartyName: "BIR / Tax Authority",
        debit: calculation.totals.withholdingAmount,
        credit: 0,
      });
    }
    if (revenueOrExpense > 0) {
      journalLines.push({
        accountCode: "4000",
        accountName: "Sales Revenue",
        counterpartyType: "customer",
        counterpartyId: ctx.customerId ?? null,
        counterpartyName: ctx.customerName ?? "Walk-in Customer",
        debit: 0,
        credit: revenueOrExpense,
      });
    }
    if (calculation.totals.taxAmount > 0) {
      journalLines.push({
        accountCode: "2200",
        accountName:
          ctx.profile.countryCode === "PH" && ctx.profile.taxStatus === "non_vat"
            ? "Percentage Tax Payable"
            : "Output Tax / VAT Payable",
        counterpartyType: "tax_authority",
        counterpartyName: "Tax Authority",
        debit: 0,
        credit: calculation.totals.taxAmount,
      });
    }
  } else {
    if (revenueOrExpense > 0) {
      journalLines.push({
        accountCode: "5000",
        accountName: "Purchases / Inventory / Operating Expense",
        counterpartyType: "supplier",
        counterpartyId: ctx.customerId ?? null,
        counterpartyName: ctx.customerName ?? "Supplier",
        debit: revenueOrExpense,
        credit: 0,
      });
    }
    if (calculation.totals.taxAmount > 0) {
      journalLines.push({
        accountCode: "1400",
        accountName: "Input VAT / Recoverable Tax",
        counterpartyType: "tax_authority",
        counterpartyName: "Tax Authority",
        debit: calculation.totals.taxAmount,
        credit: 0,
      });
    }
    if (netReceivableOrPayable > 0) {
      journalLines.push({
        accountCode: "2000",
        accountName: "Accounts Payable / Cash",
        counterpartyType: "supplier",
        counterpartyId: ctx.customerId ?? null,
        counterpartyName: ctx.customerName ?? "Supplier",
        debit: 0,
        credit: netReceivableOrPayable,
      });
    }
    if (calculation.totals.withholdingAmount > 0) {
      journalLines.push({
        accountCode: "2250",
        accountName: "Expanded Withholding Tax Payable",
        counterpartyType: "tax_authority",
        counterpartyName: "BIR / Tax Authority",
        debit: 0,
        credit: calculation.totals.withholdingAmount,
      });
    }
  }

  const taxTransactions: TaxPostingArtifacts["taxTransactions"] = [];
  if (calculation.totals.vatableSales > 0 || calculation.totals.taxAmount > 0) {
    const mappedType =
      ctx.profile.countryCode === "PH"
        ? ctx.profile.taxStatus === "non_vat"
          ? "PERCENTAGE_TAX"
          : "VAT"
        : ctx.profile.countryCode === "SG"
          ? "GST"
          : ctx.profile.countryCode === "US"
            ? "SALES_TAX"
            : "VAT";
    taxTransactions.push({
      source_type: ctx.documentType,
      source_id: documentId,
      reference: documentNumber,
      tax_type: mappedType,
      direction: isSales ? "output" : "input",
      taxable_amount: calculation.totals.vatableSales,
      rate: calculation.lines.find((l) => l.taxAmount > 0)?.rate ?? 0,
      tax_amount: calculation.totals.taxAmount,
      counterparty_name: ctx.customerName ?? null,
      counterparty_tin: ctx.customerTin ?? null,
      txn_date: ctx.documentDate,
    });
  }
  if (calculation.totals.exemptSales > 0) {
    taxTransactions.push({
      source_type: ctx.documentType,
      source_id: documentId,
      reference: documentNumber,
      tax_type: "VAT_EXEMPT",
      direction: isSales ? "output" : "input",
      taxable_amount: calculation.totals.exemptSales,
      rate: 0,
      tax_amount: 0,
      counterparty_name: ctx.customerName ?? null,
      counterparty_tin: ctx.customerTin ?? null,
      txn_date: ctx.documentDate,
    });
  }
  if (calculation.totals.zeroRatedSales > 0) {
    taxTransactions.push({
      source_type: ctx.documentType,
      source_id: documentId,
      reference: documentNumber,
      tax_type: "ZERO_RATED",
      direction: isSales ? "output" : "input",
      taxable_amount: calculation.totals.zeroRatedSales,
      rate: 0,
      tax_amount: 0,
      counterparty_name: ctx.customerName ?? null,
      counterparty_tin: ctx.customerTin ?? null,
      txn_date: ctx.documentDate,
    });
  }
  if (calculation.totals.withholdingAmount > 0) {
    taxTransactions.push({
      source_type: ctx.documentType,
      source_id: documentId,
      reference: documentNumber,
      tax_type: "WITHHOLDING",
      direction: isSales ? "withheld_by_customer" : "withheld_from_supplier",
      taxable_amount: round2(
        calculation.totals.vatableSales +
          calculation.totals.exemptSales +
          calculation.totals.zeroRatedSales,
      ),
      rate: calculation.lines.find((l) => l.withholdingAmount > 0)?.withholdingRate ?? 0,
      tax_amount: calculation.totals.withholdingAmount,
      counterparty_name: ctx.customerName ?? null,
      counterparty_tin: ctx.customerTin ?? null,
      txn_date: ctx.documentDate,
    });
  }

  return {
    snapshots,
    journalEntry: {
      journalType: isSales ? "sales" : "purchases",
      entryDate: ctx.documentDate,
      sourceDocumentType: ctx.documentType,
      sourceDocumentId: documentId,
      reference: documentNumber,
      memo: `Posted ${ctx.documentType} ${documentNumber} (${ctx.profile.countryCode})`,
      lines: journalLines,
    },
    taxTransactions,
  };
}

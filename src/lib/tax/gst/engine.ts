import { Decimal, dec, getCurrencyMinorUnits, sumDecimals } from "./decimal";
import { getEffectiveRateVersion, getTaxModule } from "./registry";
import type {
  CountryRegimeDefinition,
  GstCalculatedComponent,
  GstCalculatedLine,
  GstCalculationRequest,
  GstCalculationResult,
  GstDocumentSnapshot,
  GstJournalLine,
  SupplyClassification,
  TaxComponentCode,
  TaxComponentSpec,
  TaxRateComponentRule,
} from "./types";

function getComponentSpec(def: CountryRegimeDefinition, code: TaxComponentCode): TaxComponentSpec {
  const found = def.components.find((c) => c.code === code);
  if (found) return found;
  return {
    code,
    label: code,
    level: "federal",
    regimeType: def.primaryRegime,
    creditableByDefault: true,
    outputAccountCode: `2199-${def.countryCode}-${code}`,
    outputAccountName: `${code} Collected (${def.countryCode})`,
    inputAccountCode: `1399-${def.countryCode}-${code}`,
    inputAccountName: `${code} Input Tax (${def.countryCode})`,
  };
}

/**
 * Computes the exact combined multiplier factor for a set of component rules,
 * honoring single-stage compound relationships (e.g. BD VAT charged on Base + SD).
 * Returns factor as a Decimal such that:
 *   gross = net * (1 + factor)
 */
function computeEffectiveRateMultiplier(rules: TaxRateComponentRule[]): {
  totalFactor: Decimal;
  componentFactors: Map<TaxComponentCode, Decimal>;
} {
  const componentFactors = new Map<TaxComponentCode, Decimal>();
  for (const rule of rules) {
    const rateFrac = dec(rule.ratePercent).div(Decimal.HUNDRED, 12, "HALF_UP");
    let compoundBase = Decimal.ONE;
    if (rule.compoundOn && rule.compoundOn.length > 0) {
      for (const dep of rule.compoundOn) {
        const depFactor = componentFactors.get(dep);
        if (depFactor) {
          compoundBase = compoundBase.add(depFactor);
        }
      }
    }
    componentFactors.set(rule.componentCode, rateFrac.mul(compoundBase));
  }
  let totalFactor = Decimal.ZERO;
  for (const f of componentFactors.values()) {
    totalFactor = totalFactor.add(f);
  }
  return { totalFactor, componentFactors };
}

/**
 * Universal zero-float Global GST / Indirect Tax calculation engine.
 * Supports:
 * - Single & multi-component taxes (GST, HST, PST, QST, CGST/SGST/UTGST/IGST, Cess, SD, VAT, SST)
 * - Compound taxes (e.g. Bangladesh VAT on Base + SD)
 * - Tax-inclusive & tax-exclusive pricing
 * - Line-level & document-level rounding with exact residual reconciliation
 * - Reverse charge (offsetting output liability + input tax credit when creditable)
 * - Composition / Turnover Tax schemes (no ITC)
 * - Balanced double-entry journal postings
 */
export function calculateGlobalTax(req: GstCalculationRequest): GstCalculationResult {
  const mod = getTaxModule(req.countryCode);
  if (!mod) {
    throw new Error(`No tax localization module registered for country "${req.countryCode}"`);
  }
  const def = mod.definition;
  const currencyCode = (req.currencyCode ?? def.currencyCode).toUpperCase();
  const decimals = getCurrencyMinorUnits(currencyCode);
  const roundingMode = req.roundingMode ?? def.defaultRoundingMode;
  const roundingGranularity = req.roundingGranularity ?? def.defaultRoundingGranularity;

  const warnings: string[] = [];
  const calculatedLines: GstCalculatedLine[] = [];

  for (const line of req.lines) {
    const qty = dec(line.quantity);
    const unitAmt = dec(line.unitAmount);
    const discount = line.discountAmount ? dec(line.discountAmount) : Decimal.ZERO;
    const rawLineAmount = qty.mul(unitAmt).sub(discount);
    const lineAmount = rawLineAmount.isNegative() ? Decimal.ZERO : rawLineAmount;

    const pos = mod.resolvePlaceOfSupply(req, line.supplyType);
    if (pos.warnings && pos.warnings.length > 0) {
      warnings.push(...pos.warnings);
    }

    // 5-layer resolution order:
    // 1. transaction_override (import/export/RC)
    // 2. customer_exemption
    // 3. composition_scheme
    // 4. item_classification
    // 5. place_of_supply / country_baseline
    let classification: SupplyClassification = line.classification ?? "standard_rated";
    let resolutionLayer: GstCalculatedLine["resolutionLayer"] = line.classification
      ? "item_classification"
      : "country_baseline";

    if (req.customerExempt && req.direction === "sales") {
      classification = def.classifications.some((c) => c.code === "exempt")
        ? "exempt"
        : "zero_rated";
      resolutionLayer = "customer_exemption";
    } else if (req.isCompositionScheme && def.supportsCompositionScheme) {
      classification = "composition";
      resolutionLayer = "composition_scheme";
    } else if (pos.isExport) {
      classification = def.classifications.some((c) => c.code === "export_tax")
        ? "export_tax"
        : def.classifications.some((c) => c.code === "zero_rated")
          ? "zero_rated"
          : "gst_free";
      resolutionLayer = "transaction_override";
    } else if (req.isReverseCharge) {
      classification = "reverse_charge";
      resolutionLayer = "transaction_override";
    } else if (pos.isImport && def.classifications.some((c) => c.code === "import_tax")) {
      classification = "import_tax";
      resolutionLayer = "transaction_override";
    } else if (pos.isInterState && !line.classification) {
      resolutionLayer = "place_of_supply";
    }

    const classSpec = def.classifications.find((c) => c.code === classification) ?? {
      code: classification,
      label: classification,
      legalTerm: classification,
      description: "",
      chargesOutputTax: classification === "standard_rated" || classification === "reduced_rated",
      allowsInputTaxCredit: classification !== "exempt" && classification !== "input_taxed",
      reportedOnReturn: true,
    };

    const rateVersion = getEffectiveRateVersion({
      countryCode: def.countryCode,
      jurisdictionCode: pos.jurisdictionCode,
      supplyType: line.supplyType,
      classification,
      transactionScope: pos.transactionScope,
      documentDate: req.documentDate,
      customVersions: req.approvedRateVersions,
    });

    if (rateVersion?.verificationStatus === "requires_review") {
      warnings.push(
        `${def.countryCode} (${line.lineId}): Active rate "${rateVersion.label}" is flagged requires_review.`,
      );
    }

    let rules: TaxRateComponentRule[] = [];
    if (line.customComponentsOverride && line.customComponentsOverride.length > 0) {
      rules = line.customComponentsOverride;
      resolutionLayer = "transaction_override";
    } else if (mod.selectComponentsForLine) {
      const selected = mod.selectComponentsForLine({
        req,
        line,
        pos,
        classification,
        rateVersion,
      });
      rules = selected.components;
      if (selected.warnings && selected.warnings.length > 0) {
        warnings.push(...selected.warnings);
      }
    } else if (rateVersion) {
      rules = rateVersion.components;
    }

    // Honor item-level scalar rate override when single component applies
    if (line.itemRateOverride !== undefined && rules.length === 1) {
      rules = [{ ...rules[0], ratePercent: line.itemRateOverride }];
      resolutionLayer = "item_classification";
    }

    const { totalFactor, componentFactors } = computeEffectiveRateMultiplier(rules);
    const effectiveRatePercent = totalFactor.mul(Decimal.HUNDRED).round(4, roundingMode);

    let netAmount: Decimal;
    let grossAmount: Decimal;
    let lineTaxAmount: Decimal;

    if (req.pricingMode === "inclusive" && !totalFactor.isZero()) {
      grossAmount = lineAmount.round(decimals, roundingMode);
      const divisor = Decimal.ONE.add(totalFactor);
      netAmount = grossAmount
        .div(divisor, decimals + 8, roundingMode)
        .round(decimals, roundingMode);
      lineTaxAmount = grossAmount.sub(netAmount).round(decimals, roundingMode);
    } else {
      netAmount = lineAmount.round(decimals, roundingMode);
      lineTaxAmount = netAmount.mul(totalFactor).round(decimals, roundingMode);
      grossAmount = netAmount.add(lineTaxAmount).round(decimals, roundingMode);
    }

    // Compute exact per-component tax amounts (honoring compoundOn sequentially)
    const computedComponents: GstCalculatedComponent[] = [];
    const amountByCode = new Map<TaxComponentCode, Decimal>();
    const isLineReverseCharge = Boolean(req.isReverseCharge || classification === "reverse_charge");

    for (const rule of rules) {
      const spec = getComponentSpec(def, rule.componentCode);
      let taxableBase = netAmount;
      const isCompound = Boolean(rule.compoundOn && rule.compoundOn.length > 0);
      if (rule.compoundOn && rule.compoundOn.length > 0) {
        for (const dep of rule.compoundOn) {
          taxableBase = taxableBase.add(amountByCode.get(dep) ?? Decimal.ZERO);
        }
      }

      const rawCompTax =
        req.pricingMode === "inclusive" && !totalFactor.isZero()
          ? netAmount.mul(componentFactors.get(rule.componentCode) ?? Decimal.ZERO)
          : taxableBase.mul(dec(rule.ratePercent)).div(Decimal.HUNDRED, decimals + 8, roundingMode);

      const compTax = rawCompTax.round(decimals, roundingMode);
      amountByCode.set(rule.componentCode, compTax);

      // Determine ITC creditability
      const baseCreditable = line.itcEligibleOverride ?? rule.creditable;
      const allowsCredit =
        baseCreditable &&
        !req.isCompositionScheme &&
        classification !== "exempt" &&
        classification !== "input_taxed" &&
        classification !== "out_of_scope" &&
        classification !== "composition" &&
        !line.isPartiallyExemptRecipient;

      const creditableAmt =
        (req.direction === "purchases" || isLineReverseCharge) && allowsCredit
          ? compTax
          : Decimal.ZERO.round(decimals, roundingMode);
      const nonCreditableAmt =
        req.direction === "purchases" && !allowsCredit
          ? compTax
          : Decimal.ZERO.round(decimals, roundingMode);

      computedComponents.push({
        code: rule.componentCode,
        label: rule.labelOverride ?? spec.label,
        ratePercent: dec(rule.ratePercent).toString(),
        taxableBase: taxableBase.toFixed(decimals, roundingMode),
        taxAmount: compTax.toFixed(decimals, roundingMode),
        creditableAmount: creditableAmt.toFixed(decimals, roundingMode),
        nonCreditableAmount: nonCreditableAmt.toFixed(decimals, roundingMode),
        isReverseCharge: isLineReverseCharge,
        isCompound,
        outputAccountCode: spec.outputAccountCode,
        outputAccountName: spec.outputAccountName,
        inputAccountCode: spec.inputAccountCode,
        inputAccountName: spec.inputAccountName,
      });
    }

    // Reconcile inclusive-extraction rounding residual onto the largest component
    // so SUM(component.taxAmount) === lineTaxAmount exactly.
    if (computedComponents.length > 0 && req.pricingMode === "inclusive") {
      const compSum = sumDecimals(computedComponents.map((c) => c.taxAmount));
      const diff = lineTaxAmount.sub(compSum);
      if (!diff.isZero()) {
        let largestIdx = 0;
        let largestVal = dec(computedComponents[0].taxAmount).abs();
        for (let i = 1; i < computedComponents.length; i++) {
          const val = dec(computedComponents[i].taxAmount).abs();
          if (val.gt(largestVal)) {
            largestVal = val;
            largestIdx = i;
          }
        }
        const target = computedComponents[largestIdx];
        const adjusted = dec(target.taxAmount).add(diff).round(decimals, roundingMode);
        target.taxAmount = adjusted.toFixed(decimals, roundingMode);
        if (dec(target.creditableAmount).gt("0")) {
          target.creditableAmount = adjusted.toFixed(decimals, roundingMode);
        } else if (dec(target.nonCreditableAmount).gt("0")) {
          target.nonCreditableAmount = adjusted.toFixed(decimals, roundingMode);
        }
      }
    }

    const reconciledLineTax =
      computedComponents.length > 0
        ? sumDecimals(computedComponents.map((c) => c.taxAmount)).round(decimals, roundingMode)
        : Decimal.ZERO.round(decimals, roundingMode);
    if (req.pricingMode === "exclusive") {
      grossAmount = netAmount.add(reconciledLineTax).round(decimals, roundingMode);
    }

    const lineItc = sumDecimals(computedComponents.map((c) => c.creditableAmount)).round(
      decimals,
      roundingMode,
    );
    const lineNonCred = sumDecimals(computedComponents.map((c) => c.nonCreditableAmount)).round(
      decimals,
      roundingMode,
    );

    calculatedLines.push({
      lineId: line.lineId,
      description: line.description,
      supplyType: line.supplyType,
      classification,
      legalTerm: classSpec.legalTerm,
      resolutionLayer,
      jurisdictionCode: pos.jurisdictionCode,
      authorityAcronym: pos.authorityAcronym,
      placeOfSupplyRule: pos.ruleDescription,
      netAmount: netAmount.toFixed(decimals, roundingMode),
      taxAmount: reconciledLineTax.toFixed(decimals, roundingMode),
      grossAmount: grossAmount.toFixed(decimals, roundingMode),
      itcClaimableAmount: lineItc.toFixed(decimals, roundingMode),
      nonCreditableTaxAmount: lineNonCred.toFixed(decimals, roundingMode),
      effectiveRatePercent: effectiveRatePercent.toString(),
      isReverseCharge: isLineReverseCharge,
      hsnOrSacCode: line.hsnOrSacCode,
      returnBox: classSpec.returnBox,
      rateVersionIds: rateVersion ? [rateVersion.id] : [],
      components: computedComponents,
      warnings: [],
    });
  }

  // Aggregate document totals
  const netTotal = sumDecimals(calculatedLines.map((l) => l.netAmount)).round(
    decimals,
    roundingMode,
  );
  let taxTotal = sumDecimals(calculatedLines.map((l) => l.taxAmount)).round(decimals, roundingMode);
  const itcTotal = sumDecimals(calculatedLines.map((l) => l.itcClaimableAmount)).round(
    decimals,
    roundingMode,
  );
  const nonCreditableTaxTotal = sumDecimals(
    calculatedLines.map((l) => l.nonCreditableTaxAmount),
  ).round(decimals, roundingMode);

  // Aggregate by component code
  const compAgg = new Map<
    TaxComponentCode,
    { label: string; tax: Decimal; cred: Decimal; nonCred: Decimal }
  >();
  for (const line of calculatedLines) {
    for (const c of line.components) {
      const existing = compAgg.get(c.code);
      if (existing) {
        existing.tax = existing.tax.add(c.taxAmount);
        existing.cred = existing.cred.add(c.creditableAmount);
        existing.nonCred = existing.nonCred.add(c.nonCreditableAmount);
      } else {
        compAgg.set(c.code, {
          label: c.label,
          tax: dec(c.taxAmount),
          cred: dec(c.creditableAmount),
          nonCred: dec(c.nonCreditableAmount),
        });
      }
    }
  }

  // Document-level rounding option: adjust taxTotal if rounding at document level yields a 1-cent diff
  if (
    roundingGranularity === "document" &&
    calculatedLines.length > 0 &&
    req.pricingMode === "exclusive"
  ) {
    const docRateNetSum = sumDecimals(
      calculatedLines.map((l) =>
        dec(l.netAmount)
          .mul(dec(l.effectiveRatePercent))
          .div(Decimal.HUNDRED, decimals + 8, roundingMode),
      ),
    ).round(decimals, roundingMode);
    const diff = docRateNetSum.sub(taxTotal);
    if (!diff.isZero() && compAgg.size > 0) {
      const firstKey = Array.from(compAgg.keys())[0];
      const bucket = compAgg.get(firstKey)!;
      bucket.tax = bucket.tax.add(diff);
      taxTotal = docRateNetSum;
    }
  }

  const grossTotal = netTotal.add(taxTotal).round(decimals, roundingMode);
  const componentTotals = Array.from(compAgg.entries()).map(([code, v]) => ({
    code,
    label: v.label,
    taxAmount: v.tax.toFixed(decimals, roundingMode),
    creditableAmount: v.cred.toFixed(decimals, roundingMode),
    nonCreditableAmount: v.nonCred.toFixed(decimals, roundingMode),
  }));

  // Build balanced double-entry journal lines.
  // Collected tax and creditable input tax NEVER post to revenue/expense accounts.
  // Non-creditable tax on purchases rolls into expense/cost.
  const journalLines = buildJournalLines({
    def,
    direction: req.direction,
    isReverseCharge: Boolean(req.isReverseCharge),
    netTotal,
    taxTotal,
    grossTotal,
    calculatedLines,
    decimals,
    roundingMode,
  });

  const totalDebit = sumDecimals(journalLines.map((j) => j.debit)).round(decimals, roundingMode);
  const totalCredit = sumDecimals(journalLines.map((j) => j.credit)).round(decimals, roundingMode);
  const isJournalBalanced = totalDebit.eq(totalCredit);

  const primaryPos = mod.resolvePlaceOfSupply(req, req.lines[0]?.supplyType ?? "goods");
  const complianceFlags = mod.evaluateComplianceFlags
    ? mod.evaluateComplianceFlags(req, grossTotal.toFixed(decimals, roundingMode))
    : [];

  return {
    businessId: req.businessId,
    countryCode: def.countryCode,
    currencyCode,
    documentDate: req.documentDate,
    direction: req.direction,
    pricingMode: req.pricingMode,
    roundingMode,
    roundingGranularity,
    regimeType: def.primaryRegime,
    originJurisdictionCode: req.originJurisdictionCode,
    destinationJurisdictionCode: primaryPos.jurisdictionCode,
    isCrossBorder: primaryPos.isCrossBorder,
    isIntraState: primaryPos.isIntraState,
    isInterState: primaryPos.isInterState,
    isImport: primaryPos.isImport,
    isExport: primaryPos.isExport,
    isReverseCharge: Boolean(req.isReverseCharge),
    isCompositionScheme: Boolean(req.isCompositionScheme),
    netTotal: netTotal.toFixed(decimals, roundingMode),
    taxTotal: taxTotal.toFixed(decimals, roundingMode),
    grossTotal: grossTotal.toFixed(decimals, roundingMode),
    itcTotal: itcTotal.toFixed(decimals, roundingMode),
    nonCreditableTaxTotal: nonCreditableTaxTotal.toFixed(decimals, roundingMode),
    componentTotals,
    lines: calculatedLines,
    journalLines,
    isJournalBalanced,
    complianceFlags,
    warnings: Array.from(new Set(warnings)),
    localizationModuleVersion: def.moduleVersion,
  };
}

function buildJournalLines(params: {
  def: CountryRegimeDefinition;
  direction: "sales" | "purchases";
  isReverseCharge: boolean;
  netTotal: Decimal;
  taxTotal: Decimal;
  grossTotal: Decimal;
  calculatedLines: GstCalculatedLine[];
  decimals: number;
  roundingMode: "HALF_UP" | "HALF_EVEN" | "DOWN" | "UP";
}): GstJournalLine[] {
  const {
    def,
    direction,
    isReverseCharge,
    netTotal,
    taxTotal,
    grossTotal,
    calculatedLines,
    decimals,
    roundingMode,
  } = params;
  const zero = Decimal.ZERO.toFixed(decimals, roundingMode);
  const lines: GstJournalLine[] = [];

  if (direction === "sales") {
    if (isReverseCharge) {
      // Seller invoices net only; buyer self-assesses tax.
      lines.push({
        accountCode: "1100-AR",
        accountName: "Accounts Receivable / Cash",
        debit: netTotal.toFixed(decimals, roundingMode),
        credit: zero,
        memo: `${def.countryCode} Reverse Charge invoice (net only)`,
      });
      lines.push({
        accountCode: "4000-REV",
        accountName: "Sales Revenue (Excl. Tax)",
        debit: zero,
        credit: netTotal.toFixed(decimals, roundingMode),
        memo: "Revenue excluding collected indirect tax",
      });
      return lines;
    }

    lines.push({
      accountCode: "1100-AR",
      accountName: "Accounts Receivable / Cash",
      debit: grossTotal.toFixed(decimals, roundingMode),
      credit: zero,
      memo: "Gross customer receivable (net + tax)",
    });
    lines.push({
      accountCode: "4000-REV",
      accountName: "Sales Revenue (Excl. Tax)",
      debit: zero,
      credit: netTotal.toFixed(decimals, roundingMode),
      memo: "Revenue excludes collected indirect tax",
    });

    const outByAccount = new Map<string, { name: string; code: TaxComponentCode; amt: Decimal }>();
    for (const line of calculatedLines) {
      for (const c of line.components) {
        const amt = dec(c.taxAmount);
        if (amt.isZero()) continue;
        const prev = outByAccount.get(c.outputAccountCode);
        if (prev) prev.amt = prev.amt.add(amt);
        else
          outByAccount.set(c.outputAccountCode, { name: c.outputAccountName, code: c.code, amt });
      }
    }
    for (const [acct, entry] of outByAccount.entries()) {
      lines.push({
        accountCode: acct,
        accountName: entry.name,
        debit: zero,
        credit: entry.amt.toFixed(decimals, roundingMode),
        memo: `Output ${entry.code} liability collected`,
        componentCode: entry.code,
      });
    }
    return lines;
  }

  // Purchases
  if (isReverseCharge) {
    lines.push({
      accountCode: "5000-COGS",
      accountName: "Purchases / Operating Expense",
      debit: netTotal.toFixed(decimals, roundingMode),
      credit: zero,
      memo: "Net vendor charge (Reverse Charge)",
    });
    lines.push({
      accountCode: "2000-AP",
      accountName: "Accounts Payable",
      debit: zero,
      credit: netTotal.toFixed(decimals, roundingMode),
      memo: "Net payable to vendor (tax self-assessed)",
    });

    for (const line of calculatedLines) {
      for (const c of line.components) {
        const taxAmt = dec(c.taxAmount);
        if (taxAmt.isZero()) continue;
        const credAmt = dec(c.creditableAmount);
        const nonCredAmt = taxAmt.sub(credAmt);
        // Self-assessed output liability
        lines.push({
          accountCode: c.outputAccountCode,
          accountName: c.outputAccountName,
          debit: zero,
          credit: taxAmt.toFixed(decimals, roundingMode),
          memo: `Self-assessed ${c.code} Reverse Charge liability`,
          componentCode: c.code,
        });
        // Offsetting ITC asset (if creditable)
        if (credAmt.gt("0")) {
          lines.push({
            accountCode: c.inputAccountCode,
            accountName: c.inputAccountName,
            debit: credAmt.toFixed(decimals, roundingMode),
            credit: zero,
            memo: `Reverse Charge ${c.code} input tax credit`,
            componentCode: c.code,
          });
        }
        // Non-creditable portion rolls into expense/cost
        if (nonCredAmt.gt("0")) {
          lines.push({
            accountCode: "5050-TAX-COST",
            accountName: "Non-Creditable Indirect Tax Cost",
            debit: nonCredAmt.toFixed(decimals, roundingMode),
            credit: zero,
            memo: `Non-creditable Reverse Charge ${c.code} cost`,
            componentCode: c.code,
          });
        }
      }
    }
    return lines;
  }

  // Standard purchase
  lines.push({
    accountCode: "5000-COGS",
    accountName: "Purchases / Inventory / Expense",
    debit: netTotal.toFixed(decimals, roundingMode),
    credit: zero,
    memo: "Net purchase cost (excl. creditable tax)",
  });

  const inByAccount = new Map<string, { name: string; code: TaxComponentCode; amt: Decimal }>();
  let nonCreditableRollup = Decimal.ZERO;

  for (const line of calculatedLines) {
    for (const c of line.components) {
      const cred = dec(c.creditableAmount);
      const nonCred = dec(c.nonCreditableAmount);
      if (cred.gt("0")) {
        const prev = inByAccount.get(c.inputAccountCode);
        if (prev) prev.amt = prev.amt.add(cred);
        else
          inByAccount.set(c.inputAccountCode, {
            name: c.inputAccountName,
            code: c.code,
            amt: cred,
          });
      }
      if (nonCred.gt("0")) {
        nonCreditableRollup = nonCreditableRollup.add(nonCred);
      }
    }
  }

  for (const [acct, entry] of inByAccount.entries()) {
    lines.push({
      accountCode: acct,
      accountName: entry.name,
      debit: entry.amt.toFixed(decimals, roundingMode),
      credit: zero,
      memo: `Creditable ${entry.code} input tax asset`,
      componentCode: entry.code,
    });
  }

  if (nonCreditableRollup.gt("0")) {
    lines.push({
      accountCode: "5050-TAX-COST",
      accountName: "Non-Creditable Indirect Tax Cost",
      debit: nonCreditableRollup.toFixed(decimals, roundingMode),
      credit: zero,
      memo: "Non-creditable tax (PST / SST / Exempt / Composition) capitalized into cost",
    });
  }

  // Accounts Payable credits gross total (only if tax wasn't zeroed incorrectly)
  const expectedAp = taxTotal.isZero() ? netTotal : grossTotal;
  lines.push({
    accountCode: "2000-AP",
    accountName: "Accounts Payable",
    debit: zero,
    credit: expectedAp.toFixed(decimals, roundingMode),
    memo: "Gross vendor payable",
  });

  return lines;
}

/** Freezes an immutable tax calculation snapshot attached to a posted ERP document. */
export function buildGstDocumentSnapshot(params: {
  id: string;
  documentNumber: string;
  documentType: GstDocumentSnapshot["documentType"];
  result: GstCalculationResult;
  frozenAt?: string;
}): GstDocumentSnapshot {
  const { result } = params;
  const rateVersionIds = Array.from(new Set(result.lines.flatMap((l) => l.rateVersionIds)));
  return {
    id: params.id,
    businessId: result.businessId,
    documentNumber: params.documentNumber,
    documentType: params.documentType,
    documentDate: result.documentDate,
    countryCode: result.countryCode,
    currencyCode: result.currencyCode,
    direction: result.direction,
    regimeType: result.regimeType,
    localizationModuleVersion: result.localizationModuleVersion,
    netTotal: result.netTotal,
    taxTotal: result.taxTotal,
    grossTotal: result.grossTotal,
    itcTotal: result.itcTotal,
    nonCreditableTaxTotal: result.nonCreditableTaxTotal,
    isReverseCharge: result.isReverseCharge,
    isCompositionScheme: result.isCompositionScheme,
    originJurisdictionCode: result.originJurisdictionCode,
    destinationJurisdictionCode: result.destinationJurisdictionCode,
    components: result.componentTotals.map((c) => ({ ...c })),
    rateVersionIds,
    frozenAt: params.frozenAt ?? new Date().toISOString(),
    result,
  };
}

/**
 * Shared cross-module ERP adapter so POS, Sales, Checkout, Purchases, AP/AR,
 * Invoices, Receipts, Costing, GL, Reports, and E-Commerce call one engine.
 */
export function computeErpTaxSummary(req: GstCalculationRequest) {
  const calc = calculateGlobalTax(req);
  return {
    netAmount: calc.netTotal,
    taxAmount: calc.taxTotal,
    grossAmount: calc.grossTotal,
    itcClaimableAmount: calc.itcTotal,
    nonCreditableTaxCost: calc.nonCreditableTaxTotal,
    currencyCode: calc.currencyCode,
    components: calc.componentTotals,
    journalLines: calc.journalLines,
    isJournalBalanced: calc.isJournalBalanced,
    complianceFlags: calc.complianceFlags,
    warnings: calc.warnings,
  };
}

/* -------------------------------------------------------------------------- */
/* Country Return Reporting Aggregators                                       */
/* -------------------------------------------------------------------------- */

export function aggregateAuBas(snapshots: GstDocumentSnapshot[]) {
  const au = snapshots.filter((s) => s.countryCode === "AU");
  let g1 = Decimal.ZERO;
  let g2 = Decimal.ZERO;
  let g3 = Decimal.ZERO;
  let g4 = Decimal.ZERO;
  let label1A = Decimal.ZERO;
  let label1B = Decimal.ZERO;

  for (const s of au) {
    if (s.direction === "sales") {
      g1 = g1.add(s.netTotal);
      label1A = label1A.add(s.taxTotal);
      for (const l of s.result.lines) {
        if (l.classification === "export_tax") g2 = g2.add(l.netAmount);
        if (l.classification === "gst_free") g3 = g3.add(l.netAmount);
        if (l.classification === "input_taxed") g4 = g4.add(l.netAmount);
      }
    } else {
      label1B = label1B.add(s.itcTotal);
    }
  }
  return {
    g1TotalSales: g1.toFixed(2),
    g2Exports: g2.toFixed(2),
    g3GstFree: g3.toFixed(2),
    g4InputTaxed: g4.toFixed(2),
    label1AGstOnSales: label1A.toFixed(2),
    label1BGstOnPurchases: label1B.toFixed(2),
    netGstPayable: label1A.sub(label1B).toFixed(2),
  };
}

export function aggregateInGstr(snapshots: GstDocumentSnapshot[]) {
  const india = snapshots.filter((s) => s.countryCode === "IN");
  const totals: Record<string, Decimal> = {
    CGST: Decimal.ZERO,
    SGST: Decimal.ZERO,
    UTGST: Decimal.ZERO,
    IGST: Decimal.ZERO,
    CESS: Decimal.ZERO,
  };
  let itcEligible = Decimal.ZERO;
  let reverseChargeTax = Decimal.ZERO;
  let taxableSales = Decimal.ZERO;

  for (const s of india) {
    if (s.direction === "sales") {
      taxableSales = taxableSales.add(s.netTotal);
      for (const c of s.components) {
        if (totals[c.code]) totals[c.code] = totals[c.code].add(c.taxAmount);
      }
    } else {
      itcEligible = itcEligible.add(s.itcTotal);
    }
    if (s.isReverseCharge) {
      reverseChargeTax = reverseChargeTax.add(s.taxTotal);
    }
  }
  return {
    taxableSales: taxableSales.toFixed(2),
    cgstOutput: totals.CGST.toFixed(2),
    sgstOutput: totals.SGST.toFixed(2),
    utgstOutput: totals.UTGST.toFixed(2),
    igstOutput: totals.IGST.toFixed(2),
    cessOutput: totals.CESS.toFixed(2),
    reverseChargeTax: reverseChargeTax.toFixed(2),
    itcEligible: itcEligible.toFixed(2),
  };
}

export function aggregateCaReturns(snapshots: GstDocumentSnapshot[]) {
  const ca = snapshots.filter((s) => s.countryCode === "CA");
  const output: Record<string, Decimal> = {
    GST: Decimal.ZERO,
    HST: Decimal.ZERO,
    QST: Decimal.ZERO,
    PST: Decimal.ZERO,
  };
  let itcFederal = Decimal.ZERO;
  let itcQst = Decimal.ZERO;
  let nonCreditablePst = Decimal.ZERO;

  for (const s of ca) {
    if (s.direction === "sales") {
      for (const c of s.components) {
        if (output[c.code]) output[c.code] = output[c.code].add(c.taxAmount);
      }
    } else {
      for (const c of s.components) {
        if (c.code === "GST" || c.code === "HST") itcFederal = itcFederal.add(c.creditableAmount);
        if (c.code === "QST") itcQst = itcQst.add(c.creditableAmount);
        if (c.code === "PST") nonCreditablePst = nonCreditablePst.add(c.nonCreditableAmount);
      }
    }
  }
  return {
    gstCollected: output.GST.toFixed(2),
    hstCollected: output.HST.toFixed(2),
    qstCollected: output.QST.toFixed(2),
    pstCollected: output.PST.toFixed(2),
    itcGstHst: itcFederal.toFixed(2),
    itcQst: itcQst.toFixed(2),
    nonCreditablePstCost: nonCreditablePst.toFixed(2),
  };
}

export function aggregateBdMushak91(snapshots: GstDocumentSnapshot[]) {
  const bd = snapshots.filter((s) => s.countryCode === "BD");
  let note1ZeroRated = Decimal.ZERO;
  let note3Exempt = Decimal.ZERO;
  let note4Standard = Decimal.ZERO;
  let note7Reduced = Decimal.ZERO;
  let sdPayable = Decimal.ZERO;
  let vatOutput = Decimal.ZERO;
  let inputRebate = Decimal.ZERO;

  for (const s of bd) {
    if (s.direction === "sales") {
      for (const l of s.result.lines) {
        if (l.classification === "zero_rated" || l.classification === "export_tax") {
          note1ZeroRated = note1ZeroRated.add(l.netAmount);
        } else if (l.classification === "exempt") {
          note3Exempt = note3Exempt.add(l.netAmount);
        } else if (l.classification === "standard_rated") {
          note4Standard = note4Standard.add(l.netAmount);
        } else if (l.classification === "reduced_rated") {
          note7Reduced = note7Reduced.add(l.netAmount);
        }
        for (const c of l.components) {
          if (c.code === "SD") sdPayable = sdPayable.add(c.taxAmount);
          if (c.code === "VAT") vatOutput = vatOutput.add(c.taxAmount);
        }
      }
    } else {
      inputRebate = inputRebate.add(s.itcTotal);
    }
  }
  return {
    note1ZeroRated: note1ZeroRated.toFixed(2),
    note3Exempt: note3Exempt.toFixed(2),
    note4Standard: note4Standard.toFixed(2),
    note7Reduced: note7Reduced.toFixed(2),
    sdPayable: sdPayable.toFixed(2),
    vatOutput: vatOutput.toFixed(2),
    inputTaxRebate: inputRebate.toFixed(2),
    netVatPayable: vatOutput.sub(inputRebate).toFixed(2),
  };
}

export function aggregateSgGstF5(snapshots: GstDocumentSnapshot[]) {
  const sg = snapshots.filter((s) => s.countryCode === "SG");
  let box1Standard = Decimal.ZERO;
  let box2ZeroRated = Decimal.ZERO;
  let box3Exempt = Decimal.ZERO;
  let box5Purchases = Decimal.ZERO;
  let box6OutputTax = Decimal.ZERO;
  let box7InputTax = Decimal.ZERO;
  let box14ReverseCharge = Decimal.ZERO;

  for (const s of sg) {
    if (s.direction === "sales") {
      box6OutputTax = box6OutputTax.add(s.taxTotal);
      for (const l of s.result.lines) {
        if (l.classification === "standard_rated") box1Standard = box1Standard.add(l.netAmount);
        if (l.classification === "zero_rated" || l.classification === "export_tax") {
          box2ZeroRated = box2ZeroRated.add(l.netAmount);
        }
        if (l.classification === "exempt") box3Exempt = box3Exempt.add(l.netAmount);
      }
    } else {
      box5Purchases = box5Purchases.add(s.netTotal);
      box7InputTax = box7InputTax.add(s.itcTotal);
    }
    if (s.isReverseCharge) {
      box14ReverseCharge = box14ReverseCharge.add(s.netTotal);
    }
  }
  return {
    box1StandardRated: box1Standard.toFixed(2),
    box2ZeroRated: box2ZeroRated.toFixed(2),
    box3Exempt: box3Exempt.toFixed(2),
    box4TotalSupplies: box1Standard.add(box2ZeroRated).add(box3Exempt).toFixed(2),
    box5TaxablePurchases: box5Purchases.toFixed(2),
    box6OutputTaxDue: box6OutputTax.toFixed(2),
    box7InputTaxClaimed: box7InputTax.toFixed(2),
    box8NetGstPayable: box6OutputTax.sub(box7InputTax).toFixed(2),
    box14ReverseChargeValue: box14ReverseCharge.toFixed(2),
  };
}

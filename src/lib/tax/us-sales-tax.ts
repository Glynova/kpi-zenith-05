export type UsComponentType = "STATE" | "COUNTY" | "CITY" | "SPECIAL_DISTRICT";
export type UsSourcingRule = "ORIGIN" | "DESTINATION";
export type UsProductTaxCategory =
  | "TAXABLE_GOODS"
  | "EXEMPT_GROCERY"
  | "CLOTHING_EXEMPT"
  | "DIGITAL_GOODS_SAAS"
  | "NON_TAXABLE_SERVICE";

export type UsTaxComponent = {
  id: string;
  componentType: UsComponentType;
  label: string;
  ratePercent: number;
  isActive: boolean;
  sortOrder: number;
};

export type UsTaxGroup = {
  id: string;
  name: string;
  stateCode: string;
  city?: string;
  county?: string;
  postalCode?: string;
  presetKey?: string;
  sourcingRule: UsSourcingRule;
  combinedRate: number;
  isActive: boolean;
  isDefault: boolean;
  components: UsTaxComponent[];
};

export type UsTenantTaxSettings = {
  countryCode: "US";
  stateCode: string;
  city: string;
  county: string;
  postalCode: string;
  sourcingRule: UsSourcingRule;
  taxInclusivePricing: boolean;
  presetKey: string;
  defaultTaxGroupId: string;
  activeGroup: UsTaxGroup;
};

export type UsTaxPreset = {
  key: string;
  label: string;
  shortDescription: string;
  stateCode: string;
  sourcingRule: UsSourcingRule;
  groupName: string;
  components: Array<{
    componentType: UsComponentType;
    label: string;
    ratePercent: number;
  }>;
};

export const US_COMPLIANCE_DISCLAIMER =
  "U.S. sales tax rates vary across over 10,000 state, county, city, and special district jurisdictions. Verify your exact street-level rate with your state Department of Revenue before going live.";

export const US_COMPONENT_TYPE_LABELS: Record<UsComponentType, string> = {
  STATE: "State",
  COUNTY: "County",
  CITY: "City",
  SPECIAL_DISTRICT: "Special District",
};

export const US_PRODUCT_TAX_CATEGORIES: Array<{
  code: UsProductTaxCategory;
  label: string;
  helpText: string;
}> = [
  {
    code: "TAXABLE_GOODS",
    label: "Taxable Goods",
    helpText: "Standard retail items taxed at the full combined rate.",
  },
  {
    code: "EXEMPT_GROCERY",
    label: "Exempt Grocery",
    helpText: "Unprepared food exempt in states like TX, CA, NY, and FL.",
  },
  {
    code: "CLOTHING_EXEMPT",
    label: "Exempt Clothing",
    helpText: "Qualifying apparel exempt in states such as NY, PA, and NJ.",
  },
  {
    code: "DIGITAL_GOODS_SAAS",
    label: "Digital Goods / SaaS",
    helpText: "Software downloads or subscriptions (rules vary by state).",
  },
  {
    code: "NON_TAXABLE_SERVICE",
    label: "Non-Taxable Service",
    helpText: "Professional or labor services exempt in most jurisdictions.",
  },
];

export const US_NO_SALES_TAX_STATES = new Set(["OR", "DE", "MT", "NH", "AK"]);

export const US_ORIGIN_SOURCING_STATES = new Set([
  "AZ",
  "CA",
  "IL",
  "MS",
  "MO",
  "OH",
  "PA",
  "TN",
  "TX",
  "UT",
  "VA",
]);

const GROCERY_EXEMPT_STATES = new Set([
  "AZ",
  "CA",
  "CO",
  "CT",
  "DC",
  "FL",
  "GA",
  "IA",
  "IN",
  "KY",
  "LA",
  "MA",
  "MD",
  "ME",
  "MI",
  "MN",
  "NC",
  "ND",
  "NE",
  "NJ",
  "NM",
  "NV",
  "NY",
  "OH",
  "PA",
  "RI",
  "SC",
  "TX",
  "VT",
  "WA",
  "WI",
  "WV",
  "WY",
]);

const CLOTHING_EXEMPT_STATES = new Set(["MA", "MN", "NJ", "NY", "PA", "RI", "VT"]);

export const US_STATES: Array<{ code: string; name: string }> = [
  { code: "AL", name: "Alabama" },
  { code: "AK", name: "Alaska" },
  { code: "AZ", name: "Arizona" },
  { code: "AR", name: "Arkansas" },
  { code: "CA", name: "California" },
  { code: "CO", name: "Colorado" },
  { code: "CT", name: "Connecticut" },
  { code: "DE", name: "Delaware" },
  { code: "DC", name: "District of Columbia" },
  { code: "FL", name: "Florida" },
  { code: "GA", name: "Georgia" },
  { code: "HI", name: "Hawaii" },
  { code: "ID", name: "Idaho" },
  { code: "IL", name: "Illinois" },
  { code: "IN", name: "Indiana" },
  { code: "IA", name: "Iowa" },
  { code: "KS", name: "Kansas" },
  { code: "KY", name: "Kentucky" },
  { code: "LA", name: "Louisiana" },
  { code: "ME", name: "Maine" },
  { code: "MD", name: "Maryland" },
  { code: "MA", name: "Massachusetts" },
  { code: "MI", name: "Michigan" },
  { code: "MN", name: "Minnesota" },
  { code: "MS", name: "Mississippi" },
  { code: "MO", name: "Missouri" },
  { code: "MT", name: "Montana" },
  { code: "NE", name: "Nebraska" },
  { code: "NV", name: "Nevada" },
  { code: "NH", name: "New Hampshire" },
  { code: "NJ", name: "New Jersey" },
  { code: "NM", name: "New Mexico" },
  { code: "NY", name: "New York" },
  { code: "NC", name: "North Carolina" },
  { code: "ND", name: "North Dakota" },
  { code: "OH", name: "Ohio" },
  { code: "OK", name: "Oklahoma" },
  { code: "OR", name: "Oregon" },
  { code: "PA", name: "Pennsylvania" },
  { code: "RI", name: "Rhode Island" },
  { code: "SC", name: "South Carolina" },
  { code: "SD", name: "South Dakota" },
  { code: "TN", name: "Tennessee" },
  { code: "TX", name: "Texas" },
  { code: "UT", name: "Utah" },
  { code: "VT", name: "Vermont" },
  { code: "VA", name: "Virginia" },
  { code: "WA", name: "Washington" },
  { code: "WV", name: "West Virginia" },
  { code: "WI", name: "Wisconsin" },
  { code: "WY", name: "Wyoming" },
];

export const US_TAX_PRESETS: UsTaxPreset[] = [
  {
    key: "tx_major_metro",
    label: "Texas — Major Metro Preset (8.25%)",
    shortDescription: "6.25% State + 1.00% City + 1.00% Transit (Origin · editable sample)",
    stateCode: "TX",
    sourcingRule: "ORIGIN",
    groupName: "Texas Major Metro Retail (8.25%)",
    components: [
      { componentType: "STATE", label: "Texas State Sales Tax", ratePercent: 6.25 },
      { componentType: "CITY", label: "City Sales Tax", ratePercent: 1.0 },
      { componentType: "SPECIAL_DISTRICT", label: "Transit Authority District", ratePercent: 1.0 },
    ],
  },
  {
    key: "ca_base_district",
    label: "California — Base + 1.00% District Preset (8.25%)",
    shortDescription: "7.25% State + 1.00% Local District (Destination · editable sample)",
    stateCode: "CA",
    sourcingRule: "DESTINATION",
    groupName: "California Base + District (8.25%)",
    components: [
      { componentType: "STATE", label: "California State Sales Tax", ratePercent: 7.25 },
      { componentType: "SPECIAL_DISTRICT", label: "Local District Tax", ratePercent: 1.0 },
    ],
  },
  {
    key: "ny_nyc_combined",
    label: "New York — NYC Combined Preset (8.875%)",
    shortDescription: "4.00% State + 4.50% City + 0.375% MCTD (Destination · editable sample)",
    stateCode: "NY",
    sourcingRule: "DESTINATION",
    groupName: "NYC Combined Sales Tax (8.875%)",
    components: [
      { componentType: "STATE", label: "New York State Sales Tax", ratePercent: 4.0 },
      { componentType: "CITY", label: "New York City Sales Tax", ratePercent: 4.5 },
      { componentType: "SPECIAL_DISTRICT", label: "MCTD Surcharge", ratePercent: 0.375 },
    ],
  },
  {
    key: "no_sales_tax",
    label: "No Sales Tax State Preset (0.00% — OR, DE, MT, NH, AK)",
    shortDescription: "0.00% State — no statewide general sales tax (editable sample)",
    stateCode: "OR",
    sourcingRule: "ORIGIN",
    groupName: "No Sales Tax State (0.00%)",
    components: [{ componentType: "STATE", label: "State Sales Tax", ratePercent: 0 }],
  },
  {
    key: "custom_us",
    label: "Custom U.S. Jurisdiction",
    shortDescription: "Start with blank State, County, City, and Special District rates.",
    stateCode: "",
    sourcingRule: "DESTINATION",
    groupName: "Custom U.S. Sales Tax",
    components: [
      { componentType: "STATE", label: "State Sales Tax", ratePercent: 0 },
      { componentType: "COUNTY", label: "County Sales Tax", ratePercent: 0 },
      { componentType: "CITY", label: "City Sales Tax", ratePercent: 0 },
      { componentType: "SPECIAL_DISTRICT", label: "Special District Tax", ratePercent: 0 },
    ],
  },
];

export function roundHalfUp2(value: number): number {
  const n = Number(value) || 0;
  const sign = n < 0 ? -1 : 1;
  return (sign * Math.floor(Math.abs(n) * 100 + 0.5 + 1e-9)) / 100;
}

export function roundRate5(value: number): number {
  const n = Math.max(0, Math.min(100, Number(value) || 0));
  return Math.round(n * 100000) / 100000;
}

export function computeCombinedRate(
  components: Array<Pick<UsTaxComponent, "ratePercent" | "isActive">>,
): number {
  const sum = components
    .filter((c) => c.isActive !== false)
    .reduce((acc, c) => acc + Math.max(0, Number(c.ratePercent) || 0), 0);
  return roundRate5(sum);
}

export function formatUsRatePercent(rate: number): string {
  const clean = roundRate5(rate);
  if (Number.isInteger(clean)) return `${clean.toFixed(2)}%`;
  const text = clean.toFixed(3).replace(/0$/, "");
  return `${text}%`;
}

export function resolveRecommendedUsPresetForState(stateCode?: string | null): string {
  const code = (stateCode ?? "").trim().toUpperCase();
  if (!code) return "custom_us";
  if (US_NO_SALES_TAX_STATES.has(code)) return "no_sales_tax";
  if (code === "TX") return "tx_major_metro";
  if (code === "CA") return "ca_base_district";
  if (code === "NY") return "ny_nyc_combined";
  return "custom_us";
}

export function buildUsTaxSettingsFromPreset(
  presetKey: string,
  overrides?: Partial<{
    stateCode: string;
    city: string;
    county: string;
    postalCode: string;
    sourcingRule: UsSourcingRule;
    groupName: string;
  }>,
): UsTenantTaxSettings {
  const preset = US_TAX_PRESETS.find((p) => p.key === presetKey) ?? US_TAX_PRESETS[4];
  const stateCode = (overrides?.stateCode || preset.stateCode || "").toUpperCase();
  const sourcingRule: UsSourcingRule =
    overrides?.sourcingRule ??
    (stateCode && US_NO_SALES_TAX_STATES.has(stateCode) ? "ORIGIN" : preset.sourcingRule);
  const components: UsTaxComponent[] = preset.components.map((c, idx) => ({
    id: `${preset.key}-${c.componentType.toLowerCase()}-${idx + 1}`,
    componentType: c.componentType,
    label: c.label,
    ratePercent: roundRate5(c.ratePercent),
    isActive: true,
    sortOrder: idx + 1,
  }));
  const combinedRate = computeCombinedRate(components);
  const locationLabel = [overrides?.city?.trim(), stateCode].filter(Boolean).join(", ");
  const groupName =
    overrides?.groupName?.trim() ||
    (preset.key === "custom_us" && locationLabel
      ? `${locationLabel} (${formatUsRatePercent(combinedRate)})`
      : preset.groupName);

  const groupId = `us-group-${preset.key}`;
  return {
    countryCode: "US",
    stateCode,
    city: overrides?.city?.trim() ?? "",
    county: overrides?.county?.trim() ?? "",
    postalCode: overrides?.postalCode?.trim() ?? "",
    sourcingRule,
    taxInclusivePricing: false,
    presetKey: preset.key,
    defaultTaxGroupId: groupId,
    activeGroup: {
      id: groupId,
      name: groupName,
      stateCode,
      city: overrides?.city?.trim() ?? "",
      county: overrides?.county?.trim() ?? "",
      postalCode: overrides?.postalCode?.trim() ?? "",
      presetKey: preset.key,
      sourcingRule,
      combinedRate,
      isActive: true,
      isDefault: true,
      components,
    },
  };
}

export function createBlankUsTaxSettings(stateCode = ""): UsTenantTaxSettings {
  return buildUsTaxSettingsFromPreset("custom_us", { stateCode });
}

export function isItemTaxableInUs(
  category: UsProductTaxCategory | string | null | undefined,
  stateCode?: string | null,
): boolean {
  const state = (stateCode ?? "").trim().toUpperCase();
  if (state && US_NO_SALES_TAX_STATES.has(state)) return false;
  const cat = (category || "TAXABLE_GOODS").toUpperCase();
  if (cat === "NON_TAXABLE_SERVICE") return false;
  if (cat === "EXEMPT_GROCERY") {
    return state ? !GROCERY_EXEMPT_STATES.has(state) : false;
  }
  if (cat === "CLOTHING_EXEMPT") {
    return state ? !CLOTHING_EXEMPT_STATES.has(state) : false;
  }
  return true;
}

export function resolveEffectiveSourcingState(
  settings: Pick<UsTenantTaxSettings, "stateCode" | "sourcingRule">,
  destinationStateCode?: string | null,
): { sourcingRule: UsSourcingRule; stateCode: string } {
  const dest = (destinationStateCode ?? "").trim().toUpperCase();
  if (settings.sourcingRule === "DESTINATION" && dest) {
    return { sourcingRule: "DESTINATION", stateCode: dest };
  }
  return {
    sourcingRule: settings.sourcingRule,
    stateCode: (settings.stateCode || dest || "").toUpperCase(),
  };
}

export type UsOrderLineInput = {
  itemId: string;
  name: string;
  lineTotalAfterDiscount: number;
  taxabilityCategory?: UsProductTaxCategory | string | null;
};

export type UsComputedComponentLine = {
  componentType: UsComponentType;
  label: string;
  ratePercent: number;
  grossAmount: number;
  exemptAmount: number;
  taxableAmount: number;
  taxAmount: number;
  sourcingRule: UsSourcingRule;
  stateCode: string;
  taxExempt: boolean;
  exemptionCertificateNo: string | null;
};

export type UsOrderTaxResult = {
  grossAmount: number;
  exemptAmount: number;
  taxableAmount: number;
  combinedRate: number;
  totalTax: number;
  sourcingRule: UsSourcingRule;
  effectiveStateCode: string;
  taxExempt: boolean;
  exemptionCertificateNo: string | null;
  components: UsComputedComponentLine[];
  receiptLines: Array<{
    code: string;
    label: string;
    rate?: number;
    amount: number;
    isSubtotalSummary?: boolean;
  }>;
};

export function calculateUsOrderSalesTax(input: {
  settings: UsTenantTaxSettings;
  lines: UsOrderLineInput[];
  destinationStateCode?: string | null;
  taxExempt?: boolean;
  exemptionCertificateNo?: string | null;
}): UsOrderTaxResult {
  const { sourcingRule, stateCode } = resolveEffectiveSourcingState(
    input.settings,
    input.destinationStateCode,
  );
  const activeComponents = (input.settings.activeGroup?.components ?? []).filter(
    (c) => c.isActive !== false && Number(c.ratePercent) >= 0,
  );
  const combinedRate = computeCombinedRate(activeComponents);
  const certNo = input.exemptionCertificateNo?.trim() || null;
  const orderExempt = Boolean(input.taxExempt) || combinedRate <= 0;

  let grossAmount = 0;
  let taxableAmount = 0;
  let exemptAmount = 0;

  for (const line of input.lines) {
    const amt = Math.max(0, Number(line.lineTotalAfterDiscount) || 0);
    grossAmount += amt;
    if (orderExempt || !isItemTaxableInUs(line.taxabilityCategory, stateCode)) {
      exemptAmount += amt;
    } else {
      taxableAmount += amt;
    }
  }

  grossAmount = roundHalfUp2(grossAmount);
  taxableAmount = roundHalfUp2(taxableAmount);
  exemptAmount = roundHalfUp2(Math.max(0, grossAmount - taxableAmount));

  const totalTax = orderExempt ? 0 : roundHalfUp2((taxableAmount * combinedRate) / 100);

  // Allocate component taxes with half-up rounding and reconcile any 1-cent drift on the largest component.
  const computedComponents: UsComputedComponentLine[] = activeComponents.map((comp) => ({
    componentType: comp.componentType,
    label: comp.label,
    ratePercent: roundRate5(comp.ratePercent),
    grossAmount,
    exemptAmount,
    taxableAmount,
    taxAmount: orderExempt ? 0 : roundHalfUp2((taxableAmount * comp.ratePercent) / 100),
    sourcingRule,
    stateCode,
    taxExempt: Boolean(input.taxExempt),
    exemptionCertificateNo: input.taxExempt ? certNo : null,
  }));

  if (!orderExempt && computedComponents.length > 0) {
    const allocatedSum = roundHalfUp2(computedComponents.reduce((sum, c) => sum + c.taxAmount, 0));
    const diff = roundHalfUp2(totalTax - allocatedSum);
    if (Math.abs(diff) >= 0.01) {
      let targetIdx = 0;
      for (let i = 1; i < computedComponents.length; i++) {
        if (computedComponents[i].ratePercent > computedComponents[targetIdx].ratePercent) {
          targetIdx = i;
        }
      }
      computedComponents[targetIdx].taxAmount = roundHalfUp2(
        Math.max(0, computedComponents[targetIdx].taxAmount + diff),
      );
    }
  }

  // Receipt & invoice breakdown: show BOTH the combined Sales Tax line AND each active stacked component.
  const receiptLines: UsOrderTaxResult["receiptLines"] = [];
  if (input.taxExempt) {
    receiptLines.push({
      code: "US_EXEMPT",
      label: certNo ? `Sales Tax (Exempt · ${certNo})` : "Sales Tax (Exempt)",
      rate: 0,
      amount: 0,
      isSubtotalSummary: true,
    });
  } else {
    receiptLines.push({
      code: "US_COMBINED",
      label: `Sales Tax (${formatUsRatePercent(combinedRate)})`,
      rate: combinedRate,
      amount: totalTax,
      isSubtotalSummary: true,
    });
    for (const c of computedComponents) {
      if (c.ratePercent <= 0 && c.taxAmount <= 0) continue;
      receiptLines.push({
        code: `US_${c.componentType}`,
        label: `  ${c.label} (${formatUsRatePercent(c.ratePercent)})`,
        rate: c.ratePercent,
        amount: c.taxAmount,
      });
    }
  }

  return {
    grossAmount,
    exemptAmount,
    taxableAmount,
    combinedRate,
    totalTax,
    sourcingRule,
    effectiveStateCode: stateCode,
    taxExempt: Boolean(input.taxExempt),
    exemptionCertificateNo: input.taxExempt ? certNo : null,
    components: computedComponents,
    receiptLines,
  };
}

export type UsTaxLineRecord = {
  documentId: string;
  documentDate: string;
  componentType: UsComponentType;
  label: string;
  ratePercent: number;
  grossAmount: number;
  exemptAmount: number;
  taxableAmount: number;
  taxAmount: number;
  sourcingRule: UsSourcingRule;
  stateCode?: string | null;
  taxExempt?: boolean;
};

export type UsTaxSummaryRow = {
  componentType: UsComponentType;
  label: string;
  ratePercent: number;
  transactionCount: number;
  taxableSales: number;
  taxCollected: number;
};

export type UsTaxSummaryReport = {
  grossSales: number;
  exemptSales: number;
  taxableSales: number;
  stateTaxCollected: number;
  localTaxCollected: number;
  totalTaxCollected: number;
  transactionCount: number;
  byComponent: UsTaxSummaryRow[];
};

export function aggregateUsSalesTaxSummary(
  records: UsTaxLineRecord[],
  startDate?: string,
  endDate?: string,
): UsTaxSummaryReport {
  const filtered = records.filter((r) => {
    const d = String(r.documentDate ?? "").slice(0, 10);
    if (startDate && d < startDate) return false;
    if (endDate && d > endDate) return false;
    return true;
  });

  // Deduplicate document-level gross/exempt/taxable totals so multi-component sales aren't double-counted.
  const docMap = new Map<string, { gross: number; exempt: number; taxable: number }>();
  const compMap = new Map<string, UsTaxSummaryRow & { docs: Set<string> }>();

  let stateTaxCollected = 0;
  let localTaxCollected = 0;

  for (const r of filtered) {
    if (!docMap.has(r.documentId)) {
      docMap.set(r.documentId, {
        gross: Number(r.grossAmount) || 0,
        exempt: Number(r.exemptAmount) || 0,
        taxable: Number(r.taxableAmount) || 0,
      });
    }
    const taxAmt = Number(r.taxAmount) || 0;
    if (r.componentType === "STATE") {
      stateTaxCollected += taxAmt;
    } else {
      localTaxCollected += taxAmt;
    }

    const key = `${r.componentType}|${r.label}|${roundRate5(r.ratePercent)}`;
    const existing = compMap.get(key) ?? {
      componentType: r.componentType,
      label: r.label,
      ratePercent: roundRate5(r.ratePercent),
      transactionCount: 0,
      taxableSales: 0,
      taxCollected: 0,
      docs: new Set<string>(),
    };
    if (!existing.docs.has(r.documentId)) {
      existing.docs.add(r.documentId);
      existing.transactionCount += 1;
      existing.taxableSales = roundHalfUp2(existing.taxableSales + (Number(r.taxableAmount) || 0));
    }
    existing.taxCollected = roundHalfUp2(existing.taxCollected + taxAmt);
    compMap.set(key, existing);
  }

  let grossSales = 0;
  let exemptSales = 0;
  let taxableSales = 0;
  for (const d of docMap.values()) {
    grossSales += d.gross;
    exemptSales += d.exempt;
    taxableSales += d.taxable;
  }

  const order: Record<UsComponentType, number> = {
    STATE: 1,
    COUNTY: 2,
    CITY: 3,
    SPECIAL_DISTRICT: 4,
  };
  const byComponent: UsTaxSummaryRow[] = Array.from(compMap.values())
    .map(({ docs: _docs, ...rest }) => rest)
    .sort(
      (a, b) => order[a.componentType] - order[b.componentType] || a.label.localeCompare(b.label),
    );

  const roundedState = roundHalfUp2(stateTaxCollected);
  const roundedLocal = roundHalfUp2(localTaxCollected);
  return {
    grossSales: roundHalfUp2(grossSales),
    exemptSales: roundHalfUp2(exemptSales),
    taxableSales: roundHalfUp2(taxableSales),
    stateTaxCollected: roundedState,
    localTaxCollected: roundedLocal,
    totalTaxCollected: roundHalfUp2(roundedState + roundedLocal),
    transactionCount: docMap.size,
    byComponent,
  };
}

import {
  COUNTRIES,
  DEFAULT_PRODUCT_CAPABILITIES,
  DEFAULT_SETTINGS,
  FEATURE_GROUPS,
  STARTER_CONVERSIONS,
  STARTER_UNITS,
  TRACK_ITEMS,
  defaultsForType,
  type CostingMethod,
  type FeatureKey,
} from "@/lib/business-config";
import {
  dependentsOf,
  presetDiff,
  withPrerequisites,
  type CapabilityKey,
} from "@/lib/capabilities";
import { normalizeUnit, unitFamilyOf } from "@/lib/units";

export const WIZARD_STEPS = [
  "Business profile",
  "Legal & tax",
  "What you sell",
  "Inventory & tracking",
  "Sales & purchasing",
  "Units",
  "Costing",
  "Product defaults",
  "Review",
] as const;

export type LocationDraft = { id?: string; name: string; type: string; address: string };

export type ConversionDraft = { from_unit: string; to_unit: string; factor: number };

export type LegalDraft = {
  jurisdiction: "PH" | "OTHER";
  vat_registration_type: "non_vat" | "vat" | "vat_exempt";
  legal_name: string;
  trade_name: string;
  tin: string;
  tin_branch_code: string;
  rdo_code: string;
  business_address: string;
  invoice_title: string;
};

export type SalesPurchasingDraft = {
  tax_name: string;
  tax_rate: number;
  tax_inclusive: boolean;
  sales_inventory_timing: "sale_completed" | "payment_completed" | "fulfillment";
  sales_bom_mode: "finished_good" | "consume_components";
  discount_limit_percent: number;
  po_approval_threshold: number;
  allow_negative_stock: boolean;
  negative_stock_requires_approval: boolean;
};

export type SetupDraft = {
  name: string;
  type: string;
  industry: string;
  country: string;
  currency: string;
  timezone: string;
  legal: LegalDraft;
  tracks: string[];
  features: Partial<Record<FeatureKey, boolean>>;
  salesAndPurchasing: SalesPurchasingDraft;
  locationMode: "one" | "many";
  locations: LocationDraft[];
  units: string[];
  conversions: ConversionDraft[];
  costing: CostingMethod;
  capabilities: Record<string, boolean>;
};

const ALL_FEATURE_KEYS = FEATURE_GROUPS.flatMap((g) => g.items.map((i) => i.key));

const PHYSICAL_FAMILY_MAP: Record<string, string> = {
  mg: "weight",
  g: "weight",
  kg: "weight",
  lb: "weight",
  oz: "weight",
  tonne: "weight",
  ml: "volume",
  L: "volume",
  tsp: "volume",
  tbsp: "volume",
  cup: "volume",
  gal: "volume",
  m: "length",
  cm: "length",
  mm: "length",
  in: "length",
  ft: "length",
  yd: "length",
  sqm: "area",
  cbm: "space",
  hour: "time",
  day: "time",
};

const PURE_COUNT_UNITS = new Set([
  "pcs",
  "unit",
  "set",
  "pair",
  "dozen",
  "service",
  "session",
  "license",
]);
const CONTAINER_UNITS = new Set([
  "box",
  "pack",
  "case",
  "carton",
  "bottle",
  "can",
  "jar",
  "bag",
  "sack",
  "tube",
  "roll",
  "sheet",
  "ream",
  "bundle",
  "pallet",
]);

function resolvedFamily(unit: string): string | null {
  const normalized = normalizeUnit(unit);
  const direct = unitFamilyOf(normalized);
  if (direct) return direct;
  if (normalized in PHYSICAL_FAMILY_MAP) return PHYSICAL_FAMILY_MAP[normalized];
  if (PURE_COUNT_UNITS.has(normalized)) return "count";
  if (CONTAINER_UNITS.has(normalized)) return "container";
  return null;
}

export function emptySetupDraft(): SetupDraft {
  return {
    name: "",
    type: "retail",
    industry: "",
    country: "PH",
    currency: "PHP",
    timezone: "Asia/Manila",
    legal: {
      jurisdiction: "PH",
      vat_registration_type: "non_vat",
      legal_name: "",
      trade_name: "",
      tin: "",
      tin_branch_code: "",
      rdo_code: "",
      business_address: "",
      invoice_title: "SALES INVOICE",
    },
    tracks: ["products"],
    features: { ...defaultsForType("retail") } as Partial<Record<FeatureKey, boolean>>,
    salesAndPurchasing: {
      tax_name: DEFAULT_SETTINGS.tax_name,
      tax_rate: DEFAULT_SETTINGS.tax_rate,
      tax_inclusive: DEFAULT_SETTINGS.tax_inclusive,
      sales_inventory_timing: DEFAULT_SETTINGS.sales_inventory_timing,
      sales_bom_mode: DEFAULT_SETTINGS.sales_bom_mode,
      discount_limit_percent: DEFAULT_SETTINGS.discount_limit_percent,
      po_approval_threshold: DEFAULT_SETTINGS.po_approval_threshold,
      allow_negative_stock: false,
      negative_stock_requires_approval: false,
    },
    locationMode: "one",
    locations: [{ name: "Main Store", type: "store", address: "" }],
    units: STARTER_UNITS.map((u) => u.code),
    conversions: [...STARTER_CONVERSIONS],
    costing: "weighted_average",
    capabilities: { ...DEFAULT_PRODUCT_CAPABILITIES },
  };
}

export function inferTracksFromFeatures(features: Partial<Record<FeatureKey, boolean>>): string[] {
  const tracks = TRACK_ITEMS.filter((item) => item.features.every((f) => !!features[f])).map(
    (item) => item.key,
  );
  return tracks.length > 0 ? tracks : ["products"];
}

export function hydrateSetupDraft(input: {
  business: Record<string, unknown>;
  compliance?: Record<string, unknown> | null;
  settings?: Record<string, unknown> | null;
  warehouses?: Array<{
    id?: string;
    name?: string | null;
    type?: string | null;
    location?: string | null;
  }>;
  units?: Array<{ code?: string | null }>;
  conversions?: Array<{
    from_unit?: string | null;
    to_unit?: string | null;
    factor?: number | null;
  }>;
  onboarding?: { completed?: boolean | null; draft?: unknown } | null;
}): SetupDraft {
  const base = emptySetupDraft();
  const biz = input.business;
  const comp = input.compliance ?? {};
  const set = input.settings ?? {};
  const extra = (set.extra && typeof set.extra === "object" ? set.extra : {}) as Record<
    string,
    unknown
  >;

  const countryCode = String(biz.country ?? "PH");
  const country = COUNTRIES.find((c) => c.code === countryCode);
  const bizType = String(biz.type ?? "retail");

  const features: Partial<Record<FeatureKey, boolean>> = {
    ...defaultsForType(bizType),
  };
  for (const key of ALL_FEATURE_KEYS) {
    if (typeof set[key] === "boolean") {
      features[key] = set[key] as boolean;
    }
  }
  features.track_locations = false;
  features.enable_stock_transfers = false;

  const savedTracks = Array.isArray(extra.tracks)
    ? (extra.tracks as string[])
    : inferTracksFromFeatures(features);

  const savedCaps =
    extra.product_capabilities && typeof extra.product_capabilities === "object"
      ? {
          ...DEFAULT_PRODUCT_CAPABILITIES,
          ...(extra.product_capabilities as Record<string, boolean>),
        }
      : { ...DEFAULT_PRODUCT_CAPABILITIES };

  const warehouses = (input.warehouses ?? []).filter((w) => String(w.name ?? "").trim());
  const dbUnits = (input.units ?? []).map((u) => String(u.code ?? "").trim()).filter(Boolean);
  const dbConversions = (input.conversions ?? [])
    .filter((c) => c.from_unit && c.to_unit && Number(c.factor) > 0)
    .map((c) => ({
      from_unit: String(c.from_unit),
      to_unit: String(c.to_unit),
      factor: Number(c.factor),
    }));

  const jurisdiction: "PH" | "OTHER" =
    String(comp.jurisdiction ?? (countryCode === "PH" ? "PH" : "OTHER")) === "PH" ? "PH" : "OTHER";

  const hydratedFromDb: SetupDraft = {
    name: String(biz.name ?? ""),
    type: bizType,
    industry: String(biz.industry ?? ""),
    country: country?.code ?? countryCode,
    currency: String(biz.currency ?? country?.currency ?? "PHP"),
    timezone: String(biz.timezone ?? country?.timezone ?? "Asia/Manila"),
    legal: {
      jurisdiction,
      vat_registration_type:
        comp.vat_registration_type === "vat" || comp.vat_registration_type === "vat_exempt"
          ? comp.vat_registration_type
          : "non_vat",
      legal_name: String(comp.legal_name ?? biz.name ?? ""),
      trade_name: String(comp.trade_name ?? ""),
      tin: String(comp.tin ?? ""),
      tin_branch_code: String(comp.tin_branch_code ?? ""),
      rdo_code: String(comp.rdo_code ?? ""),
      business_address: String(comp.business_address ?? ""),
      invoice_title: String(comp.invoice_title ?? "SALES INVOICE"),
    },
    tracks: savedTracks,
    features,
    salesAndPurchasing: {
      tax_name: String(set.tax_name ?? (jurisdiction === "PH" ? "VAT" : DEFAULT_SETTINGS.tax_name)),
      tax_rate:
        typeof set.tax_rate === "number"
          ? set.tax_rate
          : comp.vat_registration_type === "vat" && jurisdiction === "PH"
            ? 12
            : DEFAULT_SETTINGS.tax_rate,
      tax_inclusive:
        typeof set.tax_inclusive === "boolean" ? set.tax_inclusive : jurisdiction === "PH",
      sales_inventory_timing:
        set.sales_inventory_timing === "payment_completed" ||
        set.sales_inventory_timing === "fulfillment"
          ? set.sales_inventory_timing
          : "sale_completed",
      sales_bom_mode:
        set.sales_bom_mode === "consume_components" ? "consume_components" : "finished_good",
      discount_limit_percent: Number(set.discount_limit_percent ?? 0) || 0,
      po_approval_threshold: Number(set.po_approval_threshold ?? 0) || 0,
      allow_negative_stock: !!set.allow_negative_stock,
      negative_stock_requires_approval: !!set.negative_stock_requires_approval,
    },
    locationMode: "one",
    locations:
      warehouses.length > 0
        ? [
            {
              id: warehouses[0].id,
              name: String(warehouses[0].name ?? ""),
              type: String(warehouses[0].type ?? "store"),
              address: String(warehouses[0].location ?? ""),
            },
          ]
        : base.locations,
    units: dbUnits.length > 0 ? Array.from(new Set(dbUnits)) : base.units,
    conversions: dbConversions.length > 0 ? dbConversions : base.conversions,
    costing:
      set.costing_method === "fifo" || set.costing_method === "standard"
        ? set.costing_method
        : "weighted_average",
    capabilities: savedCaps,
  };

  // Overlay any unfinished onboarding draft so partially filled steps resume cleanly.
  const draftData =
    input.onboarding &&
    !input.onboarding.completed &&
    input.onboarding.draft &&
    typeof input.onboarding.draft === "object"
      ? (input.onboarding.draft as Partial<SetupDraft>)
      : null;

  if (!draftData) return hydratedFromDb;

  return {
    ...hydratedFromDb,
    ...draftData,
    legal: { ...hydratedFromDb.legal, ...(draftData.legal ?? {}) },
    salesAndPurchasing: {
      ...hydratedFromDb.salesAndPurchasing,
      ...(draftData.salesAndPurchasing ?? {}),
    },
    features: { ...hydratedFromDb.features, ...(draftData.features ?? {}) },
    capabilities: { ...hydratedFromDb.capabilities, ...(draftData.capabilities ?? {}) },
    locations:
      Array.isArray(draftData.locations) && draftData.locations.length > 0
        ? draftData.locations
        : hydratedFromDb.locations,
    units:
      Array.isArray(draftData.units) && draftData.units.length > 0
        ? draftData.units
        : hydratedFromDb.units,
    conversions: Array.isArray(draftData.conversions)
      ? draftData.conversions
      : hydratedFromDb.conversions,
    tracks: Array.isArray(draftData.tracks) ? draftData.tracks : hydratedFromDb.tracks,
  };
}

/** Transitive dependents currently enabled that would also switch off when `key` is disabled. */
export function activeDependentsForDisable(
  features: Partial<Record<CapabilityKey, boolean>>,
  key: CapabilityKey,
): CapabilityKey[] {
  const seen = new Set<CapabilityKey>();
  const queue: CapabilityKey[] = [key];
  const affected: CapabilityKey[] = [];

  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const dep of dependentsOf(current)) {
      if (!seen.has(dep) && features[dep]) {
        seen.add(dep);
        affected.push(dep);
        queue.push(dep);
      }
    }
  }
  return affected;
}

export function enableFeatureWithPrerequisites(
  features: Partial<Record<CapabilityKey, boolean>>,
  key: CapabilityKey,
): Partial<Record<CapabilityKey, boolean>> {
  return withPrerequisites(features, key);
}

export function disableFeatureWithDependents(
  features: Partial<Record<CapabilityKey, boolean>>,
  key: CapabilityKey,
): Partial<Record<CapabilityKey, boolean>> {
  const next = { ...features, [key]: false };
  for (const dep of activeDependentsForDisable(features, key)) {
    next[dep] = false;
  }
  return next;
}

export function computePresetDiff(
  currentFeatures: Partial<Record<FeatureKey, boolean>>,
  currentCosting: CostingMethod,
  businessType: string,
  costingLocked: boolean,
) {
  const rec = defaultsForType(businessType);
  const featureChanges = presetDiff(currentFeatures, rec);
  const nextCosting = costingLocked ? currentCosting : rec.costing_method;
  return {
    featureChanges,
    costingChange:
      nextCosting !== currentCosting ? { from: currentCosting, to: nextCosting } : null,
    recommended: rec,
  };
}

export function validateConversionRule(rule: ConversionDraft): string | null {
  const fromRaw = rule.from_unit.trim();
  const toRaw = rule.to_unit.trim();
  if (!fromRaw || !toRaw) return "Both conversion units are required";
  const fromNorm = normalizeUnit(fromRaw);
  const toNorm = normalizeUnit(toRaw);
  if (fromNorm === toNorm) {
    return `Cannot convert ${fromRaw} to itself`;
  }
  if (!Number.isFinite(Number(rule.factor)) || Number(rule.factor) <= 0) {
    return `Factor for ${fromRaw} to ${toRaw} must be greater than zero`;
  }

  const famFrom = resolvedFamily(fromRaw);
  const famTo = resolvedFamily(toRaw);

  if (famFrom && famTo && famFrom !== famTo) {
    // Allow container/packaging units (box, bag, case, bottle) -> count, weight, or volume;
    // reject cross-family conversions between distinct physical or pure count dimensions.
    const isContainerMapping =
      (famFrom === "container" && ["count", "weight", "volume", "length"].includes(famTo)) ||
      (famTo === "container" && ["count", "weight", "volume", "length"].includes(famFrom));
    if (!isContainerMapping) {
      return `Cannot convert ${famFrom} (${fromRaw}) to ${famTo} (${toRaw})`;
    }
  }
  return null;
}

export function validateConversionRules(rules: ConversionDraft[]): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const rule of rules) {
    // Skip completely empty rows cleanly only if user left blank? No, check explicitly on save.
    const err = validateConversionRule(rule);
    if (err) {
      errors.push(err);
      continue;
    }
    const key = `${normalizeUnit(rule.from_unit).toLowerCase()}>${normalizeUnit(rule.to_unit).toLowerCase()}`;
    if (seen.has(key)) {
      errors.push(`Duplicate conversion rule: ${rule.from_unit} -> ${rule.to_unit}`);
    } else {
      seen.add(key);
    }
  }
  return errors;
}

export function planUnitMutations(
  existingUnitCodes: string[],
  existingGlobalConversions: Array<{ from_unit: string; to_unit: string }>,
  selectedUnitCodes: string[],
  draftConversions: ConversionDraft[],
) {
  const haveUnits = new Set(existingUnitCodes.map((c) => c.trim().toLowerCase()));
  const selectedNorm = new Set(selectedUnitCodes.map((c) => c.trim().toLowerCase()));
  const unitsToInsert = STARTER_UNITS.filter(
    (u) => selectedNorm.has(u.code.toLowerCase()) && !haveUnits.has(u.code.toLowerCase()),
  );

  const haveConvs = new Set(
    existingGlobalConversions.map(
      (c) =>
        `${normalizeUnit(c.from_unit).toLowerCase()}>${normalizeUnit(c.to_unit).toLowerCase()}`,
    ),
  );
  const conversionsToInsert = draftConversions.filter((c) => {
    if (!c.from_unit.trim() || !c.to_unit.trim() || !(Number(c.factor) > 0)) return false;
    if (validateConversionRule(c) !== null) return false;
    const key = `${normalizeUnit(c.from_unit).toLowerCase()}>${normalizeUnit(c.to_unit).toLowerCase()}`;
    if (haveConvs.has(key)) return false;
    haveConvs.add(key);
    return true;
  });

  return { unitsToInsert, conversionsToInsert };
}

export function planWarehouseMutations(
  existingRows: Array<{ id: string; name: string | null; is_default?: boolean | null }>,
  draftLocations: LocationDraft[],
  _multi = false,
) {
  const wanted = draftLocations.slice(0, 1).filter((l) => l.name.trim());
  const updates: Array<{ id: string; name: string; type: string; location: string | null }> = [];
  const inserts: Array<{
    name: string;
    type: string;
    location: string | null;
    is_default: boolean;
  }> = [];

  const seenNames = new Set(
    existingRows
      .map((r) =>
        String(r.name ?? "")
          .trim()
          .toLowerCase(),
      )
      .filter(Boolean),
  );
  let usedDefaultRow = false;

  for (const [index, loc] of wanted.entries()) {
    const cleanName = loc.name.trim();
    const norm = cleanName.toLowerCase();
    const matchById = loc.id ? existingRows.find((r) => r.id === loc.id) : undefined;
    if (matchById) {
      updates.push({
        id: matchById.id,
        name: cleanName,
        type: loc.type,
        location: loc.address.trim() || null,
      });
      continue;
    }
    if (seenNames.has(norm)) {
      continue;
    }
    const defaultRow =
      index === 0 && !usedDefaultRow ? existingRows.find((r) => r.is_default) : undefined;
    if (defaultRow) {
      usedDefaultRow = true;
      updates.push({
        id: defaultRow.id,
        name: cleanName,
        type: loc.type,
        location: loc.address.trim() || null,
      });
    } else {
      seenNames.add(norm);
      inserts.push({
        name: cleanName,
        type: loc.type,
        location: loc.address.trim() || null,
        is_default: index === 0 && existingRows.length === 0,
      });
    }
  }

  return { updates, inserts };
}

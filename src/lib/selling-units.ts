import { roundQty4 } from "@/lib/recipes-bom";
import { normalizeUnit, type UnitConversionRule } from "@/lib/units";

const WEIGHT_FACTORS: Record<string, number> = { g: 1, kg: 1000, lb: 453.592, oz: 28.3495 };
const VOLUME_FACTORS: Record<string, number> = { ml: 1, L: 1000, tsp: 5, tbsp: 15, cup: 240 };

const round2 = (n: number): number => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/** Cleanly formats quantities with up to 4 decimals and no trailing zeros. */
export function formatSellingQty(value: number): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return "0";
  const rounded = Math.round(num * 10000) / 10000;
  return rounded.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 4,
  });
}

export function isSameSellingUnit(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  return normalizeUnit(a) === normalizeUnit(b);
}

function matchingRules(
  rules: readonly UnitConversionRule[],
  productId?: string | null,
  variantId?: string | null,
): UnitConversionRule[] {
  return rules
    .filter((rule) => {
      if (rule.product_id == null) return true;
      if (rule.product_id !== productId) return false;
      return rule.variant_id == null || rule.variant_id === variantId;
    })
    .sort((a, b) => {
      const priority = (rule: UnitConversionRule) =>
        rule.product_id == null ? 2 : rule.variant_id == null ? 1 : 0;
      return priority(a) - priority(b);
    });
}

/**
 * Returns the ordered list of selectable selling units for an item:
 * always starting with the item's base stock unit, followed ONLY by explicitly
 * configured unit conversion rules matching this product (and optional variant).
 * Items with no configured conversion rules return only `[baseUnit]`.
 */
export function getSellingUnitOptions(
  baseUnit: string | null | undefined,
  rules: readonly UnitConversionRule[] = [],
  productId?: string | null,
  variantId?: string | null,
): string[] {
  const baseRaw = String(baseUnit ?? "").trim() || "pc";
  const baseNorm = normalizeUnit(baseRaw);
  const seen = new Set<string>([baseNorm]);
  const options: string[] = [baseRaw];

  for (const rule of matchingRules(rules, productId, variantId)) {
    const factor = Number(rule.factor);
    if (!Number.isFinite(factor) || factor <= 0) continue;
    const fromRaw = String(rule.from_unit ?? "").trim();
    const toRaw = String(rule.to_unit ?? "").trim();
    const fromNorm = normalizeUnit(fromRaw);
    const toNorm = normalizeUnit(toRaw);

    if (toNorm === baseNorm && fromRaw && !seen.has(fromNorm)) {
      seen.add(fromNorm);
      options.push(fromRaw);
    } else if (fromNorm === baseNorm && toRaw && !seen.has(toNorm)) {
      seen.add(toNorm);
      options.push(toRaw);
    }
  }

  return options;
}

/**
 * Computes the high-precision ratio: how many base stock units equal 1 `unit`.
 * Uses 12 significant digits before callers apply final currency (2dp) or stock (4dp) rounding
 * so stored reciprocal factors (e.g. `1 / 12 = 0.0833333333333`) scale prices and stock cleanly.
 * Returns `null` when no conversion rule or standard family relation exists.
 */
export function getBaseQtyPerUnit(
  unit: string | null | undefined,
  baseUnit: string | null | undefined,
  rules: readonly UnitConversionRule[] = [],
  productId?: string | null,
  variantId?: string | null,
): number | null {
  const fromNorm = normalizeUnit(unit);
  const baseNorm = normalizeUnit(baseUnit);
  if (fromNorm === baseNorm) return 1;

  for (const rule of matchingRules(rules, productId, variantId)) {
    const factor = Number(rule.factor);
    if (!Number.isFinite(factor) || factor <= 0) continue;
    const ruleFrom = normalizeUnit(rule.from_unit);
    const ruleTo = normalizeUnit(rule.to_unit);
    if (ruleFrom === fromNorm && ruleTo === baseNorm) {
      return Number(factor.toPrecision(12));
    }
    if (ruleFrom === baseNorm && ruleTo === fromNorm) {
      return Number((1 / factor).toPrecision(12));
    }
  }

  if (fromNorm in WEIGHT_FACTORS && baseNorm in WEIGHT_FACTORS) {
    return Number((WEIGHT_FACTORS[fromNorm] / WEIGHT_FACTORS[baseNorm]).toPrecision(12));
  }
  if (fromNorm in VOLUME_FACTORS && baseNorm in VOLUME_FACTORS) {
    return Number((VOLUME_FACTORS[fromNorm] / VOLUME_FACTORS[baseNorm]).toPrecision(12));
  }

  return null;
}

/**
 * Auto-scales a base-unit selling price into `unit`, restoring the exact `basePrice`
 * when selling in the item's base stock unit.
 */
export function scaleUnitPrice(
  basePrice: number,
  unit: string | null | undefined,
  baseUnit: string | null | undefined,
  rules: readonly UnitConversionRule[] = [],
  productId?: string | null,
  variantId?: string | null,
): number {
  const safeBase = Number(basePrice) || 0;
  if (isSameSellingUnit(unit, baseUnit)) return round2(safeBase);
  const ratio = getBaseQtyPerUnit(unit, baseUnit, rules, productId, variantId);
  if (ratio === null || ratio <= 0) return round2(safeBase);
  return round2(safeBase * ratio);
}

/**
 * Scales a base-unit cost into `unit` (4dp precision for cost snapshots on `sale_items`).
 */
export function scaleUnitCost(
  baseCost: number,
  unit: string | null | undefined,
  baseUnit: string | null | undefined,
  rules: readonly UnitConversionRule[] = [],
  productId?: string | null,
  variantId?: string | null,
): number {
  const safeCost = Number(baseCost) || 0;
  if (isSameSellingUnit(unit, baseUnit)) return Math.round(safeCost * 10000) / 10000;
  const ratio = getBaseQtyPerUnit(unit, baseUnit, rules, productId, variantId);
  if (ratio === null || ratio <= 0) return Math.round(safeCost * 10000) / 10000;
  return Math.round(safeCost * ratio * 10000) / 10000;
}

/**
 * Converts available base-unit stock into the currently selected selling unit.
 * Example: `30 pcs` base stock with `1 box = 12 pcs` → `2.5` boxes.
 */
export function convertStockToUnit(
  baseStock: number,
  unit: string | null | undefined,
  baseUnit: string | null | undefined,
  rules: readonly UnitConversionRule[] = [],
  productId?: string | null,
  variantId?: string | null,
): number {
  const safeStock = Number(baseStock) || 0;
  if (isSameSellingUnit(unit, baseUnit)) return roundQty4(safeStock);
  const ratio = getBaseQtyPerUnit(unit, baseUnit, rules, productId, variantId);
  if (ratio === null || ratio <= 0) return roundQty4(safeStock);
  return roundQty4(safeStock / ratio);
}

/**
 * Converts a sold/invoiced quantity entered in `unit` into the item's base stock unit.
 * Returns `null` when no conversion path exists.
 */
export function tryToBaseStockQty(
  qty: number,
  unit: string | null | undefined,
  baseUnit: string | null | undefined,
  rules: readonly UnitConversionRule[] = [],
  productId?: string | null,
  variantId?: string | null,
): number | null {
  const safeQty = Number(qty) || 0;
  if (isSameSellingUnit(unit, baseUnit)) return roundQty4(safeQty);
  const ratio = getBaseQtyPerUnit(unit, baseUnit, rules, productId, variantId);
  if (ratio === null || ratio <= 0) return null;
  return roundQty4(safeQty * ratio);
}

/**
 * Converts a sold/invoiced quantity entered in `unit` into the item's base stock unit,
 * falling back to the raw quantity if no conversion rule exists.
 */
export function toBaseStockQty(
  qty: number,
  unit: string | null | undefined,
  baseUnit: string | null | undefined,
  rules: readonly UnitConversionRule[] = [],
  productId?: string | null,
  variantId?: string | null,
): number {
  return (
    tryToBaseStockQty(qty, unit, baseUnit, rules, productId, variantId) ??
    roundQty4(Number(qty) || 0)
  );
}

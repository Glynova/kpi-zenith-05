import { normalizeUnit, toStockUnit, type UnitConversionRule } from "@/lib/units";

export type BomConsumptionMode = "on_sale" | "on_production";

export type BomItemVariant = {
  id: string;
  name: string;
  sku?: string;
  cost: number;
  stock: number;
};

export type BomCatalogItem = {
  id: string;
  name: string;
  sellBy: string;
  price: number;
  cost: number;
  stock: number;
  sku?: string;
  hasVariants?: boolean;
  variants?: BomItemVariant[];
  consumptionMode?: BomConsumptionMode;
};

export type BomIngredientDraft = {
  id: string;
  componentProductId: string;
  variantId: string | null;
  qty: number;
  unit: string;
};

export type BomLineEvaluation = {
  id: string;
  componentProductId: string;
  componentName: string;
  variantId: string | null;
  variantName: string | null;
  stockUnit: string;
  enteredUnit: string;
  enteredQty: number;
  convertedStockQty: number | null;
  effectiveStockQty: number;
  unitCost: number;
  lineCost: number;
  error: string | null;
};

export type BomDraftEvaluation = {
  lines: BomLineEvaluation[];
  totalCost: number;
  sellingPrice: number;
  grossProfit: number;
  marginPercent: number;
  isLossMaking: boolean;
  hasErrors: boolean;
  firstError: string | null;
};

export type BatchRequirementRow = {
  id: string;
  componentProductId: string;
  componentName: string;
  variantId: string | null;
  variantName: string | null;
  stockUnit: string;
  perUnitQty: number;
  requiredQty: number;
  availableQty: number;
  shortageQty: number;
};

export function roundMoney2(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 100) / 100;
}

export function roundQty4(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 10000) / 10000;
}

export function evaluateBomDraft(
  parentProductId: string,
  sellingPrice: number,
  ingredients: BomIngredientDraft[],
  itemsById: Map<string, BomCatalogItem>,
  unitConversions: UnitConversionRule[] = [],
): BomDraftEvaluation {
  const lines: BomLineEvaluation[] = ingredients.map((row) => {
    const comp = itemsById.get(row.componentProductId);
    if (!comp) {
      return {
        id: row.id,
        componentProductId: row.componentProductId,
        componentName: "Unknown item",
        variantId: row.variantId,
        variantName: null,
        stockUnit: row.unit || "pcs",
        enteredUnit: row.unit || "pcs",
        enteredQty: Number(row.qty) || 0,
        convertedStockQty: null,
        effectiveStockQty: 0,
        unitCost: 0,
        lineCost: 0,
        error: "Choose a valid ingredient or component item.",
      };
    }

    const stockUnit = normalizeUnit(comp.sellBy || "pcs");
    const enteredUnit = normalizeUnit(row.unit || stockUnit);
    const enteredQty = Number(row.qty);
    const variants = comp.variants ?? [];
    const requiresVariant = Boolean(comp.hasVariants && variants.length > 0) || variants.length > 0;
    const selectedVariant = row.variantId
      ? (variants.find((v) => v.id === row.variantId) ?? null)
      : null;

    let error: string | null = null;
    if (comp.id === parentProductId) {
      error = `${comp.name} cannot use itself as a component.`;
    } else if (!Number.isFinite(enteredQty) || enteredQty <= 0) {
      error = `Enter a quantity above 0 for ${comp.name}.`;
    } else if (requiresVariant && !selectedVariant) {
      error = `Select a variant for ${comp.name}.`;
    }

    const convertedStockQty =
      Number.isFinite(enteredQty) && enteredQty > 0
        ? toStockUnit(
            enteredQty,
            enteredUnit,
            stockUnit,
            unitConversions,
            comp.id,
            selectedVariant?.id ?? null,
          )
        : null;

    if (!error && convertedStockQty === null) {
      error = `Cannot convert "${enteredUnit}" to "${stockUnit}" for ${comp.name}.`;
    }

    const effectiveStockQty = convertedStockQty !== null ? roundQty4(convertedStockQty) : 0;
    const unitCost =
      selectedVariant && Number.isFinite(selectedVariant.cost) && selectedVariant.cost > 0
        ? selectedVariant.cost
        : Number(comp.cost) || 0;
    const lineCost = roundMoney2(effectiveStockQty * unitCost);

    return {
      id: row.id,
      componentProductId: comp.id,
      componentName: comp.name,
      variantId: selectedVariant?.id ?? null,
      variantName: selectedVariant?.name ?? null,
      stockUnit,
      enteredUnit,
      enteredQty: Number.isFinite(enteredQty) ? enteredQty : 0,
      convertedStockQty,
      effectiveStockQty,
      unitCost,
      lineCost,
      error,
    };
  });

  const totalCost = roundMoney2(lines.reduce((sum, l) => sum + l.lineCost, 0));
  const safePrice = roundMoney2(Number(sellingPrice) || 0);
  const grossProfit = roundMoney2(safePrice - totalCost);
  const marginPercent =
    safePrice > 0 ? Math.round(((safePrice - totalCost) / safePrice) * 1000) / 10 : 0;
  const firstError = lines.find((l) => l.error)?.error ?? null;

  return {
    lines,
    totalCost,
    sellingPrice: safePrice,
    grossProfit,
    marginPercent,
    isLossMaking: totalCost > 0 && safePrice > 0 && totalCost > safePrice,
    hasErrors: firstError !== null,
    firstError,
  };
}

export function buildBatchProductionRequirements(
  evaluatedLines: BomLineEvaluation[],
  batchQty: number,
  itemsById: Map<string, BomCatalogItem>,
): {
  rows: BatchRequirementRow[];
  hasShortage: boolean;
  totalBatchCost: number;
} {
  const safeBatches = Number.isFinite(batchQty) && batchQty > 0 ? batchQty : 0;
  const rows: BatchRequirementRow[] = evaluatedLines.map((line) => {
    const comp = itemsById.get(line.componentProductId);
    const selectedVariant =
      line.variantId && comp?.variants
        ? comp.variants.find((v) => v.id === line.variantId)
        : undefined;
    const availableQty =
      selectedVariant && Number.isFinite(selectedVariant.stock)
        ? selectedVariant.stock
        : Number(comp?.stock ?? 0);
    const requiredQty = roundQty4(line.effectiveStockQty * safeBatches);
    const shortageQty = Math.max(0, roundQty4(requiredQty - availableQty));

    return {
      id: line.id,
      componentProductId: line.componentProductId,
      componentName: line.componentName,
      variantId: line.variantId,
      variantName: line.variantName,
      stockUnit: line.stockUnit,
      perUnitQty: line.effectiveStockQty,
      requiredQty,
      availableQty: roundQty4(availableQty),
      shortageQty,
    };
  });

  const totalBatchCost = roundMoney2(
    evaluatedLines.reduce((sum, l) => sum + l.lineCost * safeBatches, 0),
  );

  return {
    rows,
    hasShortage: rows.some((r) => r.shortageQty > 0),
    totalBatchCost,
  };
}

import { roundQty4 } from "@/lib/recipes-bom";
import { toBaseStockQty } from "@/lib/selling-units";
import type { UnitConversionRule } from "@/lib/units";

const round2 = (n: number): number => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

export type PreviewStockVariant = {
  id: string;
  name: string;
  sku?: string;
  cost: number;
  stock: number;
};

export type PreviewStockItem = {
  id: string;
  name: string;
  sellBy: string;
  cost?: number;
  stock: number;
  trackStock?: boolean;
  consumptionMode?: "on_sale" | "on_production";
  variants?: PreviewStockVariant[];
};

export type PreviewRecipeIngredientInput = {
  id: string;
  componentProductId: string;
  variantId?: string | null;
  variantName?: string | null;
  name: string;
  numericQty: number;
  unit: string;
  stockQty?: number;
};

export type PreviewRecipeInput = {
  productId: string;
  consumptionMode?: "on_sale" | "on_production";
  ingredients: PreviewRecipeIngredientInput[];
};

export type PreviewSaleLineInput = {
  itemId: string;
  name: string;
  qty: number;
  unit?: string;
  variantId?: string | null;
};

export type PreviewStockMovementRecord = {
  itemId: string;
  itemName: string;
  unit: string;
  enteredQuantity?: number;
  enteredUnit?: string;
  unitCost?: number;
  totalCost?: number;
  rawType: "sale" | "consumption" | "return_in";
  typeLabel: "Sold" | "Consumed" | "Return";
  direction: "out" | "in";
  quantity: number;
  signedQuantity: number;
  reason: string;
};

/**
 * Deducts sold item, variant, and `"on_sale"` made-from ingredient quantities for local/preview
 * checkouts using the same stock rules as the database `complete_sale` procedure.
 * Converts any line sold in a converted unit into the item's base stock unit before deducting.
 */
export function applyPreviewSaleStockDeduction<TItem extends PreviewStockItem>(input: {
  items: readonly TItem[];
  recipes?: readonly PreviewRecipeInput[];
  unitConversions?: readonly UnitConversionRule[];
  lines: readonly PreviewSaleLineInput[];
}): {
  nextItems: TItem[];
  movements: PreviewStockMovementRecord[];
} {
  const nextItems = input.items.map((it) => ({
    ...it,
    variants: it.variants?.map((v) => ({ ...v })),
  }));
  const itemById = new Map(nextItems.map((it) => [it.id, it]));
  const recipeByProductId = new Map((input.recipes ?? []).map((r) => [r.productId, r]));
  const rules = input.unitConversions ?? [];
  const movements: PreviewStockMovementRecord[] = [];

  for (const line of input.lines) {
    const enteredQty = Math.max(0, roundQty4(Number(line.qty) || 0));
    if (enteredQty <= 0) continue;

    const item = itemById.get(line.itemId);
    if (!item) {
      const enteredUnit = line.unit?.trim() || "pc";
      movements.push({
        itemId: line.itemId,
        itemName: line.name,
        unit: enteredUnit,
        enteredQuantity: enteredQty,
        enteredUnit,
        rawType: "sale",
        typeLabel: "Sold",
        direction: "out",
        quantity: enteredQty,
        signedQuantity: -enteredQty,
        reason: "",
      });
      continue;
    }

    const baseUnit = item.sellBy || "pc";
    const enteredUnit = line.unit?.trim() || baseUnit;
    const qty = Math.max(
      0,
      toBaseStockQty(enteredQty, enteredUnit, baseUnit, rules, item.id, line.variantId),
    );
    if (qty <= 0) continue;

    const variantCost = line.variantId
      ? item.variants?.find((vr) => vr.id === line.variantId)?.cost
      : undefined;
    const baseUnitCost = Math.max(0, Number(variantCost ?? item.cost ?? 0) || 0);

    const recipe = recipeByProductId.get(item.id);
    const usesOnSaleComponents =
      Boolean(recipe && recipe.ingredients.length > 0) &&
      (recipe?.consumptionMode ?? item.consumptionMode ?? "on_sale") !== "on_production";

    if (usesOnSaleComponents && recipe) {
      const availableFg = item.trackStock === false ? 0 : Math.max(0, Number(item.stock ?? 0));
      const fromStock = item.trackStock === false ? 0 : Math.min(availableFg, qty);
      const remaining = roundQty4(qty - fromStock);

      if (fromStock > 0) {
        item.stock = Math.max(0, roundQty4(availableFg - fromStock));
        if (line.variantId && item.variants) {
          const v = item.variants.find((vr) => vr.id === line.variantId);
          if (v) v.stock = Math.max(0, roundQty4(Number(v.stock ?? 0) - fromStock));
        }
        movements.push({
          itemId: item.id,
          itemName: item.name,
          unit: baseUnit,
          enteredQuantity: enteredQty,
          enteredUnit,
          unitCost: baseUnitCost,
          totalCost: round2(baseUnitCost * fromStock),
          rawType: "sale",
          typeLabel: "Sold",
          direction: "out",
          quantity: fromStock,
          signedQuantity: -fromStock,
          reason:
            enteredUnit.toLowerCase() !== baseUnit.toLowerCase()
              ? `From produced stock (${enteredQty} ${enteredUnit})`
              : "From produced stock",
        });
      }

      if (remaining > 0) {
        for (const ing of recipe.ingredients) {
          const perUnit = Number(ing.stockQty ?? ing.numericQty ?? 0);
          const need = roundQty4(perUnit * remaining);
          if (need <= 0) continue;

          const comp = itemById.get(ing.componentProductId);
          const compVariantCost = ing.variantId
            ? comp?.variants?.find((vr) => vr.id === ing.variantId)?.cost
            : undefined;
          const compUnitCost = Math.max(0, Number(compVariantCost ?? comp?.cost ?? 0) || 0);
          if (comp && comp.trackStock !== false) {
            comp.stock = Math.max(0, roundQty4(Number(comp.stock ?? 0) - need));
            if (ing.variantId && comp.variants) {
              const cv = comp.variants.find((vr) => vr.id === ing.variantId);
              if (cv) cv.stock = Math.max(0, roundQty4(Number(cv.stock ?? 0) - need));
            }
          }
          movements.push({
            itemId: ing.componentProductId,
            itemName: comp?.name ?? ing.name,
            unit: comp?.sellBy || ing.unit || "pc",
            unitCost: compUnitCost,
            totalCost: round2(compUnitCost * need),
            rawType: "consumption",
            typeLabel: "Consumed",
            direction: "out",
            quantity: need,
            signedQuantity: -need,
            reason: `Component for ${item.name}`,
          });
        }
      }
      continue;
    }

    if (item.trackStock !== false) {
      item.stock = Math.max(0, roundQty4(Number(item.stock ?? 0) - qty));
      if (line.variantId && item.variants) {
        const v = item.variants.find((vr) => vr.id === line.variantId);
        if (v) v.stock = Math.max(0, roundQty4(Number(v.stock ?? 0) - qty));
      }
    }

    movements.push({
      itemId: item.id,
      itemName: item.name,
      unit: baseUnit,
      enteredQuantity: enteredQty,
      enteredUnit,
      unitCost: baseUnitCost,
      totalCost: round2(baseUnitCost * qty),
      rawType: "sale",
      typeLabel: "Sold",
      direction: "out",
      quantity: qty,
      signedQuantity: -qty,
      reason:
        enteredUnit.toLowerCase() !== baseUnit.toLowerCase()
          ? `Sold ${enteredQty} ${enteredUnit}`
          : "",
    });
  }

  return { nextItems, movements };
}

/**
 * Restores deducted inventory quantities when a preview sale is voided or refunded.
 * Prefers reversing exact `"sale"` / `"consumption"` movement entries recorded for the receipt,
 * falling back to converted sold line quantities when prior movements are absent.
 */
export function applyPreviewSaleRefundStockRestore<TItem extends PreviewStockItem>(input: {
  items: readonly TItem[];
  saleLines: readonly PreviewSaleLineInput[];
  unitConversions?: readonly UnitConversionRule[];
  recordedSaleMovements?: ReadonlyArray<{
    itemId: string;
    itemName: string;
    unit: string;
    unitCost?: number;
    totalCost?: number;
    rawType: string;
    quantity: number;
  }>;
  reason?: string;
}): {
  nextItems: TItem[];
  returnMovements: PreviewStockMovementRecord[];
} {
  const nextItems = input.items.map((it) => ({
    ...it,
    variants: it.variants?.map((v) => ({ ...v })),
  }));
  const itemById = new Map(nextItems.map((it) => [it.id, it]));
  const rules = input.unitConversions ?? [];
  const returnMovements: PreviewStockMovementRecord[] = [];
  const cleanReason = input.reason?.trim() || "Customer refund";

  const saleMoves = (input.recordedSaleMovements ?? []).filter(
    (m) =>
      (m.rawType === "sale" || m.rawType === "consumption") &&
      Math.max(0, Number(m.quantity) || 0) > 0,
  );

  if (saleMoves.length > 0) {
    for (const m of saleMoves) {
      const qty = Math.max(0, roundQty4(Number(m.quantity) || 0));
      if (qty <= 0) continue;
      const item = itemById.get(m.itemId);
      const unitCost = Math.max(0, Number(m.unitCost ?? item?.cost ?? 0) || 0);
      if (item && item.trackStock !== false) {
        item.stock = roundQty4(Number(item.stock ?? 0) + qty);
      }
      returnMovements.push({
        itemId: m.itemId,
        itemName: item?.name ?? m.itemName,
        unit: item?.sellBy ?? m.unit ?? "pc",
        unitCost,
        totalCost: round2(Number(m.totalCost ?? unitCost * qty)),
        rawType: "return_in",
        typeLabel: "Return",
        direction: "in",
        quantity: qty,
        signedQuantity: qty,
        reason: cleanReason,
      });
    }
    return { nextItems, returnMovements };
  }

  for (const line of input.saleLines) {
    const enteredQty = Math.max(0, roundQty4(Number(line.qty) || 0));
    if (enteredQty <= 0) continue;
    const item = itemById.get(line.itemId);
    const baseUnit = item?.sellBy || "pc";
    const enteredUnit = line.unit?.trim() || baseUnit;
    const qty = item
      ? Math.max(
          0,
          toBaseStockQty(enteredQty, enteredUnit, baseUnit, rules, item.id, line.variantId),
        )
      : enteredQty;
    const unitCost = Math.max(0, Number(item?.cost ?? 0) || 0);
    if (item && item.trackStock !== false) {
      item.stock = roundQty4(Number(item.stock ?? 0) + qty);
      if (line.variantId && item.variants) {
        const v = item.variants.find((vr) => vr.id === line.variantId);
        if (v) v.stock = roundQty4(Number(v.stock ?? 0) + qty);
      }
    }
    returnMovements.push({
      itemId: line.itemId,
      itemName: item?.name ?? line.name,
      unit: baseUnit,
      enteredQuantity: enteredQty,
      enteredUnit,
      unitCost,
      totalCost: round2(unitCost * qty),
      rawType: "return_in",
      typeLabel: "Return",
      direction: "in",
      quantity: qty,
      signedQuantity: qty,
      reason: cleanReason,
    });
  }

  return { nextItems, returnMovements };
}

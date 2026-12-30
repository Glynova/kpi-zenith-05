import type { BomConsumptionMode, BomItemVariant } from "@/lib/recipes-bom";
import { toBaseStockQty } from "@/lib/selling-units";
import type { UnitConversionRule } from "@/lib/units";

export type AvailabilityItemInput = {
  id: string;
  sellBy?: string;
  stock: number;
  trackStock?: boolean;
  consumptionMode?: BomConsumptionMode;
  variants?: BomItemVariant[];
};

export type AvailabilityRecipeIngredientInput = {
  componentProductId?: string;
  variantId?: string | null;
  stockQty?: number;
  numericQty?: number;
};

export type AvailabilityRecipeInput = {
  productId: string;
  consumptionMode?: BomConsumptionMode;
  ingredients: AvailabilityRecipeIngredientInput[];
};

export type AvailabilityCartLineInput = {
  itemId: string;
  qty: number;
  unit?: string;
};

export type PosItemAvailability = {
  untracked: boolean;
  isMadeToOrder: boolean;
  finishedStock: number;
  ingredientServings: number;
  totalAvailable: number;
  remainingAddable: number;
  outOfStock: boolean;
  cannotAddMore: boolean;
  badgeLabel: string;
};

function ingredientKey(componentProductId: string, variantId?: string | null): string {
  return variantId ? `${componentProductId}::${variantId}` : componentProductId;
}

function getIngredientRequiredQty(ing: AvailabilityRecipeIngredientInput): number {
  const raw = ing.stockQty ?? ing.numericQty ?? 0;
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

function safeFloorServings(availableStock: number, requiredPerServing: number): number {
  if (requiredPerServing <= 0) return Infinity;
  if (availableStock <= 0) return 0;
  // Tiny epsilon guards against floating-point noise like 0.3 / 0.1 = 2.9999999999999996
  return Math.max(0, Math.floor((availableStock + 1e-9) / requiredPerServing));
}

function resolveRecipeForItem(
  item: AvailabilityItemInput,
  recipeByProductId: Map<string, AvailabilityRecipeInput>,
): { isMadeToOrder: boolean; ingredients: Array<{ key: string; requiredQty: number }> } {
  const mode = item.consumptionMode ?? "on_sale";
  if (mode === "on_production") {
    return { isMadeToOrder: false, ingredients: [] };
  }
  const recipe = recipeByProductId.get(item.id);
  if (!recipe || recipe.consumptionMode === "on_production") {
    return { isMadeToOrder: false, ingredients: [] };
  }
  // Aggregate duplicate rows referencing the same component/variant
  const aggregated = new Map<string, number>();
  for (const ing of recipe.ingredients) {
    if (!ing.componentProductId) continue;
    const req = getIngredientRequiredQty(ing);
    if (req <= 0) continue;
    const key = ingredientKey(ing.componentProductId, ing.variantId);
    aggregated.set(key, (aggregated.get(key) ?? 0) + req);
  }
  if (aggregated.size === 0) {
    return { isMadeToOrder: false, ingredients: [] };
  }
  return {
    isMadeToOrder: true,
    ingredients: Array.from(aggregated.entries()).map(([key, requiredQty]) => ({
      key,
      requiredQty,
    })),
  };
}

/**
 * Computes effective POS availability for every item in the catalog,
 * factoring in:
 * - `trackStock === false` (unlimited / never blocked)
 * - `on_sale` recipe / BOM ingredient servings + pre-made finished stock
 * - Real-time shared ingredient reservations across items currently in the cart
 */
export function buildPosAvailabilityMap(
  items: AvailabilityItemInput[],
  recipes: AvailabilityRecipeInput[],
  cart: AvailabilityCartLineInput[],
  unitConversions: readonly UnitConversionRule[] = [],
): Map<string, PosItemAvailability> {
  const itemById = new Map<string, AvailabilityItemInput>();
  const baseStockByKey = new Map<string, number>();

  for (const item of items) {
    itemById.set(item.id, item);
    baseStockByKey.set(item.id, Math.max(0, Number(item.stock) || 0));
    if (item.variants) {
      for (const variant of item.variants) {
        if (!variant.id) continue;
        const vStock = Math.max(0, Number(variant.stock ?? item.stock ?? 0) || 0);
        baseStockByKey.set(ingredientKey(item.id, variant.id), vStock);
      }
    }
  }

  const recipeByProductId = new Map<string, AvailabilityRecipeInput>();
  for (const recipe of recipes) {
    recipeByProductId.set(recipe.productId, recipe);
  }

  const resolvedByItemId = new Map<
    string,
    { isMadeToOrder: boolean; ingredients: Array<{ key: string; requiredQty: number }> }
  >();
  for (const item of items) {
    resolvedByItemId.set(item.id, resolveRecipeForItem(item, recipeByProductId));
  }

  // Sum cart quantities per item in base stock units
  const cartQtyByItem = new Map<string, number>();
  for (const line of cart) {
    const rawQty = Number(line.qty) || 0;
    if (rawQty <= 0) continue;
    const item = itemById.get(line.itemId);
    const baseQty =
      item && line.unit
        ? toBaseStockQty(rawQty, line.unit, item.sellBy || "pc", unitConversions, item.id)
        : rawQty;
    cartQtyByItem.set(line.itemId, (cartQtyByItem.get(line.itemId) ?? 0) + baseQty);
  }

  // Reserve overflow ingredients (beyond each dish's own pre-made finished stock)
  const reservedByKey = new Map<string, number>();
  for (const [itemId, qty] of cartQtyByItem.entries()) {
    const item = itemById.get(itemId);
    if (!item || item.trackStock === false) continue;
    const resolved = resolvedByItemId.get(itemId);
    if (!resolved?.isMadeToOrder) continue;
    const finishedStock = Math.max(0, Number(item.stock) || 0);
    const overflowQty = Math.max(0, qty - finishedStock);
    if (overflowQty <= 0) continue;
    for (const ing of resolved.ingredients) {
      reservedByKey.set(ing.key, (reservedByKey.get(ing.key) ?? 0) + overflowQty * ing.requiredQty);
    }
  }

  const result = new Map<string, PosItemAvailability>();

  for (const item of items) {
    if (item.trackStock === false) {
      result.set(item.id, {
        untracked: true,
        isMadeToOrder: false,
        finishedStock: Math.max(0, Number(item.stock) || 0),
        ingredientServings: Infinity,
        totalAvailable: Infinity,
        remainingAddable: Infinity,
        outOfStock: false,
        cannotAddMore: false,
        badgeLabel: "Available",
      });
      continue;
    }

    const finishedStock = Math.max(0, Number(item.stock) || 0);
    const inCart = cartQtyByItem.get(item.id) ?? 0;
    const resolved = resolvedByItemId.get(item.id);

    if (resolved?.isMadeToOrder) {
      const ownOverflow = Math.max(0, inCart - finishedStock);
      let totalIngredientServings = Infinity;
      let remainingIngredientServings = Infinity;

      for (const ing of resolved.ingredients) {
        // Fallback to parent product stock if a variant key was not explicitly stored
        const baseKey = ing.key.includes("::") ? ing.key.split("::")[0] : ing.key;
        const baseStock = baseStockByKey.get(ing.key) ?? baseStockByKey.get(baseKey) ?? 0;
        const reservedAll = reservedByKey.get(ing.key) ?? 0;
        const reservedByOthers = Math.max(0, reservedAll - ownOverflow * ing.requiredQty);

        const availForTotal = Math.max(0, baseStock - reservedByOthers);
        const availForMore = Math.max(0, baseStock - reservedAll);

        totalIngredientServings = Math.min(
          totalIngredientServings,
          safeFloorServings(availForTotal, ing.requiredQty),
        );
        remainingIngredientServings = Math.min(
          remainingIngredientServings,
          safeFloorServings(availForMore, ing.requiredQty),
        );
      }

      if (!Number.isFinite(totalIngredientServings)) totalIngredientServings = 0;
      if (!Number.isFinite(remainingIngredientServings)) remainingIngredientServings = 0;

      const totalAvailable = finishedStock + totalIngredientServings;
      const remainingFinished = Math.max(0, finishedStock - inCart);
      const remainingAddable = remainingFinished + remainingIngredientServings;
      const outOfStock = totalAvailable <= 0;
      const cannotAddMore = remainingAddable <= 0;

      result.set(item.id, {
        untracked: false,
        isMadeToOrder: true,
        finishedStock,
        ingredientServings: totalIngredientServings,
        totalAvailable,
        remainingAddable,
        outOfStock,
        cannotAddMore,
        badgeLabel: outOfStock
          ? "Out of stock"
          : `${totalAvailable} ${totalAvailable === 1 ? "Serving" : "Servings"}`,
      });
      continue;
    }

    const totalAvailable = finishedStock;
    const remainingAddable = Math.max(0, finishedStock - inCart);
    const outOfStock = totalAvailable <= 0;
    const cannotAddMore = remainingAddable <= 0;

    result.set(item.id, {
      untracked: false,
      isMadeToOrder: false,
      finishedStock,
      ingredientServings: 0,
      totalAvailable,
      remainingAddable,
      outOfStock,
      cannotAddMore,
      badgeLabel: outOfStock ? "Out of stock" : `${totalAvailable} Stock`,
    });
  }

  return result;
}

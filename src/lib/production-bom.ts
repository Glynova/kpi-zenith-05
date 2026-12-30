import type { DiningTable, SaleItemLine, ShopRecipe } from "@/lib/shop-store";

export type ScaledBomIngredient = {
  id: string;
  componentProductId?: string;
  name: string;
  totalQty: number;
  unit: string;
  formattedQty: string;
};

export type ProductionLineBreakdown = {
  line: SaleItemLine;
  hasRecipe: boolean;
  scaledIngredients: ScaledBomIngredient[];
};

export type TableProductionBreakdown = {
  lines: ProductionLineBreakdown[];
  aggregatedIngredients: ScaledBomIngredient[];
  hasAnyRecipe: boolean;
};

export function formatBomQuantity(qty: number): string {
  if (!Number.isFinite(qty) || qty <= 0) return "0";
  const rounded = Math.round(qty * 100) / 100;
  return rounded.toLocaleString("en-US", {
    maximumFractionDigits: 2,
  });
}

export function mergeTableOrderLines(
  existing: SaleItemLine[],
  incoming: SaleItemLine[],
): SaleItemLine[] {
  const merged = existing.map((line) => ({ ...line }));
  for (const line of incoming) {
    const noteKey = (line.note ?? "").trim();
    const idx = merged.findIndex(
      (curr) => curr.itemId === line.itemId && (curr.note ?? "").trim() === noteKey,
    );
    if (idx >= 0) {
      merged[idx] = {
        ...merged[idx],
        qty: merged[idx].qty + line.qty,
      };
    } else {
      merged.push({ ...line });
    }
  }
  return merged;
}

export function buildTableProductionBreakdown(
  items: SaleItemLine[],
  recipes: ShopRecipe[],
): TableProductionBreakdown {
  const recipeByProductId = new Map<string, ShopRecipe>();
  for (const rec of recipes) {
    recipeByProductId.set(rec.productId, rec);
  }

  const aggMap = new Map<string, ScaledBomIngredient>();
  let hasAnyRecipe = false;

  const lines: ProductionLineBreakdown[] = items.map((line) => {
    const recipe = recipeByProductId.get(line.itemId);
    if (!recipe || recipe.ingredients.length === 0) {
      return {
        line,
        hasRecipe: false,
        scaledIngredients: [],
      };
    }

    hasAnyRecipe = true;
    const scaledIngredients: ScaledBomIngredient[] = recipe.ingredients.map((ing) => {
      const baseQty =
        typeof ing.numericQty === "number" && Number.isFinite(ing.numericQty)
          ? ing.numericQty
          : Number.parseFloat(ing.qty) || 1;
      const totalQty = baseQty * line.qty;
      const unit = (ing.unit ?? "").trim();
      const formattedQty = `${formatBomQuantity(totalQty)}${unit ? ` ${unit}` : ""}`;

      const aggKey = `${ing.componentProductId || ing.name.toLowerCase()}::${unit.toLowerCase()}`;
      const prev = aggMap.get(aggKey);
      if (prev) {
        const sumQty = prev.totalQty + totalQty;
        aggMap.set(aggKey, {
          ...prev,
          totalQty: sumQty,
          formattedQty: `${formatBomQuantity(sumQty)}${unit ? ` ${unit}` : ""}`,
        });
      } else {
        aggMap.set(aggKey, {
          id: aggKey,
          componentProductId: ing.componentProductId,
          name: ing.name,
          totalQty,
          unit,
          formattedQty,
        });
      }

      return {
        id: ing.id,
        componentProductId: ing.componentProductId,
        name: ing.name,
        totalQty,
        unit,
        formattedQty,
      };
    });

    return {
      line,
      hasRecipe: true,
      scaledIngredients,
    };
  });

  return {
    lines,
    aggregatedIngredients: Array.from(aggMap.values()),
    hasAnyRecipe,
  };
}

export function isTableInProduction(table: DiningTable): boolean {
  if (table.items.length === 0) return false;
  if (table.productionStatus && table.productionStatus !== "Idle") return true;
  return Boolean(table.sentToKitchen);
}

export function getTableProductionStatus(
  table: DiningTable,
): NonNullable<DiningTable["productionStatus"]> {
  if (table.productionStatus) return table.productionStatus;
  if (table.sentToKitchen && table.items.length > 0) return "Preparing";
  return "Idle";
}

export function formatPrepElapsed(sentAt?: string, nowMs: number = Date.now()): string {
  if (!sentAt) return "00:00";
  const started = new Date(sentAt).getTime();
  if (!Number.isFinite(started)) return "00:00";
  const totalSec = Math.max(0, Math.floor((nowMs - started) / 1000));
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) {
    return `${hours}h ${String(mins).padStart(2, "0")}m`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

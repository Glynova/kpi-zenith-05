import type { ShopItem } from "@/lib/shop-store";

/**
 * PostgREST `.or(...)` filter matching Postgres `COALESCE(status, 'active') <> 'archived'`
 * so older products/variants whose `status` column is NULL are never dropped.
 */
export const ACTIVE_NON_ARCHIVED_FILTER = "status.is.null,status.neq.archived";

/**
 * PostgREST `.or(...)` filter matching Postgres `COALESCE(is_active, true) = true`
 * so legacy warehouses with a NULL `is_active` flag remain visible.
 */
export const ACTIVE_WAREHOUSE_FILTER = "is_active.is.null,is_active.eq.true";

export function isActiveNonArchivedStatus(status: unknown): boolean {
  if (status === null || status === undefined) return true;
  return String(status).trim().toLowerCase() !== "archived";
}

export type RawBalanceRow = {
  product_id?: unknown;
  variant_id?: unknown;
  warehouse_id?: unknown;
  quantity?: unknown;
};

export type RawMovementRow = {
  product_id?: unknown;
  variant_id?: unknown;
  warehouse_id?: unknown;
  type?: unknown;
  quantity?: unknown;
  base_quantity?: unknown;
  reference_type?: unknown;
};

export type ActiveWarehouseRow = {
  id?: unknown;
  is_default?: unknown;
  created_at?: unknown;
};

const REDUCING_OR_COUNT_MOVEMENT_TYPES = new Set([
  "sale",
  "stock_out",
  "adjustment_out",
  "stock_count",
  "wastage",
  "waste",
  "damage",
  "transfer_out",
  "consumption",
  "return_out",
  "production_out",
]);

export function pickDefaultWarehouseId(warehouses: readonly ActiveWarehouseRow[]): string | null {
  const withIds = warehouses.filter((w) => Boolean(w.id));
  const preferred = withIds.find((w) => Boolean(w.is_default)) ?? withIds[0] ?? null;
  return preferred?.id ? String(preferred.id) : null;
}

export function isReducingOrCountMovement(m: RawMovementRow): boolean {
  const t = String(m.type ?? "")
    .trim()
    .toLowerCase();
  if (REDUCING_OR_COUNT_MOVEMENT_TYPES.has(t)) return true;
  if (
    String(m.reference_type ?? "")
      .trim()
      .toLowerCase() === "stock_count"
  )
    return true;
  const qty = Number(m.base_quantity ?? m.quantity ?? 0);
  return Number.isFinite(qty) && qty < 0;
}

export function resolveWarehouseStockMaps(input: {
  balances: readonly RawBalanceRow[];
  warehouses: readonly ActiveWarehouseRow[];
  activeWarehouseId: string | null;
  movements?: readonly RawMovementRow[];
}) {
  const activeWarehouseIds = new Set(
    input.warehouses.map((w) => (w.id ? String(w.id) : "")).filter(Boolean),
  );
  const hasMultipleActiveWarehouses = activeWarehouseIds.size > 1;
  const activeWhId =
    input.activeWarehouseId && activeWarehouseIds.has(input.activeWarehouseId)
      ? input.activeWarehouseId
      : null;

  const stockMap = new Map<string, number>();
  const variantStockMap = new Map<string, number>();
  const productWarehouseStock = new Map<string, Map<string, number>>();
  const productsWithOtherBranchBalance = new Set<string>();
  const variantsWithOtherBranchBalance = new Set<string>();

  for (const b of input.balances) {
    if (!b.product_id) continue;
    const pid = String(b.product_id);
    const vid = b.variant_id ? String(b.variant_id) : null;
    const whId = b.warehouse_id ? String(b.warehouse_id) : null;
    const qty = Number(b.quantity ?? 0);

    if (whId && activeWarehouseIds.has(whId)) {
      let byWh = productWarehouseStock.get(pid);
      if (!byWh) {
        byWh = new Map<string, number>();
        productWarehouseStock.set(pid, byWh);
      }
      byWh.set(whId, (byWh.get(whId) ?? 0) + qty);
    }

    const matchesActiveWarehouse =
      !activeWhId ||
      !whId ||
      whId === activeWhId ||
      (!hasMultipleActiveWarehouses && !activeWarehouseIds.has(whId));

    if (!matchesActiveWarehouse) {
      if (whId && activeWarehouseIds.has(whId) && qty > 0) {
        productsWithOtherBranchBalance.add(pid);
        if (vid) variantsWithOtherBranchBalance.add(vid);
      }
      continue;
    }

    stockMap.set(pid, (stockMap.get(pid) ?? 0) + qty);
    if (vid) {
      variantStockMap.set(vid, (variantStockMap.get(vid) ?? 0) + qty);
    }
  }

  const reducingProductIds = new Set<string>();
  const reducingVariantIds = new Set<string>();
  for (const m of input.movements ?? []) {
    if (!m.product_id) continue;
    const whId = m.warehouse_id ? String(m.warehouse_id) : null;
    if (activeWhId && whId && whId !== activeWhId) continue;
    if (!isReducingOrCountMovement(m)) continue;
    reducingProductIds.add(String(m.product_id));
    if (m.variant_id) reducingVariantIds.add(String(m.variant_id));
  }

  const defaultWhId = pickDefaultWarehouseId(input.warehouses);

  return {
    effectiveActiveWarehouseId: activeWhId,
    getProductStock(productId: string, fallbackProductStock: unknown): number {
      const fallback = Number(fallbackProductStock ?? 0);
      if (stockMap.has(productId)) {
        const bal = stockMap.get(productId)!;
        if (
          bal === 0 &&
          fallback > 0 &&
          !productsWithOtherBranchBalance.has(productId) &&
          !reducingProductIds.has(productId)
        ) {
          return fallback;
        }
        return bal;
      }
      if (productsWithOtherBranchBalance.has(productId)) return 0;
      return fallback;
    },
    getVariantStock(variantId: string, fallbackVariantStock: unknown): number {
      const fallback = Number(fallbackVariantStock ?? 0);
      if (variantStockMap.has(variantId)) {
        const bal = variantStockMap.get(variantId)!;
        if (
          bal === 0 &&
          fallback > 0 &&
          !variantsWithOtherBranchBalance.has(variantId) &&
          !reducingVariantIds.has(variantId)
        ) {
          return fallback;
        }
        return bal;
      }
      if (variantsWithOtherBranchBalance.has(variantId)) return 0;
      return fallback;
    },
    getProductWarehouseBreakdown(productId: string): ReadonlyMap<string, number> {
      return productWarehouseStock.get(productId) ?? new Map<string, number>();
    },
    resolveTargetWarehouse(productId: string): string | null {
      if (activeWhId) return activeWhId;
      const byWh = productWarehouseStock.get(productId);
      if (byWh && byWh.size > 0) {
        let bestWh: string | null = null;
        let bestQty = -Infinity;
        for (const [whId, qty] of byWh.entries()) {
          if (qty > bestQty) {
            bestQty = qty;
            bestWh = whId;
          }
        }
        if (bestWh && bestQty > 0) return bestWh;
      }
      return defaultWhId;
    },
  };
}

export type PlannedStockAdjustment = {
  warehouseId: string;
  targetQuantity: number;
  delta: number;
};

export function planWarehouseStockTargets(input: {
  desiredTotal: number;
  currentTotal: number;
  activeWarehouseId: string | null;
  defaultWarehouseId: string | null;
  warehouseBreakdown?: ReadonlyMap<string, number>;
}): PlannedStockAdjustment[] {
  const desired = Math.max(0, Number(input.desiredTotal) || 0);
  const current = Math.max(0, Number(input.currentTotal) || 0);
  if (desired === current) return [];

  if (input.activeWarehouseId) {
    return [
      {
        warehouseId: input.activeWarehouseId,
        targetQuantity: desired,
        delta: desired - current,
      },
    ];
  }

  const byWh = input.warehouseBreakdown ?? new Map<string, number>();
  let primaryWh = input.defaultWarehouseId;
  let primaryQty = primaryWh ? (byWh.get(primaryWh) ?? 0) : 0;

  let bestPositiveWh: string | null = null;
  let bestPositiveQty = -1;
  let stockedSum = 0;
  for (const [whId, qty] of byWh.entries()) {
    stockedSum += qty;
    if (qty > bestPositiveQty) {
      bestPositiveQty = qty;
      bestPositiveWh = whId;
    }
  }

  if (bestPositiveWh && bestPositiveQty > 0) {
    primaryWh = bestPositiveWh;
    primaryQty = bestPositiveQty;
  }
  if (!primaryWh) return [];

  const otherWhSum = stockedSum - primaryQty;
  if (desired >= otherWhSum) {
    const targetQuantity = desired - otherWhSum;
    const delta = desired - current;
    return delta === 0 ? [] : [{ warehouseId: primaryWh, targetQuantity, delta }];
  }

  // Desired total is less than the sum of other stocked branches: count down across stocked branches
  let remainingTarget = desired;
  const plan: PlannedStockAdjustment[] = [];
  const sortedBranches = Array.from(byWh.entries()).sort((a, b) => b[1] - a[1]);
  for (const [whId, qty] of sortedBranches) {
    const nextQty = Math.min(Math.max(0, qty), remainingTarget);
    remainingTarget = Math.max(0, remainingTarget - nextQty);
    if (nextQty !== qty) {
      plan.push({
        warehouseId: whId,
        targetQuantity: nextQty,
        delta: nextQty - qty,
      });
    }
  }
  if (plan.length === 0) {
    return [{ warehouseId: primaryWh, targetQuantity: desired, delta: desired - current }];
  }
  return plan;
}

export type StockCountScope = "all" | "changed" | "low";

export function filterStockCountItems<
  T extends Pick<
    ShopItem,
    "id" | "name" | "category" | "categoryId" | "sku" | "barcode" | "stock" | "lowStockAlert"
  >,
>(
  items: readonly T[],
  opts: {
    query?: string;
    categoryFilter?: string;
    scope?: StockCountScope;
    draftCounts?: Readonly<Record<string, number>>;
  },
): T[] {
  const q = (opts.query ?? "").trim().toLowerCase();
  const categoryFilter = opts.categoryFilter ?? "all";
  const scope = opts.scope ?? "all";
  const draftCounts = opts.draftCounts ?? {};

  return items.filter((item) => {
    if (categoryFilter === "uncategorized") {
      if (item.categoryId) return false;
    } else if (categoryFilter !== "all" && item.categoryId !== categoryFilter) {
      return false;
    }

    if (scope === "changed") {
      const draft = draftCounts[item.id];
      if (draft === undefined || draft === item.stock) return false;
    } else if (scope === "low") {
      if (item.stock > item.lowStockAlert) return false;
    }

    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q) ||
      (item.sku ?? "").toLowerCase().includes(q) ||
      (item.barcode ?? "").toLowerCase().includes(q)
    );
  });
}

export function summarizeStockCountDraft<T extends Pick<ShopItem, "id" | "stock">>(
  items: readonly T[],
  draftCounts: Readonly<Record<string, number>>,
) {
  let changedCount = 0;
  let increaseCount = 0;
  let decreaseCount = 0;
  let lowCount = 0;

  for (const item of items) {
    const counted = draftCounts[item.id];
    if (counted !== undefined && counted !== item.stock) {
      changedCount += 1;
      if (counted > item.stock) increaseCount += 1;
      else decreaseCount += 1;
    }
    if (
      "lowStockAlert" in item &&
      Number(item.stock) <= Number((item as unknown as ShopItem).lowStockAlert)
    ) {
      lowCount += 1;
    }
  }

  return {
    totalItems: items.length,
    changedCount,
    increaseCount,
    decreaseCount,
    lowCount,
  };
}

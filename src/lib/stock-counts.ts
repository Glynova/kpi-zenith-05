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

export type ActiveWarehouseRow = {
  id?: unknown;
};

export function resolveWarehouseStockMaps(input: {
  balances: readonly RawBalanceRow[];
  warehouses: readonly ActiveWarehouseRow[];
  activeWarehouseId: string | null;
}) {
  const activeWarehouseIds = new Set(
    input.warehouses.map((w) => (w.id ? String(w.id) : "")).filter(Boolean),
  );
  const hasMultipleActiveWarehouses = activeWarehouseIds.size > 1;
  const activeWhId = input.activeWarehouseId;

  const stockMap = new Map<string, number>();
  const variantStockMap = new Map<string, number>();
  const productsWithOtherBranchBalance = new Set<string>();
  const variantsWithOtherBranchBalance = new Set<string>();

  for (const b of input.balances) {
    if (!b.product_id) continue;
    const pid = String(b.product_id);
    const vid = b.variant_id ? String(b.variant_id) : null;
    const whId = b.warehouse_id ? String(b.warehouse_id) : null;
    const qty = Number(b.quantity ?? 0);

    const matchesActiveWarehouse =
      !activeWhId ||
      !whId ||
      whId === activeWhId ||
      (!hasMultipleActiveWarehouses && !activeWarehouseIds.has(whId));

    if (!matchesActiveWarehouse) {
      if (whId && activeWarehouseIds.has(whId)) {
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

  return {
    getProductStock(productId: string, fallbackProductStock: unknown): number {
      if (stockMap.has(productId)) return stockMap.get(productId)!;
      if (productsWithOtherBranchBalance.has(productId)) return 0;
      return Number(fallbackProductStock ?? 0);
    },
    getVariantStock(variantId: string, fallbackVariantStock: unknown): number {
      if (variantStockMap.has(variantId)) return variantStockMap.get(variantId)!;
      if (variantsWithOtherBranchBalance.has(variantId)) return 0;
      return Number(fallbackVariantStock ?? 0);
    },
  };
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
    if ("lowStockAlert" in item && Number(item.stock) <= Number((item as ShopItem).lowStockAlert)) {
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

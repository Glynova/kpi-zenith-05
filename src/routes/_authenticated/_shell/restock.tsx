import { useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { AlertTriangle, CheckCircle2, Package, ShoppingBag } from "lucide-react";

import {
  BackHeader,
  FilterPills,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  PrimaryButton,
  SearchField,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { useShopStore } from "@/lib/shop-store";

export const Route = createFileRoute("/_authenticated/_shell/restock")({
  component: RestockPage,
});

type RestockBucket = "all" | "out" | "low";

function RestockPage() {
  const navigate = useNavigate();
  const { state, loading, formatPhp } = useShopStore();
  const [filter, setFilter] = useState<RestockBucket>("all");
  const [query, setQuery] = useState("");

  const lowItems = useMemo(() => {
    return state.items
      .filter((item) => item.trackStock !== false && item.stock <= item.lowStockAlert)
      .sort((a, b) => a.stock - b.stock);
  }, [state.items]);

  const counts = useMemo(() => {
    let out = 0;
    let low = 0;
    for (const item of lowItems) {
      if (item.stock <= 0) out += 1;
      else low += 1;
    }
    return { all: lowItems.length, out, low };
  }, [lowItems]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return lowItems.filter((item) => {
      if (filter === "out" && item.stock > 0) return false;
      if (filter === "low" && item.stock <= 0) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        (item.sku ?? "").toLowerCase().includes(q)
      );
    });
  }, [lowItems, filter, query]);

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Running low" backTo="/stock" />
        <ShopLoadingState label="Checking stock levels..." />
      </PageStage>
    );
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Running low"
        backTo="/stock"
        right={
          <Link
            to="/purchase-orders"
            className="inline-flex h-10 items-center gap-1.5 rounded-[10px] bg-primary px-3.5 text-xs font-bold text-primary-foreground shadow-sm transition hover:bg-primary/90"
          >
            <ShoppingBag className="size-4" />
            Supplier orders
          </Link>
        }
      />

      <SearchField value={query} onChange={setQuery} placeholder="Search low stock items or SKU" />

      <FilterPills<RestockBucket>
        singleRow
        value={filter}
        onChange={setFilter}
        options={[
          { id: "all", label: `All (${counts.all})` },
          { id: "out", label: `Out of stock (${counts.out})` },
          { id: "low", label: `Low (${counts.low})` },
        ]}
      />

      <GroupCard>
        {filtered.length === 0 ? (
          <div className="space-y-3 p-8 text-center">
            <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-success/10 text-success">
              {lowItems.length === 0 ? (
                <CheckCircle2 className="size-6" />
              ) : (
                <Package className="size-6" />
              )}
            </div>
            <h2 className="font-display text-base font-bold text-foreground">
              {lowItems.length === 0 ? "All items are well stocked" : "No items match your search"}
            </h2>
            <div className="flex justify-center gap-2 pt-1">
              <PrimaryButton inline onClick={() => navigate({ to: "/stock-counts" })}>
                Run stock count
              </PrimaryButton>
            </div>
          </div>
        ) : (
          filtered.map((item) => {
            const outOfStock = item.stock <= 0;
            return (
              <ListRow
                key={item.id}
                onClick={() =>
                  navigate({
                    to: "/products/$productId",
                    params: { productId: item.id },
                  })
                }
                leading={
                  <IconTile tone={outOfStock ? "red" : "amber"}>
                    <AlertTriangle className="size-5" />
                  </IconTile>
                }
                title={item.name}
                subtitle={`${item.category || "General"} · Alert at ${item.lowStockAlert} ${item.sellBy} · Cost ${formatPhp(item.cost)}`}
                trailing={
                  <StatusPill tone={outOfStock ? "red" : "amber"} className="tabular-nums">
                    {outOfStock ? "Out (0)" : `${item.stock} ${item.sellBy}`}
                  </StatusPill>
                }
                showChevron
              />
            );
          })
        )}
      </GroupCard>
    </PageStage>
  );
}

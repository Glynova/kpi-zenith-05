import { useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Layers, Package } from "lucide-react";

import {
  BackHeader,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  SearchField,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { useShopStore } from "@/lib/shop-store";

export const Route = createFileRoute("/_authenticated/_shell/variants")({
  component: VariantsPage,
});

function VariantsPage() {
  const navigate = useNavigate();
  const { state, loading, formatPhp } = useShopStore();
  const [query, setQuery] = useState("");

  const variantItems = useMemo(
    () => state.items.filter((it) => it.hasVariants || (it.variants?.length ?? 0) > 0),
    [state.items],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return variantItems;
    return variantItems.filter(
      (it) =>
        it.name.toLowerCase().includes(q) ||
        (it.variants ?? []).some(
          (v) => v.name.toLowerCase().includes(q) || (v.sku ?? "").toLowerCase().includes(q),
        ),
    );
  }, [variantItems, query]);

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Product variants" backTo="/stock" />
        <ShopLoadingState label="Loading product variants..." />
      </PageStage>
    );
  }

  return (
    <PageStage size="balanced">
      <BackHeader title="Product variants" backTo="/stock" />

      <SearchField value={query} onChange={setQuery} placeholder="Search variant items or SKUs" />

      {filtered.length === 0 ? (
        <GroupCard className="space-y-2 p-8 text-center">
          <Layers className="mx-auto size-8 text-muted-foreground" />
          <h2 className="font-display text-base font-bold text-foreground">
            {variantItems.length === 0
              ? "No multi-variant products yet"
              : "No matching variant products"}
          </h2>
          <p className="text-sm text-muted-foreground">
            Open any item from Stock to configure size, flavor, or color variants.
          </p>
        </GroupCard>
      ) : (
        <div className="space-y-4">
          {filtered.map((item) => (
            <GroupCard key={item.id} className="overflow-hidden">
              <ListRow
                onClick={() =>
                  navigate({ to: "/products/$productId", params: { productId: item.id } })
                }
                leading={
                  <IconTile tone="violet">
                    <Package className="size-5" />
                  </IconTile>
                }
                title={item.name}
                subtitle={`${item.variants?.length ?? 0} variants · Total stock: ${item.stock} ${item.sellBy}`}
                trailing={<StatusPill tone="slate">{formatPhp(item.price)}</StatusPill>}
                showChevron
              />
              {(item.variants ?? []).length > 0 && (
                <div className="divide-y divide-divider border-t border-divider bg-muted/20 px-4 py-1">
                  {(item.variants ?? []).map((variant) => (
                    <div
                      key={variant.id}
                      className="flex items-center justify-between gap-3 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-bold text-foreground">{variant.name}</span>
                        {variant.sku && (
                          <span className="ml-2 font-mono text-muted-foreground">
                            {variant.sku}
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-2 tabular-nums">
                        <span className="font-semibold text-muted-foreground">
                          {variant.stock} {item.sellBy}
                        </span>
                        <StatusPill tone="blue">Cost {formatPhp(variant.cost)}</StatusPill>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </GroupCard>
          ))}
        </div>
      )}
    </PageStage>
  );
}

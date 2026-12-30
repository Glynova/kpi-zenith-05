import { useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowDownLeft, ArrowUpRight, ClipboardCheck } from "lucide-react";

import {
  BackHeader,
  FilterPills,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  SearchField,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { Button } from "@/components/ui/button";
import { useShopStore, type StockMovementDirection } from "@/lib/shop-store";
import { filterStockMovements, SYSTEM_MOVEMENT_ACTOR } from "@/lib/stock-history";

export const Route = createFileRoute("/_authenticated/_shell/inventory")({
  component: StockHistoryPage,
});

type MovementFilter = "all" | StockMovementDirection;

function formatSignedQty(signedQty: number, unit: string) {
  const rounded = Number.isInteger(signedQty) ? String(signedQty) : signedQty.toFixed(2);
  const prefix = signedQty > 0 ? "+" : "";
  return `${prefix}${rounded} ${unit}`.trim();
}

function StockHistoryPage() {
  const navigate = useNavigate();
  const { state, loading } = useShopStore();
  const [filter, setFilter] = useState<MovementFilter>("all");
  const [query, setQuery] = useState("");

  const counts = useMemo(() => {
    let inCount = 0;
    let outCount = 0;
    let adjCount = 0;
    for (const m of state.stockMovements) {
      if (m.direction === "in") inCount += 1;
      else if (m.direction === "out") outCount += 1;
      else adjCount += 1;
    }
    return {
      all: state.stockMovements.length,
      in: inCount,
      out: outCount,
      adjustment: adjCount,
    };
  }, [state.stockMovements]);

  const filtered = useMemo(
    () => filterStockMovements(state.stockMovements, { direction: filter, query }),
    [filter, query, state.stockMovements],
  );

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Stock history" backTo="/stock" />
        <ShopLoadingState label="Loading stock movements..." />
      </PageStage>
    );
  }

  const trimmedQuery = query.trim();

  return (
    <PageStage size="balanced">
      <BackHeader title="Stock history" backTo="/stock" />

      <div className="space-y-3">
        <SearchField
          value={query}
          onChange={setQuery}
          placeholder="Search item, reference, reason, or account"
        />

        <FilterPills<MovementFilter>
          singleRow
          value={filter}
          onChange={setFilter}
          options={[
            { id: "all", label: `All (${counts.all})` },
            { id: "in", label: `In (${counts.in})` },
            { id: "out", label: `Out (${counts.out})` },
            { id: "adjustment", label: `Adjustments (${counts.adjustment})` },
          ]}
        />
      </div>

      <GroupCard>
        {filtered.length === 0 ? (
          <div className="space-y-3 p-7 text-center">
            <h2 className="font-display text-base font-bold text-foreground">
              {trimmedQuery
                ? `No stock movements match "${trimmedQuery}"`
                : filter === "all"
                  ? "No stock movements yet"
                  : `No ${filter === "adjustment" ? "adjustment" : filter} movements yet`}
            </h2>
            {trimmedQuery ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-xl font-semibold"
                onClick={() => setQuery("")}
              >
                Clear search
              </Button>
            ) : null}
          </div>
        ) : (
          filtered.map((entry) => {
            const isPositive = entry.signedQuantity > 0;
            const isNegative = entry.signedQuantity < 0;
            const tone =
              entry.direction === "in" ? "green" : entry.direction === "out" ? "red" : "amber";
            const detailParts = [
              entry.typeLabel,
              entry.reason || entry.reference,
              entry.initiatedBy || SYSTEM_MOVEMENT_ACTOR,
              entry.date,
            ].filter(Boolean);

            return (
              <ListRow
                key={entry.id}
                onClick={
                  entry.itemId
                    ? () =>
                        navigate({
                          to: "/products/$productId",
                          params: { productId: entry.itemId },
                        })
                    : undefined
                }
                leading={
                  <IconTile tone={tone}>
                    {entry.direction === "in" ? (
                      <ArrowDownLeft className="size-5" />
                    ) : entry.direction === "adjustment" ? (
                      <ClipboardCheck className="size-5" />
                    ) : (
                      <ArrowUpRight className="size-5" />
                    )}
                  </IconTile>
                }
                title={entry.itemName}
                subtitle={detailParts.join(" · ")}
                trailing={
                  <StatusPill
                    tone={isPositive ? "green" : isNegative ? "red" : "amber"}
                    className="tabular-nums"
                  >
                    {formatSignedQty(entry.signedQuantity, entry.unit)}
                  </StatusPill>
                }
                showChevron={Boolean(entry.itemId)}
              />
            );
          })
        )}
      </GroupCard>
    </PageStage>
  );
}

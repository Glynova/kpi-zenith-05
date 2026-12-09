import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { AlertTriangle, Truck } from "lucide-react";

import {
  ActionBar,
  BackHeader,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  PrimaryButton,
  StatusPill,
} from "@/components/shop-ui";
import { useShopStore } from "@/lib/shop-store";

export const Route = createFileRoute("/_authenticated/_shell/restock")({
  component: RunningLowPage,
});

function RunningLowPage() {
  const navigate = useNavigate();
  const { state } = useShopStore();
  const lowItems = state.items.filter((i) => i.stock <= i.lowStockAlert);

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Running low"
        subtitle="Items that are out or close to running out."
        backTo="/stock"
        right={<StatusPill tone="amber">{lowItems.length} items</StatusPill>}
      />

      {lowItems.length === 0 ? (
        <GroupCard className="p-8 text-center">
          <p className="font-display text-lg font-bold text-foreground">Everything looks stocked</p>
          <p className="mt-1 text-sm text-muted-foreground">
            No items are below their alert level.
          </p>
        </GroupCard>
      ) : (
        <GroupCard>
          {lowItems.map((it) => (
            <ListRow
              key={it.id}
              onClick={() => navigate({ to: "/products/$productId", params: { productId: it.id } })}
              leading={
                <IconTile tone={it.stock === 0 ? "red" : "amber"}>
                  <AlertTriangle className="size-5" />
                </IconTile>
              }
              title={it.name}
              subtitle={`Alert below ${it.lowStockAlert} ${it.sellBy}`}
              trailing={
                it.stock === 0 ? (
                  <StatusPill tone="red">Out</StatusPill>
                ) : (
                  <StatusPill tone="amber">{it.stock} left</StatusPill>
                )
              }
              showChevron
            />
          ))}
        </GroupCard>
      )}

      <ActionBar>
        <PrimaryButton inline onClick={() => navigate({ to: "/purchase-orders" })}>
          <Truck className="size-4.5" />
          Order from supplier
        </PrimaryButton>
      </ActionBar>
    </PageStage>
  );
}

import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { SlidersHorizontal } from "lucide-react";

import {
  BackHeader,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { useShopStore } from "@/lib/shop-store";

export const Route = createFileRoute("/_authenticated/_shell/variants")({
  component: VariantsOptionsPage,
});

function VariantsOptionsPage() {
  const navigate = useNavigate();
  const { state, loading } = useShopStore();

  if (loading) {
    return <ShopLoadingState label="Loading sizes & options..." />;
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Sizes and options"
        subtitle="Tap any item to edit cup sizes, flavors, or add-ons."
        backTo="/stock"
      />

      <GroupCard>
        {state.items.length === 0 ? (
          <div className="p-7 text-center">
            <p className="font-display text-base font-bold text-foreground">No items yet</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Add items under Stock first, then configure their sizes or add-ons.
            </p>
          </div>
        ) : (
          state.items.map((item) => {
            const count = item.optionGroups?.reduce((s, g) => s + g.choices.length, 0) ?? 0;
            return (
              <ListRow
                key={item.id}
                onClick={() =>
                  navigate({ to: "/products/$productId", params: { productId: item.id } })
                }
                leading={
                  <IconTile tone={item.tone}>
                    <SlidersHorizontal className="size-5" />
                  </IconTile>
                }
                title={item.name}
                subtitle={
                  count > 0 ? `${count} size / add-on options` : "Tap to add sizes or extras"
                }
                trailing={<StatusPill tone={count > 0 ? "blue" : "slate"}>{count}</StatusPill>}
                showChevron
              />
            );
          })
        )}
      </GroupCard>
    </PageStage>
  );
}

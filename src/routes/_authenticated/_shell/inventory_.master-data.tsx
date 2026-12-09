import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Tags, Truck, Ruler } from "lucide-react";

import { BackHeader, GroupCard, IconTile, ListRow, PageStage } from "@/components/shop-ui";

export const Route = createFileRoute("/_authenticated/_shell/inventory_/master-data")({
  component: StockSetupHubPage,
});

function StockSetupHubPage() {
  const navigate = useNavigate();

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Shop setup lists"
        subtitle="Groups, ways to sell, and suppliers."
        backTo="/stock"
      />

      <GroupCard>
        <ListRow
          onClick={() => navigate({ to: "/categories" })}
          leading={
            <IconTile tone="blue">
              <Tags className="size-5" />
            </IconTile>
          }
          title="Item groups"
          subtitle="Organize items into groups"
          showChevron
        />
        <ListRow
          onClick={() => navigate({ to: "/units" })}
          leading={
            <IconTile tone="green">
              <Ruler className="size-5" />
            </IconTile>
          }
          title="Ways to sell"
          subtitle="Piece, cup, box, kg, liter"
          showChevron
        />
        <ListRow
          onClick={() => navigate({ to: "/suppliers" })}
          leading={
            <IconTile tone="amber">
              <Truck className="size-5" />
            </IconTile>
          }
          title="Suppliers"
          subtitle="People and companies you order from"
          showChevron
        />
      </GroupCard>
    </PageStage>
  );
}

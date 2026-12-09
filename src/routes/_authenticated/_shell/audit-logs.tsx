import { createFileRoute } from "@tanstack/react-router";
import { ScrollText } from "lucide-react";

import {
  BackHeader,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  ShopLoadingState,
} from "@/components/shop-ui";
import { useShopStore } from "@/lib/shop-store";

export const Route = createFileRoute("/_authenticated/_shell/audit-logs")({
  component: ActivityLogPage,
});

function ActivityLogPage() {
  const { state, loading } = useShopStore();

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Activity" backTo="/more" />
        <ShopLoadingState />
      </PageStage>
    );
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Activity"
        subtitle="See who changed prices, gave discounts, or edited stock."
        backTo="/more"
      />

      {state.activities.length === 0 ? (
        <GroupCard className="p-8 text-center">
          <p className="font-display text-lg font-bold text-foreground">No activity logged yet</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Price edits, stock counts, and refunds appear here automatically.
          </p>
        </GroupCard>
      ) : (
        <GroupCard>
          {state.activities.map((act) => (
            <ListRow
              key={act.id}
              leading={
                <IconTile tone={act.tone}>
                  <ScrollText className="size-5" />
                </IconTile>
              }
              title={act.action}
              subtitle={`${act.actor} · ${act.time}`}
            />
          ))}
        </GroupCard>
      )}
    </PageStage>
  );
}

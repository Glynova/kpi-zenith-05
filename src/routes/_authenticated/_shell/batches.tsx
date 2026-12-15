import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Clock } from "lucide-react";
import { toast } from "sonner";

import {
  BackHeader,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";

export const Route = createFileRoute("/_authenticated/_shell/batches")({
  component: ExpiringSoonPage,
});

function ExpiringSoonPage() {
  const { state, loading, recordWastage } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const [busyId, setBusyId] = useState<string | null>(null);

  if (loading) {
    return <ShopLoadingState label="Checking expiry dates..." />;
  }

  const expiring = state.items.filter((i) => Boolean(i.expiryDate));

  return (
    <PageStage size="balanced">
      <BackHeader title="Expiring soon" backTo="/stock" />

      <ReadOnlyUpgradeNotice actionLabel="write off expired stock" />

      <GroupCard>
        {expiring.length === 0 ? (
          <div className="p-7 text-center">
            <h2 className="font-display text-base font-bold text-foreground">No expiring items</h2>
          </div>
        ) : (
          expiring.map((it) => {
            const isTomorrow = it.expiryDate?.toLowerCase().includes("tomorrow");
            return (
              <ListRow
                key={it.id}
                leading={
                  <IconTile tone={isTomorrow ? "red" : "amber"}>
                    <Clock className="size-5" />
                  </IconTile>
                }
                title={it.name}
                subtitle={`${it.stock} ${it.sellBy} left · Expires ${it.expiryDate}`}
                trailing={
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    <StatusPill tone={isTomorrow ? "red" : "amber"}>{it.expiryDate}</StatusPill>
                    <button
                      type="button"
                      disabled={isReadOnly || busyId === it.id}
                      title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                      onClick={async () => {
                        if (isReadOnly) {
                          toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
                          return;
                        }
                        setBusyId(it.id);
                        try {
                          await recordWastage(it.id, 1, "Expired");
                          toast.success(`Marked 1 ${it.name} as spoiled`);
                        } catch (err) {
                          toast.error(
                            err instanceof Error ? err.message : "Could not record wastage.",
                          );
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="whitespace-nowrap rounded-full bg-muted px-3 py-1 text-xs font-semibold text-muted-foreground hover:bg-red-50 hover:text-destructive disabled:opacity-50 dark:hover:bg-red-500/15"
                    >
                      {busyId === it.id ? "Saving..." : "Write off 1"}
                    </button>
                  </div>
                }
              />
            );
          })
        )}
      </GroupCard>
    </PageStage>
  );
}

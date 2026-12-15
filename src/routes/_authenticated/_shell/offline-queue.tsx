import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { CloudOff } from "lucide-react";
import { toast } from "sonner";

import {
  ActionBar,
  BackHeader,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  PrimaryButton,
  ShopBannerToast,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { useShopStore } from "@/lib/shop-store";
import { useWorkspaceWriteAccess } from "@/lib/subscription-guard";

export const Route = createFileRoute("/_authenticated/_shell/offline-queue")({
  component: WaitingToSendPage,
});

function WaitingToSendPage() {
  const { state, loading, syncOfflineQueue, formatPhp } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const [backOnline, setBackOnline] = useState(false);
  const [syncing, setSyncing] = useState(false);

  if (loading) {
    return <ShopLoadingState label="Checking offline queue..." />;
  }

  const queued = state.sales.filter((s) => s.queuedOffline);

  return (
    <PageStage size="narrow">
      <BackHeader title="Waiting to send" backTo="/pos" />

      <ReadOnlyUpgradeNotice actionLabel="sync queued sales" />

      {backOnline && (
        <ShopBannerToast tone="green" text="Back online — all waiting sales sent safely!" />
      )}

      <GroupCard>
        {queued.length === 0 ? (
          <div className="p-7 text-center">
            <h2 className="font-display text-lg font-bold text-foreground">All caught up</h2>
          </div>
        ) : (
          queued.map((sale) => (
            <ListRow
              key={sale.id}
              leading={
                <IconTile tone="amber">
                  <CloudOff className="size-5" />
                </IconTile>
              }
              title={`Receipt ${sale.receiptNo} · ${sale.customerName}`}
              subtitle={`${sale.timeLabel} · ${sale.method}`}
              trailing={<StatusPill tone="amber">{formatPhp(sale.total)}</StatusPill>}
            />
          ))
        )}
      </GroupCard>

      {queued.length > 0 && (
        <ActionBar>
          <PrimaryButton
            inline
            disabled={syncing || isReadOnly}
            title={isReadOnly ? "Renew in Billing to sync queued sales" : undefined}
            onClick={async () => {
              if (isReadOnly) return;
              setSyncing(true);
              try {
                const count = await syncOfflineQueue();
                setBackOnline(true);
                toast.success(`Synced ${count} queued sale${count === 1 ? "" : "s"}!`);
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Could not sync sales yet.");
              } finally {
                setSyncing(false);
              }
            }}
          >
            {syncing ? "Sending..." : "Send all now"}
          </PrimaryButton>
        </ActionBar>
      )}
    </PageStage>
  );
}

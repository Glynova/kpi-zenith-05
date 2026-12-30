import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  AlertCircle,
  CheckCircle2,
  CloudOff,
  HardDriveDownload,
  Package,
  Receipt,
  RefreshCw,
  Tags,
  Trash2,
  Truck,
  UserPlus,
  Wallet,
  Warehouse,
  Wifi,
  WifiOff,
} from "lucide-react";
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
import { listOfflineSales } from "@/lib/pos-queue";
import { formatOfflineBytes, usePwa } from "@/lib/pwa";
import { useShopStore } from "@/lib/shop-store";
import { useWorkspaceWriteAccess } from "@/lib/subscription-guard";

export const Route = createFileRoute("/_authenticated/_shell/offline-queue")({
  component: WaitingToSendPage,
});

function formatMutationIcon(kind: string) {
  if (kind === "expense_create" || kind === "x_reading_create")
    return <Receipt className="size-5" />;
  if (kind === "customer_create") return <UserPlus className="size-5" />;
  if (kind === "customer_collect" || kind === "register_open" || kind === "cash_txn") {
    return <Wallet className="size-5" />;
  }
  if (
    kind === "item_create" ||
    kind === "item_bulk_create" ||
    kind === "item_update" ||
    kind === "item_bulk_barcode" ||
    kind === "item_delete"
  ) {
    return <Package className="size-5" />;
  }
  if (kind === "category_create") return <Tags className="size-5" />;
  if (kind === "supplier_create") return <Truck className="size-5" />;
  return <Warehouse className="size-5" />;
}

function WaitingToSendPage() {
  const {
    state,
    loading,
    offlineSales,
    offlineMutations,
    offlineSyncing,
    offlineLastSyncedAt,
    syncOfflineQueue,
    discardOfflineSaleItem,
    discardOfflineMutationItem,
    formatPhp,
  } = useShopStore();
  const { isOnline, offlineReadiness, prepareForOffline } = usePwa();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const [backOnlineCount, setBackOnlineCount] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const savedSizeLabel = formatOfflineBytes(offlineReadiness.storageEstimateBytes);

  if (loading) {
    return <ShopLoadingState label="Checking offline queue..." />;
  }

  const totalPending = offlineSales.length + offlineMutations.length;

  async function handleRetrySale(saleId: string) {
    if (isReadOnly || !isOnline || offlineSyncing) return;
    setBusyId(saleId);
    try {
      await syncOfflineQueue({ onlySaleIds: [saleId] });
      const latest = state.businessId
        ? (await listOfflineSales(state.businessId)).find((s) => s.id === saleId)
        : undefined;
      if (!latest) {
        toast.success("Queued sale synced!");
      } else {
        toast.error(latest.lastError || "Could not sync queued sale.");
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleSyncAll() {
    if (isReadOnly || !isOnline || offlineSyncing) return;
    try {
      const count = await syncOfflineQueue();
      setBackOnlineCount(count);
      const remaining = state.businessId ? await listOfflineSales(state.businessId) : [];
      if (count > 0 && remaining.length === 0) {
        toast.success(`Synced ${count} offline update${count === 1 ? "" : "s"}!`);
      } else if (count > 0) {
        toast.success(
          `Synced ${count} update${count === 1 ? "" : "s"}; review remaining item${remaining.length === 1 ? "" : "s"} below.`,
        );
      } else {
        toast.info("Checked queue — review any failed items below.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not sync queued updates yet.");
    }
  }

  return (
    <PageStage size="narrow">
      <BackHeader title="Offline queue & sync" backTo="/pos" />

      <ReadOnlyUpgradeNotice actionLabel="sync queued updates" />

      <GroupCard className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:flex-nowrap">
        <div className="flex min-w-0 items-center gap-3">
          <IconTile tone={isOnline ? "green" : "amber"}>
            {isOnline ? <Wifi className="size-5" /> : <WifiOff className="size-5" />}
          </IconTile>
          <div className="min-w-0">
            <span className="block text-sm font-bold text-foreground">
              {isOnline ? "Connected to server" : "Offline mode active"}
            </span>
            <span className="block truncate text-xs text-muted-foreground">
              {!isOnline
                ? "New sales, items, stock edits, counts, wastage, expenses, and till updates save on this device and auto-sync when Wi-Fi returns."
                : offlineLastSyncedAt
                  ? `Last synced ${new Date(offlineLastSyncedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                  : "Auto-sync sends queued items automatically when Wi-Fi reconnects."}
            </span>
          </div>
        </div>
        <StatusPill tone={isOnline ? "green" : "amber"}>
          {isOnline ? "Online" : "Offline"}
        </StatusPill>
      </GroupCard>

      <GroupCard className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <IconTile
            tone={
              offlineReadiness.status === "ready"
                ? "green"
                : offlineReadiness.isPreparing
                  ? "blue"
                  : "amber"
            }
          >
            {offlineReadiness.isPreparing ? (
              <RefreshCw className="size-5 animate-spin" />
            ) : offlineReadiness.status === "ready" ? (
              <CheckCircle2 className="size-5" />
            ) : (
              <HardDriveDownload className="size-5" />
            )}
          </IconTile>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-foreground">Offline launch copy</span>
              <StatusPill
                tone={
                  offlineReadiness.status === "ready"
                    ? "green"
                    : offlineReadiness.isPreparing
                      ? "blue"
                      : "amber"
                }
              >
                {offlineReadiness.isPreparing
                  ? `Saving ${offlineReadiness.cachedRouteCount}/${offlineReadiness.totalCoreRoutes}`
                  : offlineReadiness.status === "ready"
                    ? "Ready offline"
                    : `${offlineReadiness.cachedRouteCount}/${offlineReadiness.totalCoreRoutes} pages`}
              </StatusPill>
            </div>
            <span className="mt-0.5 block text-xs text-muted-foreground tabular-nums">
              {offlineReadiness.cachedRouteCount}/{offlineReadiness.totalCoreRoutes} pages ·{" "}
              {offlineReadiness.cachedAssetCount} files saved
              {savedSizeLabel ? ` · ${savedSizeLabel} stored` : ""}
              {offlineReadiness.lastPreparedAt
                ? ` · Updated ${new Date(offlineReadiness.lastPreparedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                : ""}
            </span>
          </div>
        </div>
        <button
          type="button"
          disabled={!isOnline || offlineReadiness.isPreparing}
          onClick={() => {
            void prepareForOffline().then((ok) => {
              if (ok) toast.success("App saved for offline launch.");
              else toast.error("Reconnect briefly to finish saving offline pages.");
            });
          }}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-border bg-card px-3.5 text-xs font-bold text-foreground transition hover:bg-muted disabled:opacity-50 sm:min-h-9"
        >
          {offlineReadiness.isPreparing ? (
            <RefreshCw className="size-3.5 animate-spin" />
          ) : (
            <HardDriveDownload className="size-3.5" />
          )}
          {offlineReadiness.isPreparing
            ? "Saving..."
            : offlineReadiness.status === "ready"
              ? "Refresh offline copy"
              : "Save offline copy"}
        </button>
      </GroupCard>

      {backOnlineCount !== null && backOnlineCount > 0 && (
        <ShopBannerToast
          tone="green"
          text={`Synced ${backOnlineCount} saved update${backOnlineCount === 1 ? "" : "s"} safely!`}
        />
      )}

      {offlineSales.length > 0 && (
        <section className="space-y-2">
          <h2 className="px-1 text-xs font-bold uppercase tracking-[0.06em] text-muted-foreground">
            Queued POS sales ({offlineSales.length})
          </h2>
          <GroupCard>
            {offlineSales.map((sale) => {
              const saleRow = state.sales.find((s) => s.id === sale.id);
              const label = saleRow?.receiptNo ?? `OFFLINE-${sale.id.slice(0, 6).toUpperCase()}`;
              const customerLabel = sale.customerName || saleRow?.customerName || "Walk-in";
              const isBusy = busyId === sale.id || sale.status === "syncing";
              return (
                <div key={sale.id} className="border-b border-border/70 last:border-b-0">
                  <ListRow
                    leading={
                      <IconTile tone={sale.status === "failed" ? "red" : "amber"}>
                        {sale.status === "failed" ? (
                          <AlertCircle className="size-5" />
                        ) : (
                          <CloudOff className="size-5" />
                        )}
                      </IconTile>
                    }
                    title={`${label} · ${customerLabel}`}
                    subtitle={
                      sale.lastError
                        ? `Failed: ${sale.lastError}`
                        : `${new Date(sale.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · ${sale.lines.length} item${sale.lines.length === 1 ? "" : "s"}`
                    }
                    trailing={
                      <div className="flex items-center gap-2">
                        <StatusPill
                          tone={
                            sale.status === "failed"
                              ? "red"
                              : sale.status === "syncing"
                                ? "blue"
                                : "amber"
                          }
                        >
                          {formatPhp(sale.total)}
                        </StatusPill>
                      </div>
                    }
                  />
                  <div className="flex items-center justify-end gap-2 px-4 pb-3">
                    {isOnline && !isReadOnly && (
                      <button
                        type="button"
                        disabled={isBusy || offlineSyncing}
                        onClick={() => void handleRetrySale(sale.id)}
                        className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-lg border border-border bg-card px-3 text-xs font-bold text-foreground hover:bg-muted disabled:opacity-50 sm:h-8 sm:min-h-0 sm:px-2.5"
                      >
                        <RefreshCw className={`size-3 ${isBusy ? "animate-spin" : ""}`} />
                        Retry
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isBusy || offlineSyncing}
                      onClick={async () => {
                        setBusyId(sale.id);
                        try {
                          await discardOfflineSaleItem(sale.id);
                          toast.success("Removed queued sale from device.");
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-lg border border-border bg-card px-3 text-xs font-bold text-destructive hover:bg-destructive/10 disabled:opacity-50 sm:h-8 sm:min-h-0 sm:px-2.5"
                    >
                      <Trash2 className="size-3" />
                      Discard
                    </button>
                  </div>
                </div>
              );
            })}
          </GroupCard>
        </section>
      )}

      {offlineMutations.length > 0 && (
        <section className="space-y-2">
          <h2 className="px-1 text-xs font-bold uppercase tracking-[0.06em] text-muted-foreground">
            Queued shop updates ({offlineMutations.length})
          </h2>
          <GroupCard>
            {offlineMutations.map((mut) => {
              const isBusy = busyId === mut.id || mut.status === "syncing";
              return (
                <div key={mut.id} className="border-b border-border/70 last:border-b-0">
                  <ListRow
                    leading={
                      <IconTile tone={mut.status === "failed" ? "red" : "blue"}>
                        {mut.status === "failed" ? (
                          <AlertCircle className="size-5" />
                        ) : (
                          formatMutationIcon(mut.kind)
                        )}
                      </IconTile>
                    }
                    title={mut.title}
                    subtitle={mut.lastError ? `Failed: ${mut.lastError}` : mut.summary}
                    trailing={
                      <StatusPill
                        tone={
                          mut.status === "failed"
                            ? "red"
                            : mut.status === "syncing"
                              ? "blue"
                              : "amber"
                        }
                      >
                        {mut.status === "failed"
                          ? "Failed"
                          : mut.status === "syncing"
                            ? "Syncing"
                            : "Queued"}
                      </StatusPill>
                    }
                  />
                  <div className="flex items-center justify-end gap-2 px-4 pb-3">
                    {isOnline && !isReadOnly && (
                      <button
                        type="button"
                        disabled={isBusy || offlineSyncing}
                        onClick={async () => {
                          setBusyId(mut.id);
                          try {
                            await syncOfflineQueue({ onlyMutationIds: [mut.id] });
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-border bg-card px-3 text-xs font-bold text-foreground hover:bg-muted disabled:opacity-50 sm:h-8 sm:min-h-0 sm:px-2.5"
                      >
                        <RefreshCw className={`size-3 ${isBusy ? "animate-spin" : ""}`} />
                        Retry
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isBusy || offlineSyncing}
                      onClick={async () => {
                        setBusyId(mut.id);
                        try {
                          await discardOfflineMutationItem(mut.id);
                          toast.success("Removed queued update from device.");
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-border bg-card px-3 text-xs font-bold text-destructive hover:bg-destructive/10 disabled:opacity-50 sm:h-8 sm:min-h-0 sm:px-2.5"
                    >
                      <Trash2 className="size-3" />
                      Discard
                    </button>
                  </div>
                </div>
              );
            })}
          </GroupCard>
        </section>
      )}

      {totalPending === 0 && (
        <GroupCard>
          <div className="p-7 text-center">
            <h2 className="font-display text-lg font-bold text-foreground">All caught up</h2>
          </div>
        </GroupCard>
      )}

      {totalPending > 0 && (
        <ActionBar>
          <PrimaryButton
            inline
            disabled={offlineSyncing || isReadOnly || !isOnline}
            title={
              !isOnline
                ? "Reconnect to internet to send queued updates"
                : isReadOnly
                  ? "Renew in Billing to sync queued updates"
                  : undefined
            }
            onClick={() => void handleSyncAll()}
          >
            {offlineSyncing ? "Sending..." : isOnline ? "Send all now" : "Waiting for connection"}
          </PrimaryButton>
        </ActionBar>
      )}
    </PageStage>
  );
}

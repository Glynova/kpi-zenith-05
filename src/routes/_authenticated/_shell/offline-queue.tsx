import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  AlertCircle,
  CloudOff,
  KeyRound,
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
  ManagerPinModal,
  PageStage,
  PrimaryButton,
  ShopBannerToast,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { isManagerApprovalSyncError, listOfflineSales } from "@/lib/pos-queue";
import { usePwa } from "@/lib/pwa";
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
  const { isOnline } = usePwa();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const [backOnlineCount, setBackOnlineCount] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingPinSaleId, setPendingPinSaleId] = useState<string | null>(null);

  if (loading) {
    return <ShopLoadingState label="Checking offline queue..." />;
  }

  const totalPending = offlineSales.length + offlineMutations.length;
  const pendingPinSale = pendingPinSaleId
    ? (offlineSales.find((s) => s.id === pendingPinSaleId) ?? null)
    : null;
  const pendingPinSaleRow = pendingPinSale
    ? state.sales.find((s) => s.id === pendingPinSale.id)
    : undefined;
  const pendingPinSaleLabel = pendingPinSale
    ? (pendingPinSaleRow?.receiptNo ?? `OFFLINE-${pendingPinSale.id.slice(0, 6).toUpperCase()}`)
    : "";

  async function handleRetrySale(saleId: string, lastError?: string | null) {
    if (isReadOnly || !isOnline || offlineSyncing) return;
    if (isManagerApprovalSyncError(lastError)) {
      setPendingPinSaleId(saleId);
      return;
    }
    setBusyId(saleId);
    try {
      await syncOfflineQueue({ onlySaleIds: [saleId] });
      const latest = state.businessId
        ? (await listOfflineSales(state.businessId)).find((s) => s.id === saleId)
        : undefined;
      if (!latest) {
        toast.success("Queued sale synced!");
      } else if (isManagerApprovalSyncError(latest.lastError)) {
        setPendingPinSaleId(saleId);
      } else {
        toast.error(latest.lastError || "Could not sync queued sale.");
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleApproveAndRetrySale(saleId: string, pin: string) {
    if (isReadOnly || !isOnline || offlineSyncing) return;
    setBusyId(saleId);
    try {
      await syncOfflineQueue({ onlySaleIds: [saleId], pin });
      const latest = state.businessId
        ? (await listOfflineSales(state.businessId)).find((s) => s.id === saleId)
        : undefined;
      if (!latest) {
        toast.success("Sale approved and synced!");
      } else {
        toast.error(latest.lastError || "Could not approve and sync queued sale.");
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
      const approvalBlocked = remaining.find((s) => isManagerApprovalSyncError(s.lastError));
      if (count > 0 && !approvalBlocked) {
        toast.success(`Synced ${count} offline update${count === 1 ? "" : "s"}!`);
      } else if (approvalBlocked) {
        if (count > 0) {
          toast.success(
            `Synced ${count} update${count === 1 ? "" : "s"}; manager PIN needed for remaining sale.`,
          );
        }
        setPendingPinSaleId(approvalBlocked.id);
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

      <GroupCard className="flex items-center justify-between gap-3 px-4 py-3.5">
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
                ? "New sales, items, stock edits, counts, wastage, expenses, and till updates save on this device and auto-sync when online."
                : offlineLastSyncedAt
                  ? `Last synced ${new Date(offlineLastSyncedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                  : "Auto-sync sends queued items automatically when online."}
            </span>
          </div>
        </div>
        <StatusPill tone={isOnline ? "green" : "amber"}>
          {isOnline ? "Online" : "Offline"}
        </StatusPill>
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
              const needsApproval = isManagerApprovalSyncError(sale.lastError);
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
                        onClick={() => void handleRetrySale(sale.id, sale.lastError)}
                        className={
                          needsApproval
                            ? "inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-primary/40 bg-primary/10 px-2.5 text-xs font-bold text-primary hover:bg-primary/15 disabled:opacity-50"
                            : "inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-border bg-card px-2.5 text-xs font-bold text-foreground hover:bg-muted disabled:opacity-50"
                        }
                      >
                        {needsApproval ? (
                          <KeyRound className={`size-3 ${isBusy ? "animate-pulse" : ""}`} />
                        ) : (
                          <RefreshCw className={`size-3 ${isBusy ? "animate-spin" : ""}`} />
                        )}
                        {needsApproval ? "Approve & Retry" : "Retry"}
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
                      className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-border bg-card px-2.5 text-xs font-bold text-destructive hover:bg-destructive/10 disabled:opacity-50"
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
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-card px-2.5 text-xs font-bold text-foreground hover:bg-muted disabled:opacity-50"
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
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-card px-2.5 text-xs font-bold text-destructive hover:bg-destructive/10 disabled:opacity-50"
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

      <ManagerPinModal
        open={Boolean(pendingPinSale)}
        title="Manager approval required"
        reason={
          pendingPinSale
            ? `${pendingPinSaleLabel} (${formatPhp(pendingPinSale.total)}) needs an Owner or Manager 4–6 digit PIN to complete and sync.`
            : "Enter an Owner or Manager 4–6 digit PIN to complete and sync this sale."
        }
        confirmLabel="Approve & sync"
        onClose={() => setPendingPinSaleId(null)}
        onApproved={(enteredPin) => {
          if (!pendingPinSale) return;
          const targetId = pendingPinSale.id;
          setPendingPinSaleId(null);
          void handleApproveAndRetrySale(targetId, enteredPin);
        }}
      />
    </PageStage>
  );
}

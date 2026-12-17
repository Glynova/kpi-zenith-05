import { useMemo, useState } from "react";
import { createFileRoute, useNavigate, useSearch } from "@tanstack/react-router";
import {
  AlertTriangle,
  Barcode,
  CheckCircle2,
  Pencil,
  RotateCcw,
  ScanBarcode,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import {
  BackHeader,
  GroupCard,
  IconTile,
  InlineAddButton,
  PageStage,
  PrimaryButton,
  SearchField,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { addDaysIso, formatExpiryDisplayDate, todayLocalIso } from "@/lib/expiration";
import {
  computeReversibleSerialSyncs,
  computeSerialDeleteStockDelta,
  computeSerializedStockDrift,
  computeSerialStatusStockDelta,
  getSerialStatusInfo,
  getWarrantyStatus,
  matchesSerialSearch,
  parseBulkSerialInput,
  SERIAL_STATUS_LABELS,
  summarizeSerialCounts,
  type ReversibleSerialSyncEntry,
  type SerialFilterId,
  type SerialStatus,
  type ShopSerialRecord,
} from "@/lib/serials";
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/serials")({
  validateSearch: (search: Record<string, unknown>): { productId?: string } => ({
    productId:
      typeof search.productId === "string" && search.productId.trim()
        ? search.productId.trim()
        : undefined,
  }),
  component: SerialNumbersPage,
});

const STATUS_OPTIONS: SerialStatus[] = ["in_stock", "sold", "returned", "defective"];

function addMonthsIso(baseIso: string, months: number): string {
  const days = months === 6 ? 182 : months === 12 ? 365 : months * 30;
  return addDaysIso(baseIso, days);
}

function SerialNumbersPage() {
  const navigate = useNavigate();
  const routeSearch = useSearch({ strict: false }) as { productId?: string };
  const scopedProductId = routeSearch?.productId;

  const {
    state,
    loading,
    addSerialNumbers,
    updateSerialNumber,
    deleteSerialNumber,
    reconcileSerializedStock,
    restoreSerialSyncStock,
  } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();

  const [filter, setFilter] = useState<SerialFilterId>("all");
  const [query, setQuery] = useState("");

  // Add modal state
  const [addOpen, setAddOpen] = useState(false);
  const [addMode, setAddMode] = useState<"single" | "bulk">("single");
  const [addProductId, setAddProductId] = useState("");
  const [addSingleSerial, setAddSingleSerial] = useState("");
  const [addBulkText, setAddBulkText] = useState("");
  const [addStatus, setAddStatus] = useState<SerialStatus>("in_stock");
  const [addSupplierId, setAddSupplierId] = useState("");
  const [addPurchaseDate, setAddPurchaseDate] = useState(todayLocalIso());
  const [addWarrantyDate, setAddWarrantyDate] = useState("");
  const [addNotes, setAddNotes] = useState("");
  const [savingAdd, setSavingAdd] = useState(false);

  // Edit modal state
  const [editTarget, setEditTarget] = useState<ShopSerialRecord | null>(null);
  const [editSerialCode, setEditSerialCode] = useState("");
  const [editStatus, setEditStatus] = useState<SerialStatus>("in_stock");
  const [editSupplierId, setEditSupplierId] = useState("");
  const [editPurchaseDate, setEditPurchaseDate] = useState("");
  const [editWarrantyDate, setEditWarrantyDate] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  // Delete & sync recovery state
  const [deleteTarget, setDeleteTarget] = useState<ShopSerialRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [syncingStock, setSyncingStock] = useState(false);
  const [restoringProductId, setRestoringProductId] = useState<string | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<ReversibleSerialSyncEntry | null>(null);
  const [restoreQtyInput, setRestoreQtyInput] = useState("");
  const [savingRestore, setSavingRestore] = useState(false);

  const referenceIso = todayLocalIso();

  const sortedItems = useMemo(() => {
    return [...state.items].sort((a, b) => {
      if (Boolean(a.trackSerials) !== Boolean(b.trackSerials)) {
        return a.trackSerials ? -1 : 1;
      }
      return a.name.localeCompare(b.name);
    });
  }, [state.items]);

  const scopedItem = scopedProductId
    ? (state.items.find((it) => it.id === scopedProductId) ?? null)
    : null;

  const baseSerials = useMemo(() => {
    if (!scopedProductId) return state.serials;
    return state.serials.filter((s) => s.productId === scopedProductId);
  }, [state.serials, scopedProductId]);

  const counts = useMemo(() => summarizeSerialCounts(baseSerials), [baseSerials]);

  const filteredSerials = useMemo(() => {
    return baseSerials.filter((s) => {
      if (filter !== "all" && s.status !== filter) return false;
      return matchesSerialSearch(s, query);
    });
  }, [baseSerials, filter, query]);

  const existingSerialStrings = useMemo(
    () => state.serials.map((s) => s.serialNumber),
    [state.serials],
  );

  const bulkParseResult = useMemo(
    () => parseBulkSerialInput(addBulkText, existingSerialStrings),
    [addBulkText, existingSerialStrings],
  );

  const driftEntries = useMemo(
    () =>
      computeSerializedStockDrift({
        items: scopedProductId
          ? state.items.filter((it) => it.id === scopedProductId)
          : state.items,
        serials: state.serials,
        movements: state.stockMovements,
        activeWarehouseId: state.activeWarehouseId,
      }),
    [state.items, state.serials, state.stockMovements, state.activeWarehouseId, scopedProductId],
  );

  const reversibleSyncs = useMemo(
    () =>
      computeReversibleSerialSyncs({
        items: scopedProductId
          ? state.items.filter((it) => it.id === scopedProductId)
          : state.items,
        serials: state.serials,
        movements: state.stockMovements,
        activeWarehouseId: state.activeWarehouseId,
      }),
    [state.items, state.serials, state.stockMovements, state.activeWarehouseId, scopedProductId],
  );

  if (loading) {
    return <ShopLoadingState label="Loading serial numbers..." />;
  }

  function openAddModal() {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    const defaultItemId = scopedProductId || sortedItems[0]?.id || "";
    setAddProductId(defaultItemId);
    setAddMode("single");
    setAddSingleSerial("");
    setAddBulkText("");
    setAddStatus("in_stock");
    setAddSupplierId("");
    setAddPurchaseDate(referenceIso);
    setAddWarrantyDate("");
    setAddNotes("");
    setAddOpen(true);
  }

  function openEditModal(entry: ShopSerialRecord) {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    setEditTarget(entry);
    setEditSerialCode(entry.serialNumber);
    setEditStatus(entry.status);
    setEditSupplierId(entry.supplierId ?? "");
    setEditPurchaseDate(entry.purchaseDateIso ?? "");
    setEditWarrantyDate(entry.warrantyExpiryIso ?? "");
    setEditNotes(entry.notes ?? "");
  }

  async function handleSaveAdd(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    const targetPid = addProductId || sortedItems[0]?.id;
    if (!targetPid) {
      toast.error("Select an item first.");
      return;
    }

    const serialsToSave =
      addMode === "single"
        ? parseBulkSerialInput(addSingleSerial, existingSerialStrings).uniqueSerials
        : bulkParseResult.uniqueSerials;

    if (serialsToSave.length === 0) {
      if (addMode === "single" && addSingleSerial.trim()) {
        toast.error("This serial number is already tracked.");
      } else {
        toast.error("Enter at least one new serial number.");
      }
      return;
    }

    setSavingAdd(true);
    try {
      const addedCount = await addSerialNumbers({
        productId: targetPid,
        serialNumbers: serialsToSave,
        status: addStatus,
        supplierId: addSupplierId || null,
        purchaseDateIso: addPurchaseDate || null,
        warrantyExpiryIso: addWarrantyDate || null,
        notes: addNotes.trim() || null,
      });
      toast.success(
        addedCount === 1
          ? `Added serial ${serialsToSave[0]}`
          : `Added ${addedCount} serial numbers`,
      );
      setAddOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save serial numbers.");
    } finally {
      setSavingAdd(false);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editTarget) return;
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    const cleanSerial = editSerialCode.trim();
    if (!cleanSerial) {
      toast.error("Serial number cannot be blank.");
      return;
    }

    setSavingEdit(true);
    try {
      const res = await updateSerialNumber(editTarget.id, {
        serialNumber: cleanSerial,
        status: editStatus,
        supplierId: editSupplierId || null,
        purchaseDateIso: editPurchaseDate || null,
        warrantyExpiryIso: editWarrantyDate || null,
        notes: editNotes.trim() || null,
      });
      const stockSuffix =
        res.stockDelta === -1 ? " · -1 from stock" : res.stockDelta === 1 ? " · +1 to stock" : "";
      toast.success(`Updated ${cleanSerial}${stockSuffix}`);
      setEditTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update serial number.");
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    setDeleting(true);
    try {
      const res = await deleteSerialNumber(deleteTarget.id);
      const stockSuffix = res.stockDelta === -1 ? " · -1 from stock" : "";
      toast.success(`Deleted ${deleteTarget.serialNumber}${stockSuffix}`);
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete serial number.");
    } finally {
      setDeleting(false);
    }
  }

  async function handleReconcileStock() {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    setSyncingStock(true);
    try {
      const res = await reconcileSerializedStock(scopedProductId);
      if (res.updatedItems > 0) {
        const deltaNote =
          res.totalDelta < 0
            ? ` (${Math.abs(res.totalDelta)} sold deducted)`
            : res.totalDelta > 0
              ? ` (+${res.totalDelta} added)`
              : "";
        toast.success(
          `Updated stock for ${res.updatedItems} ${res.updatedItems === 1 ? "item" : "items"}${deltaNote}`,
        );
      } else {
        toast.info("All un-deducted sold serials are already accounted for.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not sync item stock.");
    } finally {
      setSyncingStock(false);
    }
  }

  function openRestoreDialog(entry: ReversibleSerialSyncEntry) {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    setRestoreTarget(entry);
    setRestoreQtyInput(String(entry.restoredTargetStock));
  }

  async function handleQuickRestore(entry: ReversibleSerialSyncEntry) {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    setRestoringProductId(entry.productId);
    try {
      const res = await restoreSerialSyncStock({
        productId: entry.productId,
        targetStock: entry.restoredTargetStock,
      });
      toast.success(
        `Restored ${entry.itemName} stock to ${res.newStock} (+${Math.max(0, res.delta)})`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not restore stock.");
    } finally {
      setRestoringProductId(null);
    }
  }

  async function handleConfirmRestore(e: React.FormEvent) {
    e.preventDefault();
    if (!restoreTarget) return;
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    const parsedQty = Number(restoreQtyInput);
    if (!Number.isFinite(parsedQty) || parsedQty < 0) {
      toast.error("Enter a valid quantity (0 or greater).");
      return;
    }
    setSavingRestore(true);
    try {
      const res = await restoreSerialSyncStock({
        productId: restoreTarget.productId,
        targetStock: parsedQty,
      });
      toast.success(`Updated ${restoreTarget.itemName} stock to ${res.newStock}`);
      setRestoreTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not restore stock.");
    } finally {
      setSavingRestore(false);
    }
  }

  const summaryCards: Array<{
    id: SerialStatus;
    label: string;
    count: number;
    accentClass: string;
  }> = [
    {
      id: "in_stock",
      label: "In stock",
      count: counts.inStock,
      accentClass: counts.inStock > 0 ? "text-success" : "text-foreground",
    },
    {
      id: "sold",
      label: "Sold",
      count: counts.sold,
      accentClass: "text-foreground",
    },
    {
      id: "returned",
      label: "Returned",
      count: counts.returned,
      accentClass: counts.returned > 0 ? "text-warning" : "text-foreground",
    },
    {
      id: "defective",
      label: "Defective",
      count: counts.defective,
      accentClass: counts.defective > 0 ? "text-destructive" : "text-foreground",
    },
  ];

  const filterTabs: Array<{ id: SerialFilterId; label: string; count: number }> = [
    { id: "all", label: "All", count: counts.all },
    { id: "in_stock", label: "In stock", count: counts.inStock },
    { id: "sold", label: "Sold", count: counts.sold },
    { id: "returned", label: "Returned", count: counts.returned },
    { id: "defective", label: "Defective", count: counts.defective },
  ];

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Serial numbers"
        backTo="/stock"
        right={
          <InlineAddButton
            label="Add serial"
            disabled={isReadOnly || sortedItems.length === 0}
            title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            onClick={openAddModal}
          />
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="manage serial numbers" />

      {scopedProductId && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-primary/25 bg-secondary/60 px-4 py-2.5 text-sm">
          <span className="font-semibold text-foreground">
            Showing serials for {scopedItem?.name ?? "selected item"}
          </span>
          <button
            type="button"
            onClick={() => navigate({ to: "/serials", search: {}, replace: true })}
            className="cursor-pointer rounded-[8px] border border-border bg-card px-2.5 py-1 text-xs font-bold text-foreground hover:bg-muted/60"
          >
            Show all items
          </button>
        </div>
      )}

      {reversibleSyncs.length > 0 && (
        <div className="space-y-2.5 rounded-[12px] border border-primary/30 bg-secondary/50 p-4">
          <div className="flex items-center gap-2 text-sm font-bold text-foreground">
            <RotateCcw className="size-4 shrink-0 text-primary" />
            <span>
              Previous serial sync reduced stock on {reversibleSyncs.length}{" "}
              {reversibleSyncs.length === 1 ? "item" : "items"}
            </span>
          </div>
          <div className="space-y-2">
            {reversibleSyncs.map((entry) => {
              const busy = restoringProductId === entry.productId;
              return (
                <div
                  key={entry.productId}
                  className="flex flex-col gap-2 border-t border-border/60 pt-2 first:border-t-0 first:pt-0 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 text-xs font-medium text-muted-foreground tabular-nums">
                    <span className="font-bold text-foreground">{entry.itemName}</span>
                    <span> · </span>
                    <span>Current stock: {entry.currentStock}</span>
                    <span> · </span>
                    <span>Deducted by sync: -{entry.deductedQty}</span>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isReadOnly || busy}
                      title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                      onClick={() => void handleQuickRestore(entry)}
                      className="inline-flex min-h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-[10px] bg-primary px-3.5 py-2 text-xs font-bold text-primary-foreground transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {busy
                        ? "Restoring..."
                        : `Restore stock (${entry.currentStock} -> ${entry.restoredTargetStock})`}
                    </button>
                    <button
                      type="button"
                      disabled={isReadOnly || busy}
                      title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                      onClick={() => openRestoreDialog(entry)}
                      className="inline-flex min-h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-[10px] border border-border bg-card px-3.5 py-2 text-xs font-bold text-foreground transition hover:bg-muted/60 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Adjust quantity
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {driftEntries.length > 0 && (
        <div className="flex flex-col gap-3 rounded-[12px] border border-warning/35 bg-warning/10 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 text-sm font-bold text-foreground">
              <AlertTriangle className="size-4 shrink-0 text-warning" />
              <span>
                {driftEntries.some((d) => d.hasUndeductedSoldSerials)
                  ? `Un-deducted sold serials on ${driftEntries.length} ${driftEntries.length === 1 ? "item" : "items"}`
                  : `In-stock serials exceed current stock on ${driftEntries.length} ${driftEntries.length === 1 ? "item" : "items"}`}
              </span>
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs font-medium text-muted-foreground tabular-nums">
              {driftEntries.slice(0, 3).map((d) => (
                <span key={d.productId}>
                  {d.itemName}: stock {d.stockQty} -&gt; {d.targetStock} (
                  {d.delta > 0 ? `+${d.delta}` : d.delta})
                </span>
              ))}
              {driftEntries.length > 3 && <span>+{driftEntries.length - 3} more</span>}
            </div>
          </div>
          <button
            type="button"
            disabled={isReadOnly || syncingStock}
            title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            onClick={() => void handleReconcileStock()}
            className="inline-flex min-h-10 shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-[10px] border border-border bg-card px-3.5 py-2 text-xs font-bold text-foreground transition hover:bg-muted/60 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {syncingStock
              ? "Syncing..."
              : driftEntries.every((d) => d.delta < 0)
                ? "Deduct sold serials"
                : "Sync serial stock"}
          </button>
        </div>
      )}

      {/* 4-Card Status Summary Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {summaryCards.map((card) => {
          const active = filter === card.id;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => setFilter(active ? "all" : card.id)}
              className={cn(
                "flex cursor-pointer flex-col justify-between rounded-[12px] border bg-card p-4 text-left shadow-[var(--shadow-card)] transition-colors",
                active
                  ? "border-primary ring-2 ring-primary/15"
                  : "border-border hover:border-foreground/25",
              )}
            >
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                {card.label}
              </span>
              <span
                className={cn(
                  "mt-2 font-display text-2xl font-extrabold tabular-nums",
                  card.accentClass,
                )}
              >
                {card.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filter Bar + Scanner Search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="no-scrollbar flex max-w-full flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5">
          {filterTabs.map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={cn(
                  "inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[10px] px-3.5 py-1.5 text-[13px] font-semibold transition",
                  active
                    ? "bg-pill-active text-pill-active-foreground shadow-xs"
                    : "border border-border bg-card text-muted-foreground hover:border-foreground/25 hover:text-foreground",
                )}
              >
                <span>{tab.label}</span>
                <span
                  className={cn(
                    "rounded-[6px] px-1.5 py-0.5 text-[11px] font-bold tabular-nums",
                    active
                      ? "bg-white/15 text-pill-active-foreground"
                      : "bg-muted text-muted-foreground",
                  )}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <SearchField
          value={query}
          onChange={setQuery}
          placeholder="Scan or search serial, item, supplier"
          className="sm:w-80"
        />
      </div>

      {/* Serial Ledger List */}
      <GroupCard>
        {filteredSerials.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
            <h2 className="font-display text-base font-bold text-foreground">
              {counts.all === 0
                ? "No serial numbers yet"
                : query.trim()
                  ? `No serial matching "${query.trim()}"`
                  : `No ${SERIAL_STATUS_LABELS[filter as SerialStatus]?.toLowerCase() ?? ""} serials`}
            </h2>
            {counts.all === 0 && !isReadOnly && sortedItems.length > 0 ? (
              <PrimaryButton inline onClick={openAddModal}>
                Add serial
              </PrimaryButton>
            ) : (query.trim() || filter !== "all") && counts.all > 0 ? (
              <button
                type="button"
                onClick={() => {
                  setFilter("all");
                  setQuery("");
                }}
                className="inline-flex h-9 cursor-pointer items-center rounded-[10px] border border-border bg-card px-3.5 text-xs font-bold text-foreground hover:bg-muted/60"
              >
                Show all ({counts.all})
              </button>
            ) : null}
          </div>
        ) : (
          filteredSerials.map((entry) => {
            const statusInfo = getSerialStatusInfo(entry.status);
            const warranty = getWarrantyStatus(entry.warrantyExpiryIso, referenceIso);
            const Icon =
              statusInfo.status === "in_stock"
                ? CheckCircle2
                : statusInfo.status === "returned"
                  ? RotateCcw
                  : statusInfo.status === "defective"
                    ? AlertTriangle
                    : Barcode;

            return (
              <div
                key={entry.id}
                className="flex flex-col gap-3 border-b border-divider px-4 py-3.5 last:border-b-0 sm:flex-row sm:items-center sm:justify-between sm:px-5"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3 sm:gap-3.5">
                  <IconTile tone={statusInfo.tone}>
                    <Icon className="size-5" />
                  </IconTile>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-mono text-[15px] font-bold tracking-tight text-foreground">
                        {entry.serialNumber}
                      </span>
                      <span className="text-xs font-semibold text-muted-foreground">
                        {entry.itemName}
                      </span>
                    </div>

                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-medium text-muted-foreground tabular-nums">
                      {entry.supplierName && <span>{entry.supplierName}</span>}
                      {entry.purchaseDateIso && (
                        <>
                          {entry.supplierName && <span aria-hidden="true">·</span>}
                          <span>Bought {formatExpiryDisplayDate(entry.purchaseDateIso)}</span>
                        </>
                      )}
                      {warranty.state !== "none" && (
                        <>
                          {(entry.supplierName || entry.purchaseDateIso) && (
                            <span aria-hidden="true">·</span>
                          )}
                          <span
                            className={cn(
                              "font-semibold",
                              warranty.state === "expired"
                                ? "text-destructive"
                                : warranty.state === "expiring"
                                  ? "text-warning"
                                  : "text-success",
                            )}
                          >
                            {warranty.label}
                          </span>
                        </>
                      )}
                      {entry.notes && (
                        <>
                          {(entry.supplierName ||
                            entry.purchaseDateIso ||
                            warranty.state !== "none") && <span aria-hidden="true">·</span>}
                          <span className="truncate">{entry.notes}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 sm:shrink-0 sm:justify-end">
                  <StatusPill tone={statusInfo.tone}>{statusInfo.label}</StatusPill>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isReadOnly}
                      title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : "Edit serial"}
                      onClick={() => openEditModal(entry)}
                      className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-[8px] border border-border bg-card px-2.5 text-xs font-semibold text-foreground hover:bg-muted/60 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Pencil className="size-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      disabled={isReadOnly}
                      title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : "Delete serial"}
                      onClick={() => setDeleteTarget(entry)}
                      className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-[8px] border border-border bg-card px-2.5 text-xs font-semibold text-destructive hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Trash2 className="size-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </GroupCard>

      {/* Add Serial(s) Dialog */}
      <Dialog
        open={addOpen}
        onOpenChange={(open) => {
          if (!open && !savingAdd) setAddOpen(false);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Add serial numbers</DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSaveAdd} className="space-y-4">
            {/* Single vs Bulk / Scanner Toggle */}
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: "single", label: "Single / Scan" },
                  { id: "bulk", label: "Bulk paste / Scanner list" },
                ] as const
              ).map((tab) => {
                const active = addMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setAddMode(tab.id)}
                    className={cn(
                      "h-10 cursor-pointer rounded-[10px] border px-3 text-xs font-bold transition sm:text-sm",
                      active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {/* Item selector */}
            <div className="space-y-1.5">
              <label
                htmlFor="serial-add-item"
                className="block text-xs font-bold uppercase tracking-wider text-muted-foreground"
              >
                Item
              </label>
              <select
                id="serial-add-item"
                value={addProductId}
                onChange={(e) => setAddProductId(e.target.value)}
                className="h-11 w-full rounded-[10px] border border-border bg-card px-3 text-sm font-semibold text-foreground focus:border-primary focus:outline-none"
              >
                {sortedItems.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.name}
                    {it.trackSerials ? " · Serial tracked" : ""}
                  </option>
                ))}
              </select>
            </div>

            {/* Serial Input (Single or Bulk) */}
            {addMode === "single" ? (
              <div className="space-y-1.5">
                <label
                  htmlFor="serial-single-input"
                  className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground"
                >
                  <ScanBarcode className="size-3.5 text-primary" />
                  <span>Serial number</span>
                </label>
                <input
                  id="serial-single-input"
                  type="text"
                  autoFocus
                  required
                  value={addSingleSerial}
                  onChange={(e) => setAddSingleSerial(e.target.value)}
                  placeholder="Scan barcode or type serial number"
                  className="h-11 w-full rounded-[10px] border border-border bg-card px-3.5 font-mono text-sm font-semibold text-foreground focus:border-primary focus:outline-none"
                />
              </div>
            ) : (
              <div className="space-y-1.5">
                <label
                  htmlFor="serial-bulk-textarea"
                  className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground"
                >
                  <ScanBarcode className="size-3.5 text-primary" />
                  <span>Paste or scan multiple serials</span>
                </label>
                <textarea
                  id="serial-bulk-textarea"
                  rows={4}
                  autoFocus
                  value={addBulkText}
                  onChange={(e) => setAddBulkText(e.target.value)}
                  placeholder={"SN-001\nSN-002\nSN-003"}
                  className="w-full rounded-[10px] border border-border bg-card p-3 font-mono text-sm font-semibold text-foreground focus:border-primary focus:outline-none"
                />
                <div className="flex flex-wrap items-center gap-3 text-xs font-semibold tabular-nums">
                  <span className="text-primary">
                    {bulkParseResult.uniqueSerials.length} ready to add
                  </span>
                  {bulkParseResult.duplicateInInput.length > 0 && (
                    <span className="text-warning">
                      {bulkParseResult.duplicateInInput.length} duplicate in list skipped
                    </span>
                  )}
                  {bulkParseResult.alreadyTracked.length > 0 && (
                    <span className="text-destructive">
                      {bulkParseResult.alreadyTracked.length} already tracked skipped
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Status + Supplier */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="serial-add-status"
                  className="block text-xs font-bold uppercase tracking-wider text-muted-foreground"
                >
                  Status
                </label>
                <select
                  id="serial-add-status"
                  value={addStatus}
                  onChange={(e) => setAddStatus(e.target.value as SerialStatus)}
                  className="h-11 w-full rounded-[10px] border border-border bg-card px-3 text-sm font-semibold text-foreground focus:border-primary focus:outline-none"
                >
                  {STATUS_OPTIONS.map((status) => (
                    <option key={status} value={status}>
                      {SERIAL_STATUS_LABELS[status]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="serial-add-supplier"
                  className="block text-xs font-bold uppercase tracking-wider text-muted-foreground"
                >
                  Supplier (optional)
                </label>
                <select
                  id="serial-add-supplier"
                  value={addSupplierId}
                  onChange={(e) => setAddSupplierId(e.target.value)}
                  className="h-11 w-full rounded-[10px] border border-border bg-card px-3 text-sm font-semibold text-foreground focus:border-primary focus:outline-none"
                >
                  <option value="">None</option>
                  {state.suppliers.map((sup) => (
                    <option key={sup.id} value={sup.id}>
                      {sup.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Purchase Date + Warranty Expiry */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="serial-add-purchase-date"
                  className="block text-xs font-bold uppercase tracking-wider text-muted-foreground"
                >
                  Purchase date
                </label>
                <input
                  id="serial-add-purchase-date"
                  type="date"
                  value={addPurchaseDate}
                  onChange={(e) => setAddPurchaseDate(e.target.value)}
                  className="h-11 w-full rounded-[10px] border border-border bg-card px-3 text-sm font-semibold tabular-nums text-foreground focus:border-primary focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="serial-add-warranty-date"
                  className="block text-xs font-bold uppercase tracking-wider text-muted-foreground"
                >
                  Warranty expiry
                </label>
                <input
                  id="serial-add-warranty-date"
                  type="date"
                  value={addWarrantyDate}
                  onChange={(e) => setAddWarrantyDate(e.target.value)}
                  className="h-11 w-full rounded-[10px] border border-border bg-card px-3 text-sm font-semibold tabular-nums text-foreground focus:border-primary focus:outline-none"
                />
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { label: "+6m", months: 6 },
                    { label: "+1y", months: 12 },
                    { label: "+2y", months: 24 },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() =>
                        setAddWarrantyDate(
                          addMonthsIso(addPurchaseDate || referenceIso, preset.months),
                        )
                      }
                      className="cursor-pointer rounded-[6px] bg-muted px-2 py-0.5 text-[11px] font-bold text-muted-foreground hover:text-foreground"
                    >
                      {preset.label}
                    </button>
                  ))}
                  {addWarrantyDate && (
                    <button
                      type="button"
                      onClick={() => setAddWarrantyDate("")}
                      className="cursor-pointer rounded-[6px] bg-muted px-2 py-0.5 text-[11px] font-bold text-muted-foreground hover:text-foreground"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Notes */}
            <div className="space-y-1.5">
              <label
                htmlFor="serial-add-notes"
                className="block text-xs font-bold uppercase tracking-wider text-muted-foreground"
              >
                Notes (optional)
              </label>
              <input
                id="serial-add-notes"
                type="text"
                value={addNotes}
                onChange={(e) => setAddNotes(e.target.value)}
                placeholder="Color, IMEI, condition, or box reference"
                className="h-11 w-full rounded-[10px] border border-border bg-card px-3 text-sm font-medium text-foreground focus:border-primary focus:outline-none"
              />
            </div>

            <DialogFooter className="gap-2">
              <PrimaryButton
                type="button"
                variant="white"
                inline
                disabled={savingAdd}
                onClick={() => setAddOpen(false)}
              >
                Cancel
              </PrimaryButton>
              <PrimaryButton type="submit" inline disabled={savingAdd}>
                {savingAdd ? "Saving..." : "Save serials"}
              </PrimaryButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Serial Dialog */}
      <Dialog
        open={Boolean(editTarget)}
        onOpenChange={(open) => {
          if (!open && !savingEdit) setEditTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit serial number</DialogTitle>
          </DialogHeader>

          {editTarget && (
            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div className="rounded-[10px] border border-border bg-muted/40 px-3.5 py-2.5 text-sm font-bold text-foreground">
                {editTarget.itemName}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="serial-edit-code"
                  className="block text-xs font-bold uppercase tracking-wider text-muted-foreground"
                >
                  Serial number
                </label>
                <input
                  id="serial-edit-code"
                  type="text"
                  required
                  value={editSerialCode}
                  onChange={(e) => setEditSerialCode(e.target.value)}
                  className="h-11 w-full rounded-[10px] border border-border bg-card px-3 font-mono text-sm font-bold text-foreground focus:border-primary focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <span className="block text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Status
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {STATUS_OPTIONS.map((status) => {
                    const active = editStatus === status;
                    return (
                      <button
                        key={status}
                        type="button"
                        onClick={() => setEditStatus(status)}
                        className={cn(
                          "h-10 cursor-pointer rounded-[10px] border text-xs font-bold transition",
                          active
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-card text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {SERIAL_STATUS_LABELS[status]}
                      </button>
                    );
                  })}
                </div>
                {computeSerialStatusStockDelta(editTarget.status, editStatus) !== 0 && (
                  <span className="block text-xs font-semibold text-muted-foreground">
                    {computeSerialStatusStockDelta(editTarget.status, editStatus) < 0
                      ? "Saving will automatically deduct 1 unit from item stock."
                      : "Saving will automatically add 1 unit back to item stock."}
                  </span>
                )}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="serial-edit-supplier"
                  className="block text-xs font-bold uppercase tracking-wider text-muted-foreground"
                >
                  Supplier
                </label>
                <select
                  id="serial-edit-supplier"
                  value={editSupplierId}
                  onChange={(e) => setEditSupplierId(e.target.value)}
                  className="h-11 w-full rounded-[10px] border border-border bg-card px-3 text-sm font-semibold text-foreground focus:border-primary focus:outline-none"
                >
                  <option value="">None</option>
                  {state.suppliers.map((sup) => (
                    <option key={sup.id} value={sup.id}>
                      {sup.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="serial-edit-purchase"
                    className="block text-xs font-bold uppercase tracking-wider text-muted-foreground"
                  >
                    Purchase date
                  </label>
                  <input
                    id="serial-edit-purchase"
                    type="date"
                    value={editPurchaseDate}
                    onChange={(e) => setEditPurchaseDate(e.target.value)}
                    className="h-11 w-full rounded-[10px] border border-border bg-card px-3 text-sm font-semibold tabular-nums text-foreground focus:border-primary focus:outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor="serial-edit-warranty"
                    className="block text-xs font-bold uppercase tracking-wider text-muted-foreground"
                  >
                    Warranty expiry
                  </label>
                  <input
                    id="serial-edit-warranty"
                    type="date"
                    value={editWarrantyDate}
                    onChange={(e) => setEditWarrantyDate(e.target.value)}
                    className="h-11 w-full rounded-[10px] border border-border bg-card px-3 text-sm font-semibold tabular-nums text-foreground focus:border-primary focus:outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="serial-edit-notes"
                  className="block text-xs font-bold uppercase tracking-wider text-muted-foreground"
                >
                  Notes
                </label>
                <input
                  id="serial-edit-notes"
                  type="text"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="Condition, buyer, or warranty note"
                  className="h-11 w-full rounded-[10px] border border-border bg-card px-3 text-sm font-medium text-foreground focus:border-primary focus:outline-none"
                />
              </div>

              <DialogFooter className="gap-2">
                <PrimaryButton
                  type="button"
                  variant="white"
                  inline
                  disabled={savingEdit}
                  onClick={() => setEditTarget(null)}
                >
                  Cancel
                </PrimaryButton>
                <PrimaryButton type="submit" inline disabled={savingEdit}>
                  {savingEdit ? "Saving..." : "Save"}
                </PrimaryButton>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete serial number</DialogTitle>
          </DialogHeader>

          {deleteTarget && (
            <div className="space-y-4">
              <div className="rounded-[10px] border border-border bg-muted/40 p-3">
                <span className="block font-mono text-sm font-bold text-foreground">
                  {deleteTarget.serialNumber}
                </span>
                <span className="mt-0.5 block text-xs font-semibold text-muted-foreground">
                  {deleteTarget.itemName} · {deleteTarget.statusLabel}
                </span>
                {computeSerialDeleteStockDelta(deleteTarget.status) === -1 && (
                  <span className="mt-1.5 block text-xs font-semibold text-warning">
                    Deleting an in-stock serial will deduct 1 unit from item stock.
                  </span>
                )}
              </div>

              <DialogFooter className="gap-2">
                <PrimaryButton
                  type="button"
                  variant="white"
                  inline
                  disabled={deleting}
                  onClick={() => setDeleteTarget(null)}
                >
                  Cancel
                </PrimaryButton>
                <PrimaryButton
                  type="button"
                  variant="danger"
                  inline
                  disabled={deleting}
                  onClick={() => void handleConfirmDelete()}
                >
                  {deleting ? "Deleting..." : "Delete"}
                </PrimaryButton>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Restore / Adjust Stock Dialog */}
      <Dialog
        open={Boolean(restoreTarget)}
        onOpenChange={(open) => {
          if (!open && !savingRestore) setRestoreTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Restore or adjust stock</DialogTitle>
          </DialogHeader>

          {restoreTarget && (
            <form onSubmit={handleConfirmRestore} className="space-y-4">
              <div className="space-y-1 border-b border-border pb-3 text-xs font-medium text-muted-foreground tabular-nums">
                <span className="block text-sm font-bold text-foreground">
                  {restoreTarget.itemName}
                </span>
                <span className="block">
                  Current stock: {restoreTarget.currentStock} · Deducted by sync: -
                  {restoreTarget.deductedQty}
                </span>
                <span className="block">
                  In-stock serials: {restoreTarget.inStockSerialCount} · Sold serials:{" "}
                  {restoreTarget.soldSerialCount}
                </span>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="serial-restore-qty"
                  className="block text-xs font-bold uppercase tracking-wider text-muted-foreground"
                >
                  Physical stock quantity
                </label>
                <input
                  id="serial-restore-qty"
                  type="number"
                  min={0}
                  step="any"
                  value={restoreQtyInput}
                  onChange={(e) => setRestoreQtyInput(e.target.value)}
                  className="h-11 w-full rounded-[10px] border border-border bg-card px-3 text-sm font-bold tabular-nums text-foreground focus:border-primary focus:outline-none"
                  required
                />
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setRestoreQtyInput(String(restoreTarget.restoredTargetStock))}
                    className="cursor-pointer rounded-[8px] border border-border bg-muted/40 px-2.5 py-1 text-xs font-semibold tabular-nums text-foreground hover:bg-muted"
                  >
                    Previous ({restoreTarget.restoredTargetStock})
                  </button>
                  {restoreTarget.soldSerialCount > 0 &&
                    restoreTarget.restoredTargetStock > restoreTarget.soldSerialCount && (
                      <button
                        type="button"
                        onClick={() =>
                          setRestoreQtyInput(
                            String(
                              Math.max(
                                restoreTarget.inStockSerialCount,
                                restoreTarget.restoredTargetStock - restoreTarget.soldSerialCount,
                              ),
                            ),
                          )
                        }
                        className="cursor-pointer rounded-[8px] border border-border bg-muted/40 px-2.5 py-1 text-xs font-semibold tabular-nums text-foreground hover:bg-muted"
                      >
                        Keep sold deduction (
                        {Math.max(
                          restoreTarget.inStockSerialCount,
                          restoreTarget.restoredTargetStock - restoreTarget.soldSerialCount,
                        )}
                        )
                      </button>
                    )}
                </div>
              </div>

              <DialogFooter className="gap-2">
                <PrimaryButton
                  type="button"
                  variant="white"
                  inline
                  disabled={savingRestore}
                  onClick={() => setRestoreTarget(null)}
                >
                  Cancel
                </PrimaryButton>
                <PrimaryButton type="submit" inline disabled={savingRestore}>
                  {savingRestore ? "Saving..." : "Apply quantity"}
                </PrimaryButton>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </PageStage>
  );
}

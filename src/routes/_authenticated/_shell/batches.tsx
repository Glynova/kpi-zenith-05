import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AlertTriangle, Check, Clock, Pencil, Trash2 } from "lucide-react";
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
import {
  addDaysIso,
  buildTrackedExpiryEntries,
  formatExpiryDisplayDate,
  matchesExpiryFilter,
  summarizeExpiryCounts,
  todayLocalIso,
  type ExpiryFilterId,
  type TrackedExpiryEntry,
} from "@/lib/expiration";
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/batches")({
  component: ExpiringSoonPage,
});

type ExpiryModalState = {
  open: boolean;
  editingKey: string | null;
  mode: "batch" | "item";
  itemId: string;
  batchId?: string;
  batchNumber: string;
  quantity: string;
  expiryDateIso: string;
};

const EMPTY_EXPIRY_MODAL: ExpiryModalState = {
  open: false,
  editingKey: null,
  mode: "batch",
  itemId: "",
  batchId: undefined,
  batchNumber: "",
  quantity: "1",
  expiryDateIso: "",
};

const WRITE_OFF_REASONS = ["Expired", "Spoiled", "Damaged"] as const;

function defaultBatchCode(dateIso: string): string {
  return `LOT-${dateIso.replace(/-/g, "")}`;
}

function ExpiringSoonPage() {
  const { state, loading, upsertExpiryEntry, writeOffExpiryEntry, clearExpiryEntry } =
    useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();

  const [filter, setFilter] = useState<ExpiryFilterId>("all");
  const [query, setQuery] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [savingForm, setSavingForm] = useState(false);

  const [expiryModal, setExpiryModal] = useState<ExpiryModalState>(EMPTY_EXPIRY_MODAL);
  const [writeOffTarget, setWriteOffTarget] = useState<TrackedExpiryEntry | null>(null);
  const [writeOffQty, setWriteOffQty] = useState("1");
  const [writeOffReason, setWriteOffReason] = useState<string>("Expired");
  const [savingWriteOff, setSavingWriteOff] = useState(false);

  const referenceIso = todayLocalIso();

  const sortedItems = useMemo(
    () => [...state.items].sort((a, b) => a.name.localeCompare(b.name)),
    [state.items],
  );

  const entries = useMemo(
    () =>
      buildTrackedExpiryEntries({
        items: state.items,
        batches: state.batches,
        referenceIso,
      }),
    [state.items, state.batches, referenceIso],
  );

  const counts = useMemo(() => summarizeExpiryCounts(entries), [entries]);

  const filteredEntries = useMemo(() => {
    const cleanQuery = query.trim().toLowerCase();
    return entries.filter((entry) => {
      if (!matchesExpiryFilter(entry, filter)) return false;
      if (!cleanQuery) return true;
      return (
        entry.itemName.toLowerCase().includes(cleanQuery) ||
        entry.category.toLowerCase().includes(cleanQuery) ||
        (entry.batchNumber ?? "").toLowerCase().includes(cleanQuery) ||
        formatExpiryDisplayDate(entry.expiryDateIso).toLowerCase().includes(cleanQuery)
      );
    });
  }, [entries, filter, query]);

  if (loading) {
    return <ShopLoadingState label="Checking expiry dates..." />;
  }

  function openAddModal() {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    const defaultDate = addDaysIso(referenceIso, 7);
    const firstItem = sortedItems[0];
    const defaultQty = firstItem && firstItem.stock > 0 ? String(firstItem.stock) : "1";
    setExpiryModal({
      open: true,
      editingKey: null,
      mode: "batch",
      itemId: firstItem?.id ?? "",
      batchId: undefined,
      batchNumber: defaultBatchCode(defaultDate),
      quantity: defaultQty,
      expiryDateIso: defaultDate,
    });
  }

  function openEditModal(entry: TrackedExpiryEntry) {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    setExpiryModal({
      open: true,
      editingKey: entry.key,
      mode: entry.source,
      itemId: entry.itemId,
      batchId: entry.batchId,
      batchNumber: entry.batchNumber ?? defaultBatchCode(entry.expiryDateIso),
      quantity: String(Math.max(1, entry.remainingQuantity)),
      expiryDateIso: entry.expiryDateIso,
    });
  }

  function openWriteOffModal(entry: TrackedExpiryEntry) {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    setWriteOffTarget(entry);
    setWriteOffQty("1");
    setWriteOffReason(entry.statusInfo.daysRemaining < 0 ? "Expired" : "Spoiled");
  }

  async function handleSaveExpiry(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (!expiryModal.itemId) {
      toast.error("Select an item first.");
      return;
    }
    if (!expiryModal.expiryDateIso) {
      toast.error("Choose an expiration date.");
      return;
    }
    const parsedQty = Math.max(1, Math.round(Number(expiryModal.quantity) || 1));

    setSavingForm(true);
    try {
      await upsertExpiryEntry({
        mode: expiryModal.mode,
        itemId: expiryModal.itemId,
        batchId: expiryModal.batchId,
        batchNumber:
          expiryModal.mode === "batch"
            ? expiryModal.batchNumber.trim() || defaultBatchCode(expiryModal.expiryDateIso)
            : undefined,
        expiryDateIso: expiryModal.expiryDateIso,
        quantity: expiryModal.mode === "batch" ? parsedQty : undefined,
      });
      const itemName = state.items.find((it) => it.id === expiryModal.itemId)?.name ?? "Item";
      toast.success(
        expiryModal.editingKey ? `Updated expiry for ${itemName}` : `Added expiry for ${itemName}`,
      );
      setExpiryModal(EMPTY_EXPIRY_MODAL);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save expiration date.");
    } finally {
      setSavingForm(false);
    }
  }

  async function handleConfirmWriteOff(e: React.FormEvent) {
    e.preventDefault();
    if (!writeOffTarget) return;
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    const maxQty = Math.max(1, writeOffTarget.remainingQuantity);
    const qty = Math.round(Number(writeOffQty) || 0);
    if (qty < 1 || qty > maxQty) {
      toast.error(`Enter a quantity between 1 and ${maxQty}.`);
      return;
    }

    setSavingWriteOff(true);
    try {
      await writeOffExpiryEntry({
        source: writeOffTarget.source,
        itemId: writeOffTarget.itemId,
        batchId: writeOffTarget.batchId,
        quantity: qty,
        reason: writeOffReason,
      });
      toast.success(`Wrote off ${qty} ${writeOffTarget.sellBy} of ${writeOffTarget.itemName}`);
      setWriteOffTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not record wastage.");
    } finally {
      setSavingWriteOff(false);
    }
  }

  async function handleClearEntry(entry: TrackedExpiryEntry) {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    setBusyKey(entry.key);
    try {
      await clearExpiryEntry({
        source: entry.source,
        itemId: entry.itemId,
        batchId: entry.batchId,
      });
      toast.success(`Cleared ${entry.itemName}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not clear entry.");
    } finally {
      setBusyKey(null);
    }
  }

  const summaryCards: Array<{
    id: ExpiryFilterId;
    label: string;
    count: number;
    meta: string;
    accentClass: string;
  }> = [
    {
      id: "expired",
      label: "Expired",
      count: counts.expired,
      meta: "Overdue",
      accentClass: counts.expired > 0 ? "text-destructive" : "text-foreground",
    },
    {
      id: "soon_7",
      label: "Within 7 days",
      count: counts.soon7,
      meta: "Today – 7d",
      accentClass: counts.soon7 > 0 ? "text-warning" : "text-foreground",
    },
    {
      id: "soon_30",
      label: "Within 30 days",
      count: counts.soon30,
      meta: "0 – 30d",
      accentClass: counts.soon30 > 0 ? "text-primary" : "text-foreground",
    },
    {
      id: "all",
      label: "All tracked",
      count: counts.all,
      meta: counts.unitsAtRisk > 0 ? `${counts.unitsAtRisk} units at risk` : "Up to date",
      accentClass: "text-foreground",
    },
  ];

  const filterOptions: Array<{ id: ExpiryFilterId; label: string; count: number }> = [
    { id: "expired", label: "Expired", count: counts.expired },
    { id: "soon_7", label: "Within 7 days", count: counts.soon7 },
    { id: "soon_30", label: "Within 30 days", count: counts.soon30 },
    { id: "all", label: "All", count: counts.all },
  ];

  const selectedModalItem = sortedItems.find((it) => it.id === expiryModal.itemId);

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Expiring soon"
        backTo="/stock"
        right={
          <InlineAddButton
            label="Add expiry"
            disabled={isReadOnly || sortedItems.length === 0}
            title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            onClick={openAddModal}
          />
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="manage expiry dates and write-offs" />

      {/* 4-Metric Urgency Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {summaryCards.map((card) => {
          const active = filter === card.id;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => setFilter(card.id)}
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
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <span
                  className={cn(
                    "font-display text-2xl font-extrabold tabular-nums",
                    card.accentClass,
                  )}
                >
                  {card.count}
                </span>
                <span className="text-[11px] font-semibold text-muted-foreground tabular-nums">
                  {card.meta}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Filter Pills + Search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="no-scrollbar flex max-w-full flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5">
          {filterOptions.map((opt) => {
            const active = opt.id === filter;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className={cn(
                  "inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[10px] px-3.5 py-1.5 text-[13px] font-semibold transition",
                  active
                    ? "bg-pill-active text-pill-active-foreground shadow-xs"
                    : "border border-border bg-card text-muted-foreground hover:border-foreground/25 hover:text-foreground",
                )}
              >
                <span>{opt.label}</span>
                <span
                  className={cn(
                    "rounded-[6px] px-1.5 py-0.5 text-[11px] font-bold tabular-nums",
                    active
                      ? "bg-white/15 text-pill-active-foreground"
                      : "bg-muted text-muted-foreground",
                  )}
                >
                  {opt.count}
                </span>
              </button>
            );
          })}
        </div>

        <SearchField
          value={query}
          onChange={setQuery}
          placeholder="Search items or lot #"
          className="sm:w-72"
        />
      </div>

      {/* Tracked Expiration List */}
      <GroupCard>
        {filteredEntries.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
            <h2 className="font-display text-base font-bold text-foreground">
              {counts.all === 0
                ? "No tracked expiry dates"
                : query.trim()
                  ? `No matches for "${query.trim()}"`
                  : filter === "expired"
                    ? "No expired stock"
                    : filter === "soon_7"
                      ? "Nothing expiring within 7 days"
                      : "Nothing expiring within 30 days"}
            </h2>
            {counts.all === 0 && !isReadOnly && sortedItems.length > 0 ? (
              <PrimaryButton inline onClick={openAddModal}>
                Add expiry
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
          filteredEntries.map((entry) => {
            const isBusy = busyKey === entry.key;
            const isOverdue = entry.statusInfo.daysRemaining < 0;
            return (
              <div
                key={entry.key}
                className="flex flex-col gap-3 border-b border-divider px-4 py-3.5 last:border-b-0 sm:flex-row sm:items-center sm:justify-between sm:px-5"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3 sm:gap-3.5">
                  <IconTile tone={entry.statusInfo.tone}>
                    {isOverdue ? (
                      <AlertTriangle className="size-5" />
                    ) : (
                      <Clock className="size-5" />
                    )}
                  </IconTile>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="break-words text-[15px] font-bold leading-snug text-foreground">
                        {entry.itemName}
                      </span>
                      {entry.source === "batch" && entry.batchNumber ? (
                        <span className="rounded-[6px] bg-muted px-1.5 py-0.5 font-mono text-[11px] font-semibold text-muted-foreground">
                          {entry.batchNumber}
                        </span>
                      ) : (
                        <span className="rounded-[6px] bg-muted px-1.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
                          Item
                        </span>
                      )}
                    </div>
                    <span className="mt-0.5 block break-words text-[13px] font-medium leading-snug text-muted-foreground tabular-nums">
                      {entry.remainingQuantity} {entry.sellBy} ·{" "}
                      {formatExpiryDisplayDate(entry.expiryDateIso)}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 sm:shrink-0 sm:justify-end">
                  <StatusPill tone={entry.statusInfo.tone}>{entry.statusInfo.label}</StatusPill>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isReadOnly || isBusy}
                      title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : "Edit expiry"}
                      onClick={() => openEditModal(entry)}
                      className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-[8px] border border-border bg-card px-2.5 text-xs font-semibold text-foreground hover:bg-muted/60 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Pencil className="size-3.5" />
                      <span>Edit</span>
                    </button>

                    <button
                      type="button"
                      disabled={isReadOnly || isBusy || entry.remainingQuantity <= 0}
                      title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : "Write off quantity"}
                      onClick={() => openWriteOffModal(entry)}
                      className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-[8px] border border-border bg-card px-2.5 text-xs font-semibold text-destructive hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Trash2 className="size-3.5" />
                      <span>Write off</span>
                    </button>

                    <button
                      type="button"
                      disabled={isReadOnly || isBusy}
                      title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : "Mark cleared"}
                      onClick={() => void handleClearEntry(entry)}
                      className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-[8px] bg-muted px-2.5 text-xs font-semibold text-muted-foreground hover:bg-success/15 hover:text-success disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Check className="size-3.5" />
                      <span>{isBusy ? "Saving..." : "Clear"}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </GroupCard>

      {/* Add / Edit Expiry Modal */}
      <Dialog
        open={expiryModal.open}
        onOpenChange={(open) => {
          if (!open && !savingForm) setExpiryModal(EMPTY_EXPIRY_MODAL);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{expiryModal.editingKey ? "Edit expiry" : "Add expiry"}</DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSaveExpiry} className="space-y-4">
            {/* Item */}
            <div className="space-y-1.5">
              <label
                htmlFor="expiry-item-select"
                className="block text-xs font-bold uppercase tracking-wider text-muted-foreground"
              >
                Item
              </label>
              {expiryModal.editingKey ? (
                <div className="rounded-[10px] border border-border bg-muted/40 px-3.5 py-2.5 text-sm font-bold text-foreground">
                  {selectedModalItem?.name ?? "Item"}
                </div>
              ) : (
                <select
                  id="expiry-item-select"
                  value={expiryModal.itemId}
                  onChange={(e) => {
                    const nextItem = sortedItems.find((it) => it.id === e.target.value);
                    setExpiryModal((prev) => ({
                      ...prev,
                      itemId: e.target.value,
                      quantity:
                        nextItem && nextItem.stock > 0 ? String(nextItem.stock) : prev.quantity,
                    }));
                  }}
                  className="h-11 w-full rounded-[10px] border border-border bg-card px-3 text-sm font-semibold text-foreground focus:border-primary focus:outline-none"
                >
                  {sortedItems.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.name} ({it.stock} {it.sellBy})
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Tracking Mode */}
            {!expiryModal.editingKey && (
              <div className="space-y-1.5">
                <span className="block text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Track as
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: "batch", label: "Batch lot" },
                      { id: "item", label: "Item expiry" },
                    ] as const
                  ).map((opt) => {
                    const active = expiryModal.mode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setExpiryModal((prev) => ({
                            ...prev,
                            mode: opt.id,
                          }))
                        }
                        className={cn(
                          "h-10 cursor-pointer rounded-[10px] border text-sm font-bold transition",
                          active
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-card text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Batch fields */}
            {expiryModal.mode === "batch" && (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="expiry-batch-no"
                    className="block text-xs font-bold uppercase tracking-wider text-muted-foreground"
                  >
                    Lot / batch #
                  </label>
                  <input
                    id="expiry-batch-no"
                    type="text"
                    value={expiryModal.batchNumber}
                    onChange={(e) =>
                      setExpiryModal((prev) => ({ ...prev, batchNumber: e.target.value }))
                    }
                    placeholder="LOT-20261216"
                    className="h-11 w-full rounded-[10px] border border-border bg-card px-3 font-mono text-sm font-semibold text-foreground focus:border-primary focus:outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor="expiry-batch-qty"
                    className="block text-xs font-bold uppercase tracking-wider text-muted-foreground"
                  >
                    Quantity ({selectedModalItem?.sellBy ?? "units"})
                  </label>
                  <input
                    id="expiry-batch-qty"
                    type="number"
                    min={1}
                    required
                    value={expiryModal.quantity}
                    onChange={(e) =>
                      setExpiryModal((prev) => ({ ...prev, quantity: e.target.value }))
                    }
                    className="h-11 w-full rounded-[10px] border border-border bg-card px-3 text-sm font-bold tabular-nums text-foreground focus:border-primary focus:outline-none"
                  />
                </div>
              </div>
            )}

            {/* Expiration Date + Quick Presets */}
            <div className="space-y-2">
              <label
                htmlFor="expiry-date-input"
                className="block text-xs font-bold uppercase tracking-wider text-muted-foreground"
              >
                Expiration date
              </label>
              <input
                id="expiry-date-input"
                type="date"
                required
                value={expiryModal.expiryDateIso}
                onChange={(e) => {
                  const nextDate = e.target.value;
                  setExpiryModal((prev) => ({
                    ...prev,
                    expiryDateIso: nextDate,
                    batchNumber:
                      !prev.editingKey &&
                      prev.mode === "batch" &&
                      (!prev.batchNumber || prev.batchNumber.startsWith("LOT-"))
                        ? defaultBatchCode(nextDate)
                        : prev.batchNumber,
                  }));
                }}
                className="h-11 w-full rounded-[10px] border border-border bg-card px-3 text-sm font-semibold tabular-nums text-foreground focus:border-primary focus:outline-none"
              />
              <div className="flex flex-wrap gap-1.5">
                {[3, 7, 14, 30].map((days) => {
                  const presetDate = addDaysIso(referenceIso, days);
                  const active = expiryModal.expiryDateIso === presetDate;
                  return (
                    <button
                      key={days}
                      type="button"
                      onClick={() =>
                        setExpiryModal((prev) => ({
                          ...prev,
                          expiryDateIso: presetDate,
                          batchNumber:
                            !prev.editingKey &&
                            prev.mode === "batch" &&
                            (!prev.batchNumber || prev.batchNumber.startsWith("LOT-"))
                              ? defaultBatchCode(presetDate)
                              : prev.batchNumber,
                        }))
                      }
                      className={cn(
                        "cursor-pointer rounded-[8px] px-2.5 py-1 text-xs font-bold tabular-nums transition",
                        active
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted text-muted-foreground hover:text-foreground",
                      )}
                    >
                      +{days}d
                    </button>
                  );
                })}
              </div>
            </div>

            <DialogFooter className="gap-2">
              <PrimaryButton
                type="button"
                variant="white"
                inline
                disabled={savingForm}
                onClick={() => setExpiryModal(EMPTY_EXPIRY_MODAL)}
              >
                Cancel
              </PrimaryButton>
              <PrimaryButton type="submit" inline disabled={savingForm}>
                {savingForm ? "Saving..." : "Save"}
              </PrimaryButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Write Off Quantity Modal */}
      <Dialog
        open={Boolean(writeOffTarget)}
        onOpenChange={(open) => {
          if (!open && !savingWriteOff) setWriteOffTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Write off stock</DialogTitle>
          </DialogHeader>

          {writeOffTarget && (
            <form onSubmit={handleConfirmWriteOff} className="space-y-4">
              <div className="rounded-[10px] border border-border bg-muted/40 p-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-bold text-foreground">
                    {writeOffTarget.itemName}
                  </span>
                  {writeOffTarget.batchNumber && (
                    <span className="rounded-[6px] bg-card px-1.5 py-0.5 font-mono text-[11px] font-semibold text-muted-foreground">
                      {writeOffTarget.batchNumber}
                    </span>
                  )}
                </div>
                <span className="mt-1 block text-xs font-semibold text-muted-foreground tabular-nums">
                  {writeOffTarget.remainingQuantity} {writeOffTarget.sellBy} ·{" "}
                  {formatExpiryDisplayDate(writeOffTarget.expiryDateIso)}
                </span>
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="write-off-qty"
                  className="block text-xs font-bold uppercase tracking-wider text-muted-foreground"
                >
                  Quantity to write off
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="write-off-qty"
                    type="number"
                    min={1}
                    max={Math.max(1, writeOffTarget.remainingQuantity)}
                    required
                    value={writeOffQty}
                    onChange={(e) => setWriteOffQty(e.target.value)}
                    className="h-11 flex-1 rounded-[10px] border border-border bg-card px-3 text-sm font-bold tabular-nums text-foreground focus:border-primary focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setWriteOffQty("1")}
                    className="h-11 cursor-pointer rounded-[10px] border border-border bg-card px-3 text-xs font-bold text-foreground hover:bg-muted/60 tabular-nums"
                  >
                    1
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setWriteOffQty(String(Math.max(1, writeOffTarget.remainingQuantity)))
                    }
                    className="h-11 cursor-pointer rounded-[10px] border border-border bg-card px-3 text-xs font-bold text-foreground hover:bg-muted/60 tabular-nums"
                  >
                    All ({writeOffTarget.remainingQuantity})
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="write-off-reason"
                  className="block text-xs font-bold uppercase tracking-wider text-muted-foreground"
                >
                  Reason
                </label>
                <select
                  id="write-off-reason"
                  value={writeOffReason}
                  onChange={(e) => setWriteOffReason(e.target.value)}
                  className="h-11 w-full rounded-[10px] border border-border bg-card px-3 text-sm font-semibold text-foreground focus:border-primary focus:outline-none"
                >
                  {WRITE_OFF_REASONS.map((reason) => (
                    <option key={reason} value={reason}>
                      {reason}
                    </option>
                  ))}
                </select>
              </div>

              <DialogFooter className="gap-2">
                <PrimaryButton
                  type="button"
                  variant="white"
                  inline
                  disabled={savingWriteOff}
                  onClick={() => setWriteOffTarget(null)}
                >
                  Cancel
                </PrimaryButton>
                <PrimaryButton type="submit" variant="danger" inline disabled={savingWriteOff}>
                  {savingWriteOff ? "Saving..." : "Write off"}
                </PrimaryButton>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </PageStage>
  );
}

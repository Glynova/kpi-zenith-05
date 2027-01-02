import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Barcode, Check, RefreshCw, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import {
  BackHeader,
  FilterPills,
  GroupCard,
  IconTile,
  InlineAddButton,
  ListRow,
  PageStage,
  PrimaryButton,
  SearchField,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import {
  getWarrantyStatus,
  matchesSerialSearch,
  parseBulkSerialInput,
  SERIAL_STATUS_LABELS,
  SERIAL_STATUS_TONES,
  summarizeSerialCounts,
  type SerialFilterId,
  type SerialStatus,
  type ShopSerialRecord,
} from "@/lib/serials";
import { extractErrorMessage } from "@/lib/setup-helpers";
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";

export const Route = createFileRoute("/_authenticated/_shell/serials")({
  component: SerialNumbersPage,
});

function SerialNumbersPage() {
  const {
    state,
    loading,
    addSerialNumbers,
    updateSerialNumber,
    deleteSerialNumber,
    reconcileSerializedStock,
  } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();

  const [filter, setFilter] = useState<SerialFilterId>("all");
  const [query, setQuery] = useState("");
  const [openAdd, setOpenAdd] = useState(false);
  const [productId, setProductId] = useState("");
  const [rawSerials, setRawSerials] = useState("");
  const [syncStock, setSyncStock] = useState(true);
  const [saving, setSaving] = useState(false);
  const [reconciling, setReconciling] = useState(false);
  const [editingSerial, setEditingSerial] = useState<ShopSerialRecord | null>(null);
  const [nextStatus, setNextStatus] = useState<SerialStatus>("in_stock");

  const counts = useMemo(() => summarizeSerialCounts(state.serials), [state.serials]);

  const filtered = useMemo(() => {
    return state.serials.filter((s) => {
      if (filter !== "all" && s.status !== filter) return false;
      return matchesSerialSearch(s, query);
    });
  }, [state.serials, filter, query]);

  const serializedItems = useMemo(() => {
    const tracked = state.items.filter((i) => i.trackSerials);
    return tracked.length > 0 ? tracked : state.items;
  }, [state.items]);

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Serial numbers" backTo="/stock" />
        <ShopLoadingState label="Loading serial registry..." />
      </PageStage>
    );
  }

  async function handleAddSerials(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    const targetProductId = productId || serializedItems[0]?.id || "";
    const parsed = parseBulkSerialInput(
      rawSerials,
      state.serials.map((s) => s.serialNumber),
    );
    if (!targetProductId || parsed.uniqueSerials.length === 0) {
      toast.error("Select an item and enter at least one unique serial number.");
      return;
    }
    setSaving(true);
    try {
      const added = await addSerialNumbers({
        productId: targetProductId,
        serialNumbers: parsed.uniqueSerials,
        syncStock,
      });
      toast.success(`Added ${added} serial number${added === 1 ? "" : "s"}`);
      setRawSerials("");
      setOpenAdd(false);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not add serial numbers."));
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdateSerial() {
    if (!editingSerial) return;
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    setSaving(true);
    try {
      await updateSerialNumber(editingSerial.id, { status: nextStatus });
      toast.success(`Updated ${editingSerial.serialNumber}`);
      setEditingSerial(null);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not update serial."));
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteSerial() {
    if (!editingSerial) return;
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    setSaving(true);
    try {
      await deleteSerialNumber(editingSerial.id);
      toast.success(`Deleted ${editingSerial.serialNumber}`);
      setEditingSerial(null);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not delete serial."));
    } finally {
      setSaving(false);
    }
  }

  async function handleReconcile() {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    setReconciling(true);
    try {
      const res = await reconcileSerializedStock();
      toast.success(
        res.updatedItems > 0
          ? `Synced stock on ${res.updatedItems} serialized item(s)`
          : "All serialized stock counts already match",
      );
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not reconcile stock."));
    } finally {
      setReconciling(false);
    }
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Serial numbers"
        backTo="/stock"
        right={
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isReadOnly || reconciling}
              onClick={() => void handleReconcile()}
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-[10px] border border-border bg-card px-3 text-xs font-bold text-foreground hover:bg-muted disabled:opacity-50"
            >
              <RefreshCw className={`size-3.5 text-primary ${reconciling ? "animate-spin" : ""}`} />
              Sync stock
            </button>
            <InlineAddButton
              label="Add serials"
              disabled={isReadOnly || serializedItems.length === 0}
              onClick={() => {
                setProductId(serializedItems[0]?.id ?? "");
                setOpenAdd(true);
              }}
            />
          </div>
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="add or update serial numbers" />

      <SearchField
        value={query}
        onChange={setQuery}
        placeholder="Search serial number, item, supplier, or status"
      />

      <FilterPills<SerialFilterId>
        singleRow
        value={filter}
        onChange={setFilter}
        options={[
          { id: "all", label: `All (${counts.all})` },
          { id: "in_stock", label: `In stock (${counts.inStock})` },
          { id: "sold", label: `Sold (${counts.sold})` },
          { id: "returned", label: `Returned (${counts.returned})` },
          { id: "defective", label: `Defective (${counts.defective})` },
        ]}
      />

      <GroupCard>
        {filtered.length === 0 ? (
          <div className="space-y-2 p-8 text-center">
            <Barcode className="mx-auto size-8 text-muted-foreground" />
            <h2 className="font-display text-base font-bold text-foreground">
              {state.serials.length === 0 ? "No serial numbers recorded" : "No matching serials"}
            </h2>
          </div>
        ) : (
          filtered.map((serial) => {
            const warranty = getWarrantyStatus(serial.warrantyExpiryIso);
            const tone = SERIAL_STATUS_TONES[serial.status] ?? "slate";
            return (
              <ListRow
                key={serial.id}
                onClick={() => {
                  setEditingSerial(serial);
                  setNextStatus(serial.status);
                }}
                leading={
                  <IconTile tone={tone === "slate" ? "blue" : tone}>
                    <Barcode className="size-5" />
                  </IconTile>
                }
                title={serial.serialNumber}
                subtitle={[serial.itemName, serial.supplierName, warranty.label]
                  .filter(Boolean)
                  .join(" · ")}
                trailing={
                  <StatusPill tone={tone}>{SERIAL_STATUS_LABELS[serial.status]}</StatusPill>
                }
                showChevron
              />
            );
          })
        )}
      </GroupCard>

      {openAdd && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-[20px] border-t border-border/80 bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl sm:rounded-[16px] sm:border sm:p-5">
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-bold text-foreground">Add serial numbers</h2>
              <button
                type="button"
                onClick={() => setOpenAdd(false)}
                aria-label="Close modal"
                className="grid size-10 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted"
              >
                <X className="size-5" />
              </button>
            </div>
            <form onSubmit={handleAddSerials} className="space-y-4">
              <div className="space-y-3 rounded-2xl bg-card p-4 ring-1 ring-border/80">
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Item</label>
                  <select
                    value={productId || serializedItems[0]?.id || ""}
                    onChange={(e) => setProductId(e.target.value)}
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3 text-sm text-foreground"
                  >
                    {serializedItems.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.name} ({it.stock} {it.sellBy})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    Serial numbers (one per line or comma-separated)
                  </label>
                  <textarea
                    rows={4}
                    required
                    value={rawSerials}
                    onChange={(e) => setRawSerials(e.target.value)}
                    placeholder={"SN-10001\nSN-10002"}
                    className="mt-1 w-full rounded-xl border border-border bg-input-bg p-3 font-mono text-sm text-foreground"
                  />
                </div>
                <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-foreground">
                  <input
                    type="checkbox"
                    checked={syncStock}
                    onChange={(e) => setSyncStock(e.target.checked)}
                    className="size-4 accent-primary"
                  />
                  Increase item stock automatically
                </label>
              </div>
              <PrimaryButton type="submit" disabled={isReadOnly || saving}>
                {saving ? "Saving..." : "Add serial numbers"}
              </PrimaryButton>
            </form>
          </div>
        </div>
      )}

      {editingSerial && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-[20px] border-t border-border/80 bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl sm:rounded-[16px] sm:border sm:p-5">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-bold text-foreground">
                  {editingSerial.serialNumber}
                </h2>
                <p className="text-xs text-muted-foreground">{editingSerial.itemName}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingSerial(null)}
                aria-label="Close modal"
                className="grid size-10 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted"
              >
                <X className="size-5" />
              </button>
            </div>
            <div className="space-y-4">
              <div className="rounded-2xl bg-card p-4 ring-1 ring-border/80">
                <label className="text-xs font-semibold text-muted-foreground">Status</label>
                <select
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value as SerialStatus)}
                  className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3 text-sm text-foreground"
                >
                  {(["in_stock", "sold", "returned", "defective"] as SerialStatus[]).map((st) => (
                    <option key={st} value={st}>
                      {SERIAL_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={isReadOnly || saving}
                  onClick={() => void handleDeleteSerial()}
                  className="inline-flex h-12 items-center justify-center gap-1.5 rounded-xl border border-destructive/40 px-4 text-sm font-bold text-destructive hover:bg-destructive/10 disabled:opacity-50"
                >
                  <Trash2 className="size-4" />
                  Delete
                </button>
                <PrimaryButton
                  type="button"
                  disabled={isReadOnly || saving}
                  onClick={() => void handleUpdateSerial()}
                >
                  <Check className="size-4" />
                  {saving ? "Saving..." : "Update status"}
                </PrimaryButton>
              </div>
            </div>
          </div>
        </div>
      )}
    </PageStage>
  );
}

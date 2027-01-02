import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AlertTriangle, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import {
  BackHeader,
  GroupCard,
  IconTile,
  InlineAddButton,
  ListRow,
  PageStage,
  PrimaryButton,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { extractErrorMessage } from "@/lib/setup-helpers";
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";

export const Route = createFileRoute("/_authenticated/_shell/wastage")({
  component: WastagePage,
});

const WASTAGE_REASONS = ["Spoiled", "Damaged", "Expired", "Dropped / Spilled", "Lost", "Other"];

function WastagePage() {
  const { state, loading, recordWastage } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();

  const [openAdd, setOpenAdd] = useState(false);
  const [itemId, setItemId] = useState("");
  const [qty, setQty] = useState("1");
  const [reason, setReason] = useState("Damaged");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const wastageEntries = useMemo(
    () =>
      state.stockMovements.filter((m) => {
        const type = m.rawType.toLowerCase();
        const reasonLower = m.reason.toLowerCase();
        return (
          type.includes("wast") ||
          type.includes("spoil") ||
          reasonLower.includes("wast") ||
          reasonLower.includes("spoil") ||
          reasonLower.includes("damag") ||
          reasonLower.includes("expir")
        );
      }),
    [state.stockMovements],
  );

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Wastage & write-offs" backTo="/stock" />
        <ShopLoadingState label="Loading wastage history..." />
      </PageStage>
    );
  }

  function openModal() {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    setItemId(state.items[0]?.id ?? "");
    setQty("1");
    setReason("Damaged");
    setNote("");
    setOpenAdd(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    const parsedQty = Number(qty);
    if (!itemId || !Number.isFinite(parsedQty) || parsedQty <= 0) {
      toast.error("Select an item and enter a valid quantity.");
      return;
    }
    setSaving(true);
    try {
      await recordWastage(itemId, parsedQty, reason, note.trim() || undefined);
      toast.success("Wastage recorded");
      setOpenAdd(false);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not record wastage."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Wastage & write-offs"
        backTo="/stock"
        right={
          <InlineAddButton
            label="Record wastage"
            disabled={isReadOnly || state.items.length === 0}
            title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            onClick={openModal}
          />
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="record wastage" />

      <GroupCard>
        {wastageEntries.length === 0 ? (
          <div className="space-y-2 p-8 text-center">
            <Trash2 className="mx-auto size-8 text-muted-foreground" />
            <h2 className="font-display text-base font-bold text-foreground">
              No wastage recorded
            </h2>
            <p className="text-sm text-muted-foreground">
              Log damaged, spoiled, or expired inventory to keep stock accurate.
            </p>
          </div>
        ) : (
          wastageEntries.map((entry) => (
            <ListRow
              key={entry.id}
              leading={
                <IconTile tone="red">
                  <AlertTriangle className="size-5" />
                </IconTile>
              }
              title={entry.itemName}
              subtitle={`${entry.reason || "Write-off"} · ${entry.initiatedBy} · ${entry.date}`}
              trailing={
                <StatusPill tone="red" className="tabular-nums">
                  {entry.signedQuantity} {entry.unit}
                </StatusPill>
              }
            />
          ))
        )}
      </GroupCard>

      {openAdd && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-[20px] border-t border-border/80 bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl sm:rounded-[16px] sm:border sm:p-5">
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-bold text-foreground">Record wastage</h2>
              <button
                type="button"
                onClick={() => setOpenAdd(false)}
                aria-label="Close modal"
                className="grid size-10 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted"
              >
                <X className="size-5" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-3 rounded-2xl bg-card p-4 ring-1 ring-border/80">
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Item</label>
                  <select
                    value={itemId}
                    onChange={(e) => setItemId(e.target.value)}
                    className="mt-1 h-12 w-full rounded-xl border border-border bg-input-bg px-3 text-[15px] text-foreground"
                  >
                    {state.items.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name} ({i.stock} {i.sellBy})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">Quantity</label>
                    <input
                      type="number"
                      step="any"
                      min="0.001"
                      value={qty}
                      onChange={(e) => setQty(e.target.value)}
                      className="mt-1 h-12 w-full rounded-xl border border-border bg-input-bg px-3.5 text-[15px] tabular-nums text-foreground"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">Reason</label>
                    <select
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      className="mt-1 h-12 w-full rounded-xl border border-border bg-input-bg px-3 text-[15px] text-foreground"
                    >
                      {WASTAGE_REASONS.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    Note (optional)
                  </label>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Additional details"
                    className="mt-1 h-12 w-full rounded-xl border border-border bg-input-bg px-3.5 text-[15px] text-foreground"
                  />
                </div>
              </div>
              <PrimaryButton type="submit" disabled={isReadOnly || saving}>
                {saving ? "Saving..." : "Save write-off"}
              </PrimaryButton>
            </form>
          </div>
        </div>
      )}
    </PageStage>
  );
}

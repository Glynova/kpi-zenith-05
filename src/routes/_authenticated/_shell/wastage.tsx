import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";

import {
  ActionBar,
  BackHeader,
  GroupCard,
  PageStage,
  PrimaryButton,
  ShopLoadingState,
} from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/wastage")({
  component: LostOrSpoiledPage,
});

const REASONS = ["Spoiled", "Expired", "Dropped", "Spilled", "Other"];

function LostOrSpoiledPage() {
  const navigate = useNavigate();
  const { state, loading, recordWastage } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const [itemId, setItemId] = useState("");
  const [qty, setQty] = useState("1");
  const [reason, setReason] = useState("Spoiled");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!itemId && state.items[0]?.id) {
      setItemId(state.items[0].id);
    }
  }, [itemId, state.items]);

  if (loading) {
    return <ShopLoadingState label="Loading items..." />;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    const targetId = itemId || state.items[0]?.id;
    if (!targetId) {
      toast.error("No items available to record wastage.");
      return;
    }
    const numQty = Math.max(1, Number(qty) || 1);
    setSaving(true);
    try {
      await recordWastage(targetId, numQty, reason, note.trim() || undefined);
      toast.success("Saved loss record");
      navigate({ to: "/stock" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save loss record.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <PageStage size="narrow">
      <BackHeader title="Lost or spoiled" backTo="/stock" />

      <ReadOnlyUpgradeNotice actionLabel="record lost or spoiled stock" />

      {state.items.length === 0 ? (
        <GroupCard className="p-7 text-center">
          <h2 className="font-display text-base font-bold text-foreground">
            No items in stock yet
          </h2>
        </GroupCard>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <GroupCard className="space-y-4 p-5">
            <div>
              <label className="text-xs font-semibold text-muted-foreground">Which item?</label>
              <select
                value={itemId || state.items[0]?.id || ""}
                onChange={(e) => setItemId(e.target.value)}
                className="mt-1.5 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-[15px] font-semibold text-foreground"
              >
                {state.items.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.name} ({it.stock} left)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-semibold text-muted-foreground">How many lost?</label>
              <input
                type="number"
                min={1}
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                className="mt-1.5 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-base font-bold tabular-nums text-foreground"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-muted-foreground">Why?</label>
              <div className="mt-2 flex flex-wrap gap-2">
                {REASONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setReason(r)}
                    className={cn(
                      "h-10 rounded-full px-4 text-sm font-semibold",
                      reason === r
                        ? "bg-pill-active text-pill-active-foreground"
                        : "bg-muted text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-muted-foreground">Note (optional)</label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Add a short note"
                className="mt-1.5 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-sm text-foreground"
              />
            </div>
          </GroupCard>

          <ActionBar>
            <PrimaryButton
              inline
              type="submit"
              disabled={isReadOnly || saving}
              title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            >
              {saving ? "Saving..." : "Save loss"}
            </PrimaryButton>
          </ActionBar>
        </form>
      )}
    </PageStage>
  );
}

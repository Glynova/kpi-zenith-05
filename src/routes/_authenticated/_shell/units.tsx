import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Ruler, X } from "lucide-react";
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
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";

export const Route = createFileRoute("/_authenticated/_shell/units")({
  component: WaysToSellPage,
});

function WaysToSellPage() {
  const { state, loading, createUnit } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const [openAdd, setOpenAdd] = useState(false);
  const [name, setName] = useState("");
  const [short, setShort] = useState("");
  const [saving, setSaving] = useState(false);

  if (loading) {
    return <ShopLoadingState label="Loading units..." />;
  }

  async function addUnit(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (!name.trim() || !short.trim()) {
      toast.error("Enter a unit name and short label.");
      return;
    }
    setSaving(true);
    try {
      await createUnit(name.trim(), short.trim());
      toast.success(`Added ${name.trim()}`);
      setName("");
      setShort("");
      setOpenAdd(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save unit.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Ways to sell"
        backTo="/stock"
        right={
          <InlineAddButton
            label="Add way"
            disabled={isReadOnly}
            title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            onClick={() => setOpenAdd(true)}
          />
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="add ways to sell" />

      <GroupCard>
        {state.units.length === 0 ? (
          <div className="p-7 text-center">
            <h2 className="font-display text-base font-bold text-foreground">
              No custom units yet
            </h2>
          </div>
        ) : (
          state.units.map((u) => (
            <ListRow
              key={u.id}
              leading={
                <IconTile tone="blue">
                  <Ruler className="size-5" />
                </IconTile>
              }
              title={u.name}
              subtitle={u.example}
              trailing={<StatusPill tone="slate">{u.short}</StatusPill>}
            />
          ))
        )}
      </GroupCard>

      {openAdd && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-[20px] border-t border-border/80 bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl sm:rounded-[16px] sm:border sm:p-5">
            <div
              aria-hidden="true"
              className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-muted-foreground/25 sm:hidden"
            />
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-bold text-foreground">Add way to sell</h2>
              <button
                type="button"
                onClick={() => setOpenAdd(false)}
                aria-label="Close modal"
                className="grid size-11 shrink-0 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted sm:size-9 sm:rounded-[10px]"
              >
                <X className="size-5" />
              </button>
            </div>
            <form onSubmit={addUnit} className="space-y-4">
              <GroupCard className="space-y-3 p-4">
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Name</label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Pack"
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Short label</label>
                  <input
                    value={short}
                    onChange={(e) => setShort(e.target.value)}
                    placeholder="e.g. pk"
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                  />
                </div>
              </GroupCard>
              <PrimaryButton
                type="submit"
                disabled={isReadOnly || saving}
                title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              >
                {saving ? "Saving..." : "Save"}
              </PrimaryButton>
            </form>
          </div>
        </div>
      )}
    </PageStage>
  );
}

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
  StatusPill,
} from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";

export const Route = createFileRoute("/_authenticated/_shell/stock-counts")({
  component: CountStockPage,
});

function CountStockPage() {
  const navigate = useNavigate();
  const { state, loading, adjustStockCount } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setCounts(Object.fromEntries(state.items.map((it) => [it.id, it.stock])));
  }, [state.items]);

  if (loading) {
    return <ShopLoadingState label="Loading shelf counts..." />;
  }

  async function saveCount() {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    setSaving(true);
    try {
      await adjustStockCount(counts);
      toast.success("Stock count saved!");
      navigate({ to: "/stock" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save stock count.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <PageStage size="balanced">
      <BackHeader title="Count stock" backTo="/stock" />

      <ReadOnlyUpgradeNotice actionLabel="save stock counts" />

      <GroupCard>
        {state.items.length === 0 ? (
          <div className="p-7 text-center">
            <h3 className="font-display text-base font-bold text-foreground">
              No items to count yet
            </h3>
          </div>
        ) : (
          state.items.map((item) => {
            const counted = counts[item.id] ?? item.stock;
            const diff = counted - item.stock;
            return (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 border-b border-divider px-4 py-3.5 last:border-b-0 sm:px-5"
              >
                <div className="min-w-0 flex-1">
                  <span className="block break-words text-[15px] font-semibold text-foreground">
                    {item.name}
                  </span>
                  <span className="block text-[13px] text-muted-foreground">
                    We have {item.stock}
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-2.5">
                  {diff === 0 ? (
                    <StatusPill tone="green">Same</StatusPill>
                  ) : diff < 0 ? (
                    <StatusPill tone="amber">{Math.abs(diff)} less</StatusPill>
                  ) : (
                    <StatusPill tone="blue">+{diff} more</StatusPill>
                  )}

                  <input
                    type="number"
                    min={0}
                    disabled={isReadOnly}
                    value={counted}
                    onChange={(e) =>
                      setCounts((prev) => ({
                        ...prev,
                        [item.id]: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="h-11 w-20 rounded-xl border border-border bg-input-bg text-center font-display text-base font-bold tabular-nums text-foreground focus:border-primary focus:outline-none disabled:opacity-60"
                  />
                </div>
              </div>
            );
          })
        )}
      </GroupCard>

      {state.items.length > 0 && (
        <ActionBar>
          <PrimaryButton
            inline
            disabled={isReadOnly || saving}
            title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            onClick={saveCount}
          >
            {saving ? "Saving count..." : "Save my count"}
          </PrimaryButton>
        </ActionBar>
      )}
    </PageStage>
  );
}

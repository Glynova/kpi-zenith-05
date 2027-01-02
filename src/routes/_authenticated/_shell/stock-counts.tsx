import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Check, ClipboardCheck, RotateCcw } from "lucide-react";
import { toast } from "sonner";

import {
  BackHeader,
  FilterPills,
  GroupCard,
  PageStage,
  PrimaryButton,
  SearchField,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { extractErrorMessage } from "@/lib/setup-helpers";
import { useShopStore } from "@/lib/shop-store";
import {
  filterStockCountItems,
  summarizeStockCountDraft,
  type StockCountScope,
} from "@/lib/stock-counts";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";

export const Route = createFileRoute("/_authenticated/_shell/stock-counts")({
  component: StockCountsPage,
});

function StockCountsPage() {
  const { state, loading, adjustStockCount } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const [scope, setScope] = useState<StockCountScope>("all");
  const [query, setQuery] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const numericCounts = useMemo(() => {
    const out: Record<string, number> = {};
    for (const [id, raw] of Object.entries(drafts)) {
      const parsed = Number(raw);
      if (raw.trim() !== "" && Number.isFinite(parsed) && parsed >= 0) {
        out[id] = parsed;
      }
    }
    return out;
  }, [drafts]);

  const countableItems = useMemo(
    () => state.items.filter((i) => i.trackStock !== false),
    [state.items],
  );

  const filtered = useMemo(
    () => filterStockCountItems(countableItems, { scope, query, draftCounts: numericCounts }),
    [countableItems, numericCounts, scope, query],
  );

  const summary = useMemo(
    () => summarizeStockCountDraft(countableItems, numericCounts),
    [countableItems, numericCounts],
  );

  const netDelta = useMemo(
    () =>
      countableItems.reduce(
        (sum, item) =>
          numericCounts[item.id] !== undefined ? sum + (numericCounts[item.id]! - item.stock) : sum,
        0,
      ),
    [countableItems, numericCounts],
  );

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Stock counts" backTo="/stock" />
        <ShopLoadingState label="Loading inventory counts..." />
      </PageStage>
    );
  }

  async function handleSaveCounts() {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (summary.changedCount === 0) {
      toast.info("No stock changes entered.");
      return;
    }
    setSaving(true);
    try {
      await adjustStockCount(numericCounts);
      toast.success(`Updated ${summary.changedCount} item count(s)`);
      setDrafts({});
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not apply stock count."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Stock counts"
        backTo="/stock"
        right={
          summary.changedCount > 0 ? (
            <button
              type="button"
              onClick={() => setDrafts({})}
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-[10px] border border-border bg-card px-3 text-xs font-bold text-foreground hover:bg-muted"
            >
              <RotateCcw className="size-3.5" />
              Reset
            </button>
          ) : undefined
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="save stock count adjustments" />

      <div className="grid grid-cols-3 gap-2.5">
        <GroupCard className="p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
            Items tracked
          </p>
          <p className="mt-1 font-display text-xl font-extrabold tabular-nums text-foreground">
            {countableItems.length}
          </p>
        </GroupCard>
        <GroupCard className="p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
            Changed
          </p>
          <p className="mt-1 font-display text-xl font-extrabold tabular-nums text-primary">
            {summary.changedCount}
          </p>
        </GroupCard>
        <GroupCard className="p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
            Net variance
          </p>
          <p className="mt-1 font-display text-xl font-extrabold tabular-nums text-foreground">
            {netDelta > 0 ? `+${netDelta}` : netDelta}
          </p>
        </GroupCard>
      </div>

      <SearchField value={query} onChange={setQuery} placeholder="Search item, category, or SKU" />

      <FilterPills<StockCountScope>
        singleRow
        value={scope}
        onChange={setScope}
        options={[
          { id: "all", label: `All (${countableItems.length})` },
          { id: "changed", label: `Changed (${summary.changedCount})` },
          {
            id: "low",
            label: `Low (${countableItems.filter((i) => i.stock <= i.lowStockAlert).length})`,
          },
        ]}
      />

      <GroupCard>
        {filtered.length === 0 ? (
          <div className="space-y-2 p-8 text-center">
            <ClipboardCheck className="mx-auto size-8 text-muted-foreground" />
            <h2 className="font-display text-base font-bold text-foreground">
              {countableItems.length === 0 ? "No stock-tracked items yet" : "No matching items"}
            </h2>
          </div>
        ) : (
          <div className="divide-y divide-divider">
            {filtered.map((item) => {
              const rawVal = drafts[item.id];
              const counted = rawVal !== undefined ? Number(rawVal) : item.stock;
              const delta = Number.isFinite(counted) ? counted - item.stock : 0;
              return (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-foreground">{item.name}</p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      System stock: {item.stock} {item.sellBy}
                      {item.sku ? ` · ${item.sku}` : ""}
                    </p>
                  </div>

                  <div className="flex items-center gap-2.5">
                    {rawVal !== undefined && delta !== 0 && (
                      <StatusPill tone={delta > 0 ? "green" : "red"} className="tabular-nums">
                        {delta > 0 ? `+${delta}` : delta}
                      </StatusPill>
                    )}
                    <input
                      type="number"
                      min="0"
                      step="any"
                      disabled={isReadOnly}
                      aria-label={`Count for ${item.name}`}
                      value={rawVal ?? String(item.stock)}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [item.id]: e.target.value,
                        }))
                      }
                      className="h-10 w-24 rounded-xl border border-border bg-input-bg px-3 text-right text-sm font-bold tabular-nums text-foreground"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </GroupCard>

      {summary.changedCount > 0 && (
        <div className="sticky bottom-20 z-20 pt-2">
          <PrimaryButton
            type="button"
            disabled={isReadOnly || saving}
            onClick={() => void handleSaveCounts()}
          >
            <Check className="size-4" />
            {saving
              ? "Saving adjustments..."
              : `Apply ${summary.changedCount} count adjustment${summary.changedCount === 1 ? "" : "s"}`}
          </PrimaryButton>
        </div>
      )}
    </PageStage>
  );
}

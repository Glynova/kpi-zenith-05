import { useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { AlertCircle, RotateCcw } from "lucide-react";
import { toast } from "sonner";

import {
  ActionBar,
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
import { TablePagination } from "@/components/table-pagination";
import { usePagination } from "@/lib/pagination";
import { extractErrorMessage } from "@/lib/setup-helpers";
import { useShopStore } from "@/lib/shop-store";
import {
  filterStockCountItems,
  summarizeStockCountDraft,
  type StockCountScope,
} from "@/lib/stock-counts";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/stock-counts")({
  component: CountStockPage,
});

function CountStockPage() {
  const navigate = useNavigate();
  const { state, loading, adjustStockCount, switchBranch } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const [draftCounts, setDraftCounts] = useState<Record<string, number>>({});
  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [scope, setScope] = useState<StockCountScope>("all");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const hasUncategorized = useMemo(
    () => state.items.some((item) => !item.categoryId),
    [state.items],
  );

  const summary = useMemo(
    () => summarizeStockCountDraft(state.items, draftCounts),
    [state.items, draftCounts],
  );

  const filtered = useMemo(
    () =>
      filterStockCountItems(state.items, {
        query,
        categoryFilter,
        scope,
        draftCounts,
      }),
    [state.items, query, categoryFilter, scope, draftCounts],
  );

  const pagination = usePagination(filtered, 50);

  if (loading) {
    return <ShopLoadingState label="Loading shelf counts..." />;
  }

  function handleQueryChange(next: string) {
    setQuery(next);
    pagination.resetPage();
  }

  function handleCategoryChange(next: string) {
    setCategoryFilter(next);
    pagination.resetPage();
  }

  function handleScopeChange(next: StockCountScope) {
    setScope(next);
    pagination.resetPage();
  }

  function handleCountChange(itemId: string, expectedStock: number, rawValue: string) {
    setSaveError(null);
    const parsed = rawValue.trim() === "" ? expectedStock : Number(rawValue);
    const cleanValue = Math.max(0, Number.isFinite(parsed) ? parsed : expectedStock);
    setDraftCounts((prev) => {
      if (cleanValue === expectedStock) {
        if (!(itemId in prev)) return prev;
        const next = { ...prev };
        delete next[itemId];
        return next;
      }
      return { ...prev, [itemId]: cleanValue };
    });
  }

  function resetAllFilters() {
    setQuery("");
    setCategoryFilter("all");
    setScope("all");
    pagination.resetPage();
  }

  async function saveCount() {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (state.items.length === 0) return;

    setSaving(true);
    setSaveError(null);
    try {
      const fullCounts = Object.fromEntries(
        state.items.map((it) => [it.id, draftCounts[it.id] ?? it.stock]),
      );
      await adjustStockCount(fullCounts);
      toast.success("Stock count saved!");
      navigate({ to: "/stock" });
    } catch (err) {
      const message = extractErrorMessage(err, "Could not save stock count.");
      setSaveError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <PageStage size="balanced">
      <BackHeader title="Count stock" backTo="/stock" />

      <ReadOnlyUpgradeNotice actionLabel="save stock counts" />

      {saveError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-[12px] border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 break-words">{saveError}</span>
        </div>
      )}

      {state.items.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <SearchField
              value={query}
              onChange={handleQueryChange}
              placeholder="Search name, SKU, barcode, or category"
              className="flex-1"
            />
            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => handleCategoryChange(e.target.value)}
              className="h-11 shrink-0 rounded-[10px] border border-border bg-card px-3.5 text-sm font-semibold text-foreground shadow-[var(--shadow-card)] focus:border-primary focus:outline-none sm:w-52"
            >
              <option value="all">All categories</option>
              {state.categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
              {hasUncategorized && <option value="uncategorized">General</option>}
            </select>
            {state.branches.length > 1 && (
              <select
                aria-label="Filter shelf count by location"
                value={state.activeWarehouseId ?? ""}
                onChange={(e) => {
                  switchBranch(e.target.value || null);
                  setDraftCounts({});
                  setSaveError(null);
                  pagination.resetPage();
                }}
                className="h-11 shrink-0 rounded-[10px] border border-border bg-card px-3.5 text-sm font-semibold text-foreground shadow-[var(--shadow-card)] focus:border-primary focus:outline-none sm:w-48"
              >
                <option value="">All locations</option>
                {state.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <FilterPills
              value={scope}
              onChange={handleScopeChange}
              singleRow
              options={[
                { id: "all", label: `All active (${summary.totalItems})` },
                { id: "changed", label: `Changed (${summary.changedCount})` },
                { id: "low", label: `Low / out (${summary.lowCount})` },
              ]}
            />

            {summary.changedCount > 0 && (
              <button
                type="button"
                disabled={saving}
                onClick={() => setDraftCounts({})}
                className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-[10px] border border-border bg-card px-3 py-1.5 text-xs font-semibold text-muted-foreground transition hover:text-foreground disabled:opacity-50"
              >
                <RotateCcw className="size-3.5" />
                Reset changes ({summary.changedCount})
              </button>
            )}
          </div>
        </div>
      )}

      <GroupCard>
        {state.items.length === 0 ? (
          <div className="p-7 text-center">
            <h3 className="font-display text-base font-bold text-foreground">
              No items to count yet
            </h3>
          </div>
        ) : filtered.length === 0 ? (
          <div className="space-y-3 p-7 text-center">
            <h3 className="font-display text-base font-bold text-foreground">
              No matching active items
            </h3>
            {(query.trim() || categoryFilter !== "all" || scope !== "all") && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="inline-flex min-h-10 items-center justify-center rounded-[10px] border border-border bg-card px-4 py-2 text-xs font-bold text-foreground hover:bg-muted/60"
              >
                Show all active items
              </button>
            )}
          </div>
        ) : (
          <>
            {pagination.items.map((item) => {
              const hasDraft = item.id in draftCounts;
              const counted = draftCounts[item.id] ?? item.stock;
              const diff = counted - item.stock;
              const code = (item.sku || item.barcode || "").trim();
              return (
                <div
                  key={item.id}
                  className={cn(
                    "flex flex-wrap items-center justify-between gap-3 border-b border-divider px-4 py-3.5 last:border-b-0 sm:px-5",
                    hasDraft && "bg-primary/[0.03]",
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <span className="block break-words text-[15px] font-semibold text-foreground">
                      {item.name}
                    </span>
                    <span className="mt-0.5 block break-words text-[13px] tabular-nums text-muted-foreground">
                      {item.category}
                      {code ? ` · ${code}` : ""} · We have {item.stock} {item.sellBy}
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
                      step="any"
                      disabled={isReadOnly || saving}
                      aria-label={`Counted quantity for ${item.name}`}
                      value={counted}
                      onChange={(e) => handleCountChange(item.id, item.stock, e.target.value)}
                      className="h-11 w-24 rounded-xl border border-border bg-input-bg px-2 text-center font-display text-base font-bold tabular-nums text-foreground focus:border-primary focus:outline-none disabled:opacity-60"
                    />
                  </div>
                </div>
              );
            })}

            {filtered.length > 20 && (
              <TablePagination
                total={pagination.total}
                page={pagination.page}
                pageSize={pagination.pageSize}
                onPageChange={pagination.setPage}
                onPageSizeChange={pagination.setPageSize}
              />
            )}
          </>
        )}
      </GroupCard>

      {state.items.length > 0 && (
        <ActionBar className="items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold tabular-nums text-muted-foreground">
            <span>{summary.totalItems} active items</span>
            {summary.changedCount > 0 && (
              <span className="text-foreground">
                {summary.changedCount} changed
                {summary.increaseCount > 0 ? ` (+${summary.increaseCount} up)` : ""}
                {summary.decreaseCount > 0 ? ` (-${summary.decreaseCount} down)` : ""}
              </span>
            )}
          </div>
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

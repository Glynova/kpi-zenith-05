import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { ChefHat, Factory, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import {
  BackHeader,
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
import type { BomConsumptionMode } from "@/lib/recipes-bom";
import { extractErrorMessage } from "@/lib/setup-helpers";
import { useShopStore, type ShopRecipe } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";

export const Route = createFileRoute("/_authenticated/_shell/recipes")({
  component: RecipesPage,
});

type DraftIng = {
  key: string;
  componentProductId: string;
  qty: string;
  unit: string;
};

function RecipesPage() {
  const { state, loading, saveRecipe, produceBatch, formatPhp } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();

  const [query, setQuery] = useState("");
  const [editorOpen, setEditorOpen] = useState(false);
  const [targetProductId, setTargetProductId] = useState("");
  const [consumptionMode, setConsumptionMode] = useState<BomConsumptionMode>("on_sale");
  const [ingredients, setIngredients] = useState<DraftIng[]>([]);
  const [saving, setSaving] = useState(false);

  const [produceTarget, setProduceTarget] = useState<ShopRecipe | null>(null);
  const [batchQty, setBatchQty] = useState("1");
  const [producing, setProducing] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return state.recipes;
    return state.recipes.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.ingredients.some((ing) => ing.name.toLowerCase().includes(q)),
    );
  }, [state.recipes, query]);

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Recipes & made-from" backTo="/stock" />
        <ShopLoadingState label="Loading recipes..." />
      </PageStage>
    );
  }

  function openNewRecipe() {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    const first = state.items[0];
    const comp = state.items[1] ?? state.items[0];
    setTargetProductId(first?.id ?? "");
    setConsumptionMode("on_sale");
    setIngredients(
      comp
        ? [
            {
              key: `ing-${Date.now()}`,
              componentProductId: comp.id,
              qty: "1",
              unit: comp.sellBy || "pc",
            },
          ]
        : [],
    );
    setEditorOpen(true);
  }

  function openEditRecipe(recipe: ShopRecipe) {
    setTargetProductId(recipe.productId);
    setConsumptionMode(recipe.consumptionMode ?? "on_sale");
    setIngredients(
      recipe.ingredients.map((ing, i) => ({
        key: `${ing.id}-${i}`,
        componentProductId: ing.componentProductId ?? "",
        qty: String(ing.numericQty ?? ing.qty ?? 1),
        unit: ing.unit || "pc",
      })),
    );
    setEditorOpen(true);
  }

  async function handleSaveRecipe(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (!targetProductId) {
      toast.error("Select a finished item.");
      return;
    }
    const valid = ingredients
      .filter((row) => row.componentProductId && Number(row.qty) > 0)
      .map((row) => ({
        componentProductId: row.componentProductId,
        qty: Number(row.qty),
        unit: row.unit.trim() || "pc",
      }));
    if (valid.length === 0) {
      toast.error("Add at least one component with a positive quantity.");
      return;
    }
    setSaving(true);
    try {
      await saveRecipe(targetProductId, valid, { consumptionMode });
      toast.success("Recipe saved");
      setEditorOpen(false);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not save recipe."));
    } finally {
      setSaving(false);
    }
  }

  async function handleProduce(e: React.FormEvent) {
    e.preventDefault();
    if (!produceTarget) return;
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    const qty = Number(batchQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      toast.error("Enter a valid batch quantity.");
      return;
    }
    setProducing(true);
    try {
      await produceBatch(produceTarget.productId, qty);
      toast.success(`Produced ${qty} × ${produceTarget.name}`);
      setProduceTarget(null);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not complete batch production."));
    } finally {
      setProducing(false);
    }
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Recipes & made-from"
        backTo="/stock"
        right={
          <InlineAddButton
            label="Add recipe"
            disabled={isReadOnly || state.items.length === 0}
            onClick={openNewRecipe}
          />
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="edit recipes or record production batches" />

      <SearchField value={query} onChange={setQuery} placeholder="Search recipe or ingredient" />

      <GroupCard>
        {filtered.length === 0 ? (
          <div className="space-y-2 p-8 text-center">
            <ChefHat className="mx-auto size-8 text-muted-foreground" />
            <h2 className="font-display text-base font-bold text-foreground">
              {state.recipes.length === 0 ? "No recipes or bundles yet" : "No matching recipes"}
            </h2>
            <p className="text-sm text-muted-foreground">
              Link raw ingredients or sub-components to automatically track recipe costs and stock.
            </p>
          </div>
        ) : (
          filtered.map((recipe) => {
            const totalCost =
              recipe.totalCost ??
              recipe.ingredients.reduce((sum, ing) => sum + Number(ing.cost || 0), 0);
            const isBatchMode = recipe.consumptionMode === "on_production";
            return (
              <ListRow
                key={recipe.id}
                onClick={() => openEditRecipe(recipe)}
                leading={
                  <IconTile tone={isBatchMode ? "amber" : "blue"}>
                    <ChefHat className="size-5" />
                  </IconTile>
                }
                title={recipe.name}
                subtitle={`${recipe.ingredients.length} component${recipe.ingredients.length === 1 ? "" : "s"} · Cost ${formatPhp(totalCost)} · Sell ${formatPhp(recipe.sellingPrice)}`}
                trailing={
                  <div className="flex items-center gap-2">
                    {isBatchMode && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setProduceTarget(recipe);
                          setBatchQty("1");
                        }}
                        className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg bg-primary px-2.5 text-xs font-bold text-primary-foreground hover:bg-primary/90"
                      >
                        <Factory className="size-3.5" />
                        Produce
                      </button>
                    )}
                    <StatusPill tone={isBatchMode ? "amber" : "blue"}>
                      {isBatchMode ? "Batch" : "On sale"}
                    </StatusPill>
                  </div>
                }
                showChevron
              />
            );
          })
        )}
      </GroupCard>

      {editorOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-[20px] border-t border-border/80 bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl sm:rounded-[16px] sm:border sm:p-5">
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-bold text-foreground">Configure recipe</h2>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                aria-label="Close modal"
                className="grid size-10 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted"
              >
                <X className="size-5" />
              </button>
            </div>

            <form onSubmit={handleSaveRecipe} className="space-y-4">
              <div className="space-y-3 rounded-2xl bg-card p-4 ring-1 ring-border/80">
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    Finished item
                  </label>
                  <select
                    value={targetProductId}
                    onChange={(e) => setTargetProductId(e.target.value)}
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3 text-sm text-foreground"
                  >
                    {state.items.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    Stock deduction mode
                  </label>
                  <select
                    value={consumptionMode}
                    onChange={(e) => setConsumptionMode(e.target.value as BomConsumptionMode)}
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3 text-sm text-foreground"
                  >
                    <option value="on_sale">Made to order (deduct components on sale)</option>
                    <option value="on_production">
                      Pre-made batch (deduct on batch production)
                    </option>
                  </select>
                </div>

                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-muted-foreground">
                      Components / ingredients
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const first =
                          state.items.find((i) => i.id !== targetProductId) ?? state.items[0];
                        if (!first) return;
                        setIngredients((prev) => [
                          ...prev,
                          {
                            key: `ing-${Date.now()}-${prev.length}`,
                            componentProductId: first.id,
                            qty: "1",
                            unit: first.sellBy || "pc",
                          },
                        ]);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline"
                    >
                      <Plus className="size-3.5" />
                      Add component
                    </button>
                  </div>

                  {ingredients.map((row) => (
                    <div key={row.key} className="grid grid-cols-[1fr_80px_76px_36px] gap-2">
                      <select
                        value={row.componentProductId}
                        onChange={(e) => {
                          const chosen = state.items.find((i) => i.id === e.target.value);
                          setIngredients((prev) =>
                            prev.map((r) =>
                              r.key === row.key
                                ? {
                                    ...r,
                                    componentProductId: e.target.value,
                                    unit: chosen?.sellBy || r.unit,
                                  }
                                : r,
                            ),
                          );
                        }}
                        className="h-10 rounded-xl border border-border bg-input-bg px-2.5 text-xs text-foreground"
                      >
                        {state.items
                          .filter((i) => i.id !== targetProductId)
                          .map((it) => (
                            <option key={it.id} value={it.id}>
                              {it.name}
                            </option>
                          ))}
                      </select>
                      <input
                        type="number"
                        step="any"
                        min="0.0001"
                        value={row.qty}
                        onChange={(e) =>
                          setIngredients((prev) =>
                            prev.map((r) =>
                              r.key === row.key ? { ...r, qty: e.target.value } : r,
                            ),
                          )
                        }
                        className="h-10 rounded-xl border border-border bg-input-bg px-2 text-right text-xs tabular-nums text-foreground"
                      />
                      <input
                        type="text"
                        value={row.unit}
                        onChange={(e) =>
                          setIngredients((prev) =>
                            prev.map((r) =>
                              r.key === row.key ? { ...r, unit: e.target.value } : r,
                            ),
                          )
                        }
                        className="h-10 rounded-xl border border-border bg-input-bg px-2 text-xs text-foreground"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setIngredients((prev) => prev.filter((r) => r.key !== row.key))
                        }
                        aria-label="Remove component"
                        className="grid size-10 place-items-center rounded-xl border border-border text-destructive hover:bg-destructive/10"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <PrimaryButton type="submit" disabled={isReadOnly || saving}>
                {saving ? "Saving..." : "Save recipe"}
              </PrimaryButton>
            </form>
          </div>
        </div>
      )}

      {produceTarget && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-[20px] border-t border-border/80 bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl sm:rounded-[16px] sm:border sm:p-5">
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-bold text-foreground">
                Produce {produceTarget.name}
              </h2>
              <button
                type="button"
                onClick={() => setProduceTarget(null)}
                aria-label="Close modal"
                className="grid size-10 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted"
              >
                <X className="size-5" />
              </button>
            </div>
            <form onSubmit={handleProduce} className="space-y-4">
              <div className="rounded-2xl bg-card p-4 ring-1 ring-border/80">
                <label className="text-xs font-semibold text-muted-foreground">
                  Batch quantity to produce
                </label>
                <input
                  type="number"
                  step="any"
                  min="0.01"
                  value={batchQty}
                  onChange={(e) => setBatchQty(e.target.value)}
                  className="mt-1 h-12 w-full rounded-xl border border-border bg-input-bg px-3.5 text-lg font-extrabold tabular-nums text-foreground"
                />
              </div>
              <PrimaryButton type="submit" disabled={isReadOnly || producing}>
                <Factory className="size-4" />
                {producing ? "Producing..." : "Confirm batch production"}
              </PrimaryButton>
            </form>
          </div>
        </div>
      )}
    </PageStage>
  );
}

import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { ChefHat, Plus, X } from "lucide-react";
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
import { useShopStore, type ShopRecipe } from "@/lib/shop-store";

export const Route = createFileRoute("/_authenticated/_shell/recipes")({
  component: RecipesPage,
});

function RecipesPage() {
  const { state, loading, saveRecipe, formatPhp } = useShopStore();
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [openAdd, setOpenAdd] = useState(false);
  const [newProductId, setNewProductId] = useState("");
  const [ingProductId, setIngProductId] = useState("");
  const [ingQty, setIngQty] = useState("1");
  const [saving, setSaving] = useState(false);

  if (loading) {
    return <ShopLoadingState label="Loading recipes..." />;
  }

  const selected: ShopRecipe | null =
    state.recipes.find((r) => r.productId === selectedProductId) ?? null;

  async function addIngredient() {
    if (!selected) return;
    const compId = ingProductId || state.items.find((i) => i.id !== selected.productId)?.id;
    if (!compId) {
      toast.error("Select an ingredient item first.");
      return;
    }
    const qtyNum = Math.max(0.01, Number(ingQty) || 1);
    const compItem = state.items.find((i) => i.id === compId);
    const nextList = [
      ...selected.ingredients.map((i) => ({
        componentProductId: i.componentProductId || compId,
        qty: i.numericQty ?? 1,
        unit: i.unit || compItem?.sellBy || "pc",
      })),
      {
        componentProductId: compId,
        qty: qtyNum,
        unit: compItem?.sellBy || "pc",
      },
    ];
    setSaving(true);
    try {
      await saveRecipe(selected.productId, nextList);
      setIngQty("1");
      toast.success("Ingredient saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save ingredient.");
    } finally {
      setSaving(false);
    }
  }

  async function createRecipe(e: React.FormEvent) {
    e.preventDefault();
    const targetPid = newProductId || state.items[0]?.id;
    const compPid = ingProductId || state.items.find((i) => i.id !== targetPid)?.id || targetPid;
    if (!targetPid || !compPid) {
      toast.error("Add items to your Stock list before creating a recipe.");
      return;
    }
    const compItem = state.items.find((i) => i.id === compPid);
    setSaving(true);
    try {
      await saveRecipe(targetPid, [
        {
          componentProductId: compPid,
          qty: Math.max(0.01, Number(ingQty) || 1),
          unit: compItem?.sellBy || "pc",
        },
      ]);
      setOpenAdd(false);
      setSelectedProductId(targetPid);
      toast.success("Recipe saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create recipe.");
    } finally {
      setSaving(false);
    }
  }

  if (selected) {
    const totalCost = selected.ingredients.reduce((s, i) => s + i.cost, 0);
    const profit = Math.max(0, selected.sellingPrice - totalCost);

    return (
      <PageStage size="balanced">
        <BackHeader
          title={selected.name}
          subtitle="What goes into making one serving."
          onBack={() => setSelectedProductId(null)}
          right={<StatusPill tone="green">Profit {formatPhp(profit)}</StatusPill>}
        />

        <dl className="grid grid-cols-2 gap-3">
          <GroupCard className="p-4">
            <dt className="text-xs font-semibold text-muted-foreground">Cost to make</dt>
            <dd className="mt-1 font-display text-2xl font-bold tabular-nums text-foreground">
              {formatPhp(totalCost)}
            </dd>
          </GroupCard>
          <GroupCard className="p-4">
            <dt className="text-xs font-semibold text-muted-foreground">Selling price</dt>
            <dd className="mt-1 font-display text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
              {formatPhp(selected.sellingPrice)}
            </dd>
          </GroupCard>
        </dl>

        <GroupCard>
          {selected.ingredients.map((ing) => (
            <ListRow
              key={ing.id}
              title={ing.name}
              subtitle={ing.qty}
              trailing={
                <span className="font-display text-sm font-bold tabular-nums text-foreground">
                  {formatPhp(ing.cost)}
                </span>
              }
            />
          ))}
        </GroupCard>

        <GroupCard className="space-y-3 p-4 sm:p-5">
          <h3 className="text-sm font-bold text-foreground">Add ingredient from stock</h3>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_110px_auto]">
            <select
              value={ingProductId || state.items.find((i) => i.id !== selected.productId)?.id || ""}
              onChange={(e) => setIngProductId(e.target.value)}
              className="h-11 rounded-xl border border-border bg-input-bg px-3 text-sm text-foreground"
            >
              {state.items
                .filter((i) => i.id !== selected.productId)
                .map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name} ({i.sellBy})
                  </option>
                ))}
            </select>
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={ingQty}
              onChange={(e) => setIngQty(e.target.value)}
              placeholder="Qty"
              className="h-11 rounded-xl border border-border bg-input-bg px-3 text-sm font-bold tabular-nums text-foreground"
            />
            <button
              type="button"
              disabled={saving}
              onClick={addIngredient}
              className="grid size-11 place-items-center rounded-xl bg-primary text-primary-foreground disabled:opacity-50"
              aria-label="Add ingredient"
            >
              <Plus className="size-5" />
            </button>
          </div>
        </GroupCard>
      </PageStage>
    );
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Recipes"
        subtitle="See what goes into each item and what it costs to make."
        backTo="/stock"
        right={<InlineAddButton label="New recipe" onClick={() => setOpenAdd(true)} />}
      />

      <GroupCard>
        {state.recipes.length === 0 ? (
          <div className="p-7 text-center">
            <h3 className="font-display text-base font-bold text-foreground">No recipes yet</h3>
            <span className="mt-1 block text-sm text-muted-foreground">
              Link stock ingredients to calculate unit costs automatically.
            </span>
          </div>
        ) : (
          state.recipes.map((rec) => {
            const totalCost = rec.ingredients.reduce((s, i) => s + i.cost, 0);
            return (
              <ListRow
                key={rec.id}
                onClick={() => setSelectedProductId(rec.productId)}
                leading={
                  <IconTile tone="amber">
                    <ChefHat className="size-5" />
                  </IconTile>
                }
                title={rec.name}
                subtitle={`${rec.ingredients.length} ingredients · Costs ${formatPhp(totalCost)}`}
                trailing={<StatusPill tone="green">Sells {formatPhp(rec.sellingPrice)}</StatusPill>}
                showChevron
              />
            );
          })
        )}
      </GroupCard>

      {openAdd && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-4 backdrop-blur-xs sm:items-center">
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-[28px] border border-border/80 bg-background p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-foreground">New recipe</h2>
              <button
                type="button"
                onClick={() => setOpenAdd(false)}
                className="grid size-10 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted"
              >
                <X className="size-5" />
              </button>
            </div>
            <form onSubmit={createRecipe} className="space-y-4">
              <GroupCard className="space-y-3 p-4">
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Menu item</label>
                  <select
                    value={newProductId || state.items[0]?.id || ""}
                    onChange={(e) => setNewProductId(e.target.value)}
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
                    First ingredient
                  </label>
                  <select
                    value={ingProductId || state.items[1]?.id || state.items[0]?.id || ""}
                    onChange={(e) => setIngProductId(e.target.value)}
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3 text-sm text-foreground"
                  >
                    {state.items.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.name} ({it.sellBy})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    Quantity used
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={ingQty}
                    onChange={(e) => setIngQty(e.target.value)}
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm font-bold tabular-nums text-foreground"
                  />
                </div>
              </GroupCard>
              <PrimaryButton type="submit" disabled={saving || state.items.length === 0}>
                {saving ? "Saving..." : "Create recipe"}
              </PrimaryButton>
            </form>
          </div>
        </div>
      )}
    </PageStage>
  );
}

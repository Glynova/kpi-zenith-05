import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  CheckCircle2,
  ChefHat,
  ExternalLink,
  Factory,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import {
  BackHeader,
  FilterPills,
  GroupCard,
  InlineAddButton,
  PageStage,
  PrimaryButton,
  SearchField,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  buildBatchProductionRequirements,
  evaluateBomDraft,
  roundMoney2,
  type BomCatalogItem,
  type BomConsumptionMode,
  type BomIngredientDraft,
} from "@/lib/recipes-bom";
import { useShopStore, type ShopItem, type ShopRecipe } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { normalizeUnit, unitsFor } from "@/lib/units";
import { cn } from "@/lib/utils";

type RecipesSearch = {
  productId?: string;
};

export const Route = createFileRoute("/_authenticated/_shell/recipes")({
  validateSearch: (search: Record<string, unknown>): RecipesSearch => ({
    productId:
      typeof search.productId === "string" && search.productId.trim()
        ? search.productId.trim()
        : undefined,
  }),
  component: RecipesBomPage,
});

type ModeFilter = "all" | BomConsumptionMode;

function createEmptyDraftLine(
  items: ShopItem[],
  parentProductId: string,
  indexHint = 0,
): BomIngredientDraft {
  const firstCandidate = items.find((it) => it.id !== parentProductId);
  const defaultVariantId = firstCandidate?.variants?.[0]?.id ?? null;
  const stockUnit = normalizeUnit(firstCandidate?.sellBy || "pcs");
  return {
    id: `draft-${Date.now()}-${indexHint}-${Math.random().toString(36).slice(2, 7)}`,
    componentProductId: firstCandidate?.id ?? "",
    variantId: defaultVariantId,
    qty: 1,
    unit: stockUnit,
  };
}

function recipeToDraftLines(recipe: ShopRecipe): BomIngredientDraft[] {
  return recipe.ingredients.map((ing, idx) => ({
    id: ing.id || `line-${idx}-${ing.componentProductId ?? "unknown"}`,
    componentProductId: ing.componentProductId ?? "",
    variantId: ing.variantId ?? null,
    qty: Number(ing.numericQty) > 0 ? Number(ing.numericQty) : 1,
    unit: ing.unit || "pcs",
  }));
}

function serializeDraftSignature(lines: BomIngredientDraft[], mode: BomConsumptionMode): string {
  return JSON.stringify({
    mode,
    lines: lines.map((l) => ({
      c: l.componentProductId,
      v: l.variantId ?? null,
      q: Number(l.qty) || 0,
      u: normalizeUnit(l.unit),
    })),
  });
}

function RecipesBomPage() {
  const { productId: searchProductId } = Route.useSearch();
  const navigate = useNavigate();
  const { state, loading, saveRecipe, produceBatch, formatPhp } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();

  const [searchQuery, setSearchQuery] = useState("");
  const [modeFilter, setModeFilter] = useState<ModeFilter>("all");
  const [selectedProductId, setSelectedProductId] = useState<string>("");
  const [draftLines, setDraftLines] = useState<BomIngredientDraft[]>([]);
  const [consumptionMode, setConsumptionMode] = useState<BomConsumptionMode>("on_sale");
  const [savedSignature, setSavedSignature] = useState<string>("");
  const [batchQtyInput, setBatchQtyInput] = useState("1");
  const [saving, setSaving] = useState(false);
  const [producing, setProducing] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerSearch, setPickerSearch] = useState("");

  const itemsById = useMemo(
    () =>
      new Map<string, BomCatalogItem>(
        state.items.map((it) => [
          it.id,
          {
            id: it.id,
            name: it.name,
            sellBy: it.sellBy,
            price: it.price,
            cost: it.cost,
            stock: it.stock,
            sku: it.sku,
            hasVariants: it.hasVariants,
            variants: it.variants,
            consumptionMode: it.consumptionMode,
          },
        ]),
      ),
    [state.items],
  );

  const recipesByProductId = useMemo(
    () => new Map<string, ShopRecipe>(state.recipes.map((r) => [r.productId, r])),
    [state.recipes],
  );

  // Sync URL search param or fallback to first configured recipe
  useEffect(() => {
    if (loading) return;
    if (searchProductId && state.items.some((i) => i.id === searchProductId)) {
      setSelectedProductId(searchProductId);
      return;
    }
    if (selectedProductId && state.items.some((i) => i.id === selectedProductId)) {
      return;
    }
    if (state.recipes.length > 0) {
      setSelectedProductId(state.recipes[0].productId);
    } else {
      setSelectedProductId("");
    }
  }, [loading, searchProductId, selectedProductId, state.items, state.recipes]);

  const selectedItem = useMemo(
    () => state.items.find((i) => i.id === selectedProductId) ?? null,
    [state.items, selectedProductId],
  );

  const savedRecipe = useMemo(
    () => (selectedProductId ? (recipesByProductId.get(selectedProductId) ?? null) : null),
    [recipesByProductId, selectedProductId],
  );

  // Load editor draft whenever selected product or its saved recipe updates
  useEffect(() => {
    if (!selectedProductId) {
      setDraftLines([]);
      setConsumptionMode("on_sale");
      setSavedSignature("");
      setConfirmClear(false);
      return;
    }
    const rec = recipesByProductId.get(selectedProductId);
    const item = state.items.find((i) => i.id === selectedProductId);
    const mode: BomConsumptionMode = rec?.consumptionMode ?? item?.consumptionMode ?? "on_sale";

    if (rec && rec.ingredients.length > 0) {
      const lines = recipeToDraftLines(rec);
      setDraftLines(lines);
      setConsumptionMode(mode);
      setSavedSignature(serializeDraftSignature(lines, mode));
    } else {
      const initialLines =
        state.items.length > 1 ? [createEmptyDraftLine(state.items, selectedProductId, 0)] : [];
      setDraftLines(initialLines);
      setConsumptionMode(mode);
      setSavedSignature(serializeDraftSignature([], mode));
    }
    setConfirmClear(false);
  }, [selectedProductId, recipesByProductId, state.items]);

  function selectProduct(id: string) {
    setSelectedProductId(id);
    navigate({
      to: "/recipes",
      search: id ? { productId: id } : {},
      replace: true,
    });
  }

  const filteredRecipes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.recipes.filter((rec) => {
      const mode: BomConsumptionMode = rec.consumptionMode ?? "on_sale";
      if (modeFilter !== "all" && mode !== modeFilter) return false;
      if (!q) return true;
      if (rec.name.toLowerCase().includes(q)) return true;
      return rec.ingredients.some((ing) => ing.name.toLowerCase().includes(q));
    });
  }, [modeFilter, searchQuery, state.recipes]);

  const summaryStats = useMemo(() => {
    const configured = state.recipes.length;
    const batchCount = state.recipes.filter(
      (r) => (r.consumptionMode ?? "on_sale") === "on_production",
    ).length;
    return { configured, batchCount };
  }, [state.recipes]);

  const evaluated = useMemo(() => {
    if (!selectedItem) return null;
    return evaluateBomDraft(
      selectedItem.id,
      selectedItem.price,
      draftLines,
      itemsById,
      state.unitConversions,
    );
  }, [draftLines, itemsById, selectedItem, state.unitConversions]);

  const currentSignature = useMemo(
    () => serializeDraftSignature(draftLines, consumptionMode),
    [consumptionMode, draftLines],
  );
  const hasUnsavedChanges = Boolean(selectedItem) && currentSignature !== savedSignature;

  const numericBatchQty = Math.max(0, Number(batchQtyInput) || 0);
  const batchPreview = useMemo(() => {
    if (!evaluated) {
      return { rows: [], hasShortage: false, totalBatchCost: 0 };
    }
    return buildBatchProductionRequirements(evaluated.lines, numericBatchQty, itemsById);
  }, [evaluated, itemsById, numericBatchQty]);

  const pickerItems = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return [...state.items]
      .filter((it) => {
        if (!q) return true;
        return (
          it.name.toLowerCase().includes(q) ||
          it.category.toLowerCase().includes(q) ||
          (it.sku ?? "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aHas = recipesByProductId.has(a.id) ? 1 : 0;
        const bHas = recipesByProductId.has(b.id) ? 1 : 0;
        if (aHas !== bHas) return aHas - bHas;
        return a.name.localeCompare(b.name);
      });
  }, [pickerSearch, recipesByProductId, state.items]);

  function updateDraftLine(lineId: string, patch: Partial<BomIngredientDraft>) {
    setDraftLines((prev) =>
      prev.map((row) => {
        if (row.id !== lineId) return row;
        if (
          patch.componentProductId !== undefined &&
          patch.componentProductId !== row.componentProductId
        ) {
          const nextComp = state.items.find((it) => it.id === patch.componentProductId);
          const nextVariantId = nextComp?.variants?.[0]?.id ?? null;
          const nextUnit = normalizeUnit(nextComp?.sellBy || "pcs");
          return {
            ...row,
            componentProductId: patch.componentProductId,
            variantId: nextVariantId,
            unit: nextUnit,
          };
        }
        return { ...row, ...patch };
      }),
    );
  }

  function addDraftLine() {
    if (!selectedItem) return;
    setDraftLines((prev) => [
      ...prev,
      createEmptyDraftLine(state.items, selectedItem.id, prev.length),
    ]);
  }

  function removeDraftLine(lineId: string) {
    setDraftLines((prev) => prev.filter((row) => row.id !== lineId));
  }

  async function handleSaveRecipe() {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (!selectedItem || !evaluated) return;
    if (evaluated.hasErrors) {
      toast.error(evaluated.firstError ?? "Fix ingredient errors before saving.");
      return;
    }
    if (draftLines.length === 0 && !savedRecipe) {
      toast.error("Add at least one ingredient before saving.");
      return;
    }

    setSaving(true);
    try {
      await saveRecipe(
        selectedItem.id,
        draftLines.map((l) => ({
          componentProductId: l.componentProductId,
          variantId: l.variantId,
          qty: Number(l.qty) || 0,
          unit: l.unit,
        })),
        { consumptionMode },
      );
      setSavedSignature(serializeDraftSignature(draftLines, consumptionMode));
      setConfirmClear(false);
      toast.success(
        draftLines.length > 0
          ? `Saved recipe for ${selectedItem.name}`
          : `Cleared BOM for ${selectedItem.name}`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save recipe.");
    } finally {
      setSaving(false);
    }
  }

  async function handleClearRecipe() {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (!selectedItem || !savedRecipe) return;
    setSaving(true);
    try {
      await saveRecipe(selectedItem.id, [], { consumptionMode: "on_sale" });
      setDraftLines([]);
      setConfirmClear(false);
      toast.success(`Removed BOM from ${selectedItem.name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not remove BOM.");
    } finally {
      setSaving(false);
    }
  }

  async function handleProduceBatch() {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (!selectedItem) return;
    if (hasUnsavedChanges) {
      toast.error("Save recipe changes before producing a batch.");
      return;
    }
    if (numericBatchQty <= 0) {
      toast.error("Enter a batch quantity above 0.");
      return;
    }
    setProducing(true);
    try {
      await produceBatch(selectedItem.id, numericBatchQty);
      toast.success(`Produced ${numericBatchQty} ${selectedItem.sellBy} of ${selectedItem.name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not record batch production.");
    } finally {
      setProducing(false);
    }
  }

  if (loading) {
    return <ShopLoadingState label="Loading recipes & BOM..." />;
  }

  return (
    <PageStage size="wide">
      <BackHeader
        title="Recipes & BOM"
        backTo="/stock"
        right={
          <InlineAddButton
            label="Add recipe"
            disabled={isReadOnly}
            title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            onClick={() => setPickerOpen(true)}
          />
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="edit recipes or produce batches" />

      {/* Summary metrics */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="shop-navy-card flex min-w-0 flex-col justify-between p-4 sm:p-5">
          <dl>
            <dt className="text-xs font-medium text-white/75">Configured recipes</dt>
            <dd className="mt-1 font-display text-2xl font-extrabold tabular-nums text-white">
              {summaryStats.configured}
            </dd>
          </dl>
        </div>
        <div className="shop-navy-card flex min-w-0 flex-col justify-between p-4 sm:p-5">
          <dl>
            <dt className="text-xs font-medium text-white/75">Batch-produced items</dt>
            <dd className="mt-1 font-display text-2xl font-extrabold tabular-nums text-white">
              {summaryStats.batchCount}
            </dd>
          </dl>
        </div>
      </div>

      {/* Search & consumption mode filter */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="w-full sm:max-w-sm">
          <SearchField
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search recipes or ingredients..."
          />
        </div>
        <FilterPills
          singleRow
          value={modeFilter}
          onChange={setModeFilter}
          options={[
            { id: "all", label: "All" },
            { id: "on_sale", label: "On sale" },
            { id: "on_production", label: "Batch production" },
          ]}
        />
      </div>

      {/* Master-Detail BOM Workspace */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,330px)_minmax(0,1fr)] lg:items-start">
        {/* Left: Configured recipe list */}
        <GroupCard className="divide-y divide-divider">
          <div className="flex items-center justify-between gap-2 px-4 py-3">
            <h2 className="font-display text-sm font-bold text-foreground">
              Items with recipes ({filteredRecipes.length})
            </h2>
            <button
              type="button"
              disabled={isReadOnly}
              title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              onClick={() => setPickerOpen(true)}
              className="text-xs font-semibold text-primary hover:underline disabled:cursor-not-allowed disabled:opacity-50"
            >
              + Pick item
            </button>
          </div>

          {selectedItem && !savedRecipe && (
            <button
              type="button"
              onClick={() => selectProduct(selectedItem.id)}
              className="flex w-full items-center justify-between gap-2 bg-secondary/50 px-4 py-3 text-left"
            >
              <div className="min-w-0">
                <span className="block truncate text-sm font-bold text-foreground">
                  {selectedItem.name}
                </span>
                <span className="mt-0.5 block text-xs font-medium text-primary">
                  Unsaved recipe draft
                </span>
              </div>
              <StatusPill tone="amber">Draft</StatusPill>
            </button>
          )}

          {filteredRecipes.length === 0 ? (
            <div className="p-6 text-center">
              <ChefHat className="mx-auto size-8 text-muted-foreground/70" />
              <span className="mt-2 block text-sm font-semibold text-foreground">
                No matching recipes
              </span>
              <div className="mt-3">
                <PrimaryButton
                  variant="soft"
                  inline
                  disabled={isReadOnly}
                  title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                  onClick={() => setPickerOpen(true)}
                >
                  Add recipe
                </PrimaryButton>
              </div>
            </div>
          ) : (
            <div className="max-h-[540px] divide-y divide-divider overflow-y-auto">
              {filteredRecipes.map((rec) => {
                const active = rec.productId === selectedProductId;
                const recCost = roundMoney2(
                  typeof rec.totalCost === "number"
                    ? rec.totalCost
                    : rec.ingredients.reduce((sum, ing) => sum + (Number(ing.cost) || 0), 0),
                );
                const recMargin =
                  rec.sellingPrice > 0
                    ? Math.round(((rec.sellingPrice - recCost) / rec.sellingPrice) * 1000) / 10
                    : 0;
                const isBatch = (rec.consumptionMode ?? "on_sale") === "on_production";
                return (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => selectProduct(rec.productId)}
                    className={cn(
                      "flex w-full cursor-pointer flex-col gap-1.5 px-4 py-3.5 text-left transition",
                      active ? "bg-secondary/70" : "hover:bg-muted/50",
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="min-w-0 truncate text-sm font-bold text-foreground">
                        {rec.name}
                      </span>
                      <StatusPill tone={isBatch ? "amber" : "blue"}>
                        {isBatch ? "Batch" : "On sale"}
                      </StatusPill>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs font-medium tabular-nums text-muted-foreground">
                      <span>
                        {rec.ingredients.length}{" "}
                        {rec.ingredients.length === 1 ? "ingredient" : "ingredients"}
                      </span>
                      <span>
                        Cost {formatPhp(recCost)} · {recMargin}% margin
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </GroupCard>

        {/* Right: BOM Editor + Batch Production */}
        {!selectedItem || !evaluated ? (
          <GroupCard className="p-8 text-center">
            <ChefHat className="mx-auto size-10 text-muted-foreground/70" />
            <h2 className="mt-3 font-display text-lg font-bold text-foreground">
              Select a product to manage its BOM
            </h2>
            <div className="mt-4">
              <PrimaryButton
                inline
                disabled={isReadOnly}
                title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                onClick={() => setPickerOpen(true)}
              >
                <Plus className="size-4" /> Choose item
              </PrimaryButton>
            </div>
          </GroupCard>
        ) : (
          <div className="space-y-4">
            {/* Selected Item Header & Consumption Mode */}
            <GroupCard className="space-y-4 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-display text-xl font-extrabold text-foreground">
                      {selectedItem.name}
                    </h2>
                    {hasUnsavedChanges && <StatusPill tone="amber">Unsaved edits</StatusPill>}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-3 text-xs font-medium tabular-nums text-muted-foreground">
                    <span>
                      Stock: {selectedItem.stock} {selectedItem.sellBy}
                    </span>
                    <span>Selling price: {formatPhp(selectedItem.price)}</span>
                    <span>Saved cost: {formatPhp(selectedItem.cost)}</span>
                  </div>
                </div>
                <Link
                  to="/products/$productId"
                  params={{ productId: selectedItem.id }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted/60"
                >
                  Item detail <ExternalLink className="size-3.5" />
                </Link>
              </div>

              <div className="border-t border-divider pt-4">
                <span className="block text-xs font-semibold text-muted-foreground">
                  Ingredient deduction mode
                </span>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={isReadOnly}
                    onClick={() => setConsumptionMode("on_sale")}
                    className={cn(
                      "cursor-pointer rounded-[10px] border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-60",
                      consumptionMode === "on_sale"
                        ? "border-primary bg-secondary/70 text-foreground"
                        : "border-border bg-card text-muted-foreground hover:border-foreground/25 hover:text-foreground",
                    )}
                  >
                    <span className="block text-sm font-bold">Deduct on sale</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      Deducts components automatically at POS checkout.
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={isReadOnly}
                    onClick={() => setConsumptionMode("on_production")}
                    className={cn(
                      "cursor-pointer rounded-[10px] border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-60",
                      consumptionMode === "on_production"
                        ? "border-primary bg-secondary/70 text-foreground"
                        : "border-border bg-card text-muted-foreground hover:border-foreground/25 hover:text-foreground",
                    )}
                  >
                    <span className="block text-sm font-bold">Batch production</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      Pre-make stock via Produce batch below.
                    </span>
                  </button>
                </div>
              </div>
            </GroupCard>

            {/* Ingredients & Costing Card */}
            <GroupCard className="space-y-4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-base font-bold text-foreground">
                  Ingredients & costing ({draftLines.length})
                </h3>
                <button
                  type="button"
                  onClick={addDraftLine}
                  disabled={isReadOnly || state.items.length < 2}
                  title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                  className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[10px] bg-secondary px-3 text-xs font-bold text-primary hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Plus className="size-4" /> Add ingredient
                </button>
              </div>

              {draftLines.length === 0 ? (
                <div className="rounded-[10px] border border-dashed border-border p-5 text-center">
                  <span className="block text-sm font-medium text-muted-foreground">
                    No ingredients yet. Add components to track BOM cost and stock deductions.
                  </span>
                </div>
              ) : (
                <div className="space-y-3">
                  {draftLines.map((row, idx) => {
                    const comp = state.items.find((it) => it.id === row.componentProductId);
                    const evalLine = evaluated.lines[idx];
                    const variants = comp?.variants ?? [];
                    const hasVariants = variants.length > 0;
                    const availableUnits = comp
                      ? unitsFor(comp.sellBy, state.unitConversions, comp.id, row.variantId)
                      : [normalizeUnit(row.unit)];

                    return (
                      <div
                        key={row.id}
                        className={cn(
                          "space-y-2.5 rounded-[10px] border p-3.5",
                          evalLine?.error
                            ? "border-destructive/60 bg-destructive/5"
                            : "border-border bg-muted/25",
                        )}
                      >
                        <div className="grid gap-2.5 sm:grid-cols-[minmax(0,1fr)_auto]">
                          <div className={cn("grid gap-2", hasVariants && "sm:grid-cols-2")}>
                            <div>
                              <label className="text-[11px] font-semibold text-muted-foreground">
                                Component item
                              </label>
                              <select
                                value={row.componentProductId}
                                onChange={(e) =>
                                  updateDraftLine(row.id, { componentProductId: e.target.value })
                                }
                                className="mt-1 h-10 w-full rounded-[10px] border border-border bg-card px-3 text-sm font-semibold text-foreground focus:border-primary focus:outline-none"
                              >
                                <option value="">Select item...</option>
                                {state.items
                                  .filter((it) => it.id !== selectedItem.id)
                                  .map((it) => (
                                    <option key={it.id} value={it.id}>
                                      {it.name} ({it.stock} {it.sellBy})
                                    </option>
                                  ))}
                              </select>
                            </div>

                            {hasVariants && (
                              <div>
                                <label className="text-[11px] font-semibold text-muted-foreground">
                                  Variant (required)
                                </label>
                                <select
                                  value={row.variantId ?? ""}
                                  onChange={(e) =>
                                    updateDraftLine(row.id, {
                                      variantId: e.target.value || null,
                                    })
                                  }
                                  className="mt-1 h-10 w-full rounded-[10px] border border-border bg-card px-3 text-sm font-semibold text-foreground focus:border-primary focus:outline-none"
                                >
                                  <option value="">Choose variant...</option>
                                  {variants.map((v) => (
                                    <option key={v.id} value={v.id}>
                                      {v.name} ({v.stock} left ·{" "}
                                      {formatPhp(v.cost || comp?.cost || 0)})
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}
                          </div>

                          <div className="flex items-end justify-end">
                            <button
                              type="button"
                              disabled={isReadOnly}
                              title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                              onClick={() => removeDraftLine(row.id)}
                              aria-label="Remove ingredient"
                              className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-[10px] border border-border bg-card text-muted-foreground hover:border-destructive/40 hover:text-destructive disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <Trash2 className="size-4" />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-[120px_120px_minmax(0,1fr)] sm:items-end">
                          <div>
                            <label className="text-[11px] font-semibold text-muted-foreground">
                              Qty
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={row.qty === 0 ? "" : row.qty}
                              onChange={(e) =>
                                updateDraftLine(row.id, {
                                  qty: Number(e.target.value) || 0,
                                })
                              }
                              className="mt-1 h-10 w-full rounded-[10px] border border-border bg-card px-3 text-sm font-bold tabular-nums text-foreground focus:border-primary focus:outline-none"
                            />
                          </div>

                          <div>
                            <label className="text-[11px] font-semibold text-muted-foreground">
                              Unit
                            </label>
                            <select
                              value={normalizeUnit(row.unit)}
                              onChange={(e) => updateDraftLine(row.id, { unit: e.target.value })}
                              className="mt-1 h-10 w-full rounded-[10px] border border-border bg-card px-2.5 text-sm font-semibold text-foreground focus:border-primary focus:outline-none"
                            >
                              {availableUnits.map((u) => (
                                <option key={u} value={u}>
                                  {u}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="col-span-2 flex items-center justify-between gap-2 rounded-[10px] border border-border/70 bg-card px-3 py-2 text-xs tabular-nums sm:col-span-1">
                            <span className="truncate font-medium text-muted-foreground">
                              {evalLine?.convertedStockQty !== null && evalLine
                                ? `= ${evalLine.effectiveStockQty} ${evalLine.stockUnit}`
                                : "Unit conversion required"}
                            </span>
                            <span className="shrink-0 font-bold text-foreground">
                              {formatPhp(evalLine?.lineCost ?? 0)}
                            </span>
                          </div>
                        </div>

                        {evalLine?.error && (
                          <span className="block text-xs font-semibold text-destructive">
                            {evalLine.error}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {evaluated.isLossMaking && !evaluated.hasErrors && (
                <div className="flex items-center gap-2 rounded-[10px] bg-warning/15 px-3.5 py-2.5 text-xs font-semibold text-warning">
                  <AlertTriangle className="size-4 shrink-0" />
                  <span>
                    BOM cost ({formatPhp(evaluated.totalCost)}) exceeds selling price (
                    {formatPhp(evaluated.sellingPrice)}).
                  </span>
                </div>
              )}

              {/* Costing totals */}
              <div className="grid grid-cols-2 gap-3 border-t border-divider pt-4 sm:grid-cols-4">
                <dl className="rounded-[10px] bg-muted/40 p-3">
                  <dt className="text-[11px] font-semibold text-muted-foreground">BOM cost</dt>
                  <dd className="mt-1 font-display text-base font-extrabold tabular-nums text-foreground">
                    {formatPhp(evaluated.totalCost)}
                  </dd>
                </dl>
                <dl className="rounded-[10px] bg-muted/40 p-3">
                  <dt className="text-[11px] font-semibold text-muted-foreground">Selling price</dt>
                  <dd className="mt-1 font-display text-base font-extrabold tabular-nums text-foreground">
                    {formatPhp(evaluated.sellingPrice)}
                  </dd>
                </dl>
                <dl className="rounded-[10px] bg-muted/40 p-3">
                  <dt className="text-[11px] font-semibold text-muted-foreground">Gross profit</dt>
                  <dd
                    className={cn(
                      "mt-1 font-display text-base font-extrabold tabular-nums",
                      evaluated.grossProfit < 0 ? "text-destructive" : "text-success",
                    )}
                  >
                    {formatPhp(evaluated.grossProfit)}
                  </dd>
                </dl>
                <dl className="rounded-[10px] bg-muted/40 p-3">
                  <dt className="text-[11px] font-semibold text-muted-foreground">Margin</dt>
                  <dd className="mt-1 font-display text-base font-extrabold tabular-nums text-foreground">
                    {evaluated.marginPercent}%
                  </dd>
                </dl>
              </div>

              <div className="flex flex-col gap-2.5 border-t border-divider pt-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  {savedRecipe && !confirmClear && (
                    <button
                      type="button"
                      onClick={() => setConfirmClear(true)}
                      disabled={isReadOnly || saving}
                      title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                      className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-[10px] px-3 text-xs font-semibold text-destructive hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Trash2 className="size-3.5" /> Remove BOM
                    </button>
                  )}
                  {savedRecipe && confirmClear && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleClearRecipe}
                        disabled={isReadOnly || saving}
                        className="inline-flex h-9 cursor-pointer items-center rounded-[10px] bg-destructive px-3 text-xs font-bold text-destructive-foreground disabled:opacity-50"
                      >
                        Confirm remove
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClear(false)}
                        disabled={saving}
                        className="inline-flex h-9 cursor-pointer items-center rounded-[10px] border border-border px-3 text-xs font-semibold text-foreground"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>

                <PrimaryButton
                  inline
                  disabled={
                    isReadOnly ||
                    saving ||
                    evaluated.hasErrors ||
                    (draftLines.length === 0 && !savedRecipe)
                  }
                  title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                  onClick={handleSaveRecipe}
                >
                  {saving ? "Saving..." : "Save recipe & recalculate cost"}
                </PrimaryButton>
              </div>
            </GroupCard>

            {/* Batch Production Panel */}
            {evaluated.lines.length > 0 && (
              <GroupCard className="space-y-4 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Factory className="size-4 text-primary" />
                    <h3 className="font-display text-base font-bold text-foreground">
                      Batch production
                    </h3>
                  </div>
                  <StatusPill tone={consumptionMode === "on_production" ? "amber" : "slate"}>
                    {consumptionMode === "on_production" ? "Batch mode active" : "Optional prep"}
                  </StatusPill>
                </div>

                <div className="grid gap-3 sm:grid-cols-[180px_minmax(0,1fr)] sm:items-end">
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">
                      Quantity to produce ({selectedItem.sellBy})
                    </label>
                    <input
                      type="number"
                      min="0.01"
                      step="any"
                      value={batchQtyInput}
                      onChange={(e) => setBatchQtyInput(e.target.value)}
                      className="mt-1 h-11 w-full rounded-[10px] border border-border bg-input-bg px-3.5 text-sm font-bold tabular-nums text-foreground focus:border-primary focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded-[10px] bg-muted/40 px-3.5 py-2.5 text-xs tabular-nums">
                    <span className="font-semibold text-muted-foreground">
                      Estimated batch cost
                    </span>
                    <span className="font-display text-sm font-extrabold text-foreground">
                      {formatPhp(batchPreview.totalBatchCost)}
                    </span>
                  </div>
                </div>

                {batchPreview.rows.length > 0 && (
                  <div className="overflow-x-auto rounded-[10px] border border-border">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-divider bg-muted/50 text-[11px] font-semibold text-muted-foreground">
                        <tr>
                          <th className="px-3 py-2">Component</th>
                          <th className="px-3 py-2 text-right">Per unit</th>
                          <th className="px-3 py-2 text-right">Required</th>
                          <th className="px-3 py-2 text-right">On hand</th>
                          <th className="px-3 py-2 text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-divider tabular-nums">
                        {batchPreview.rows.map((r) => (
                          <tr key={r.id}>
                            <td className="px-3 py-2 font-semibold text-foreground">
                              {r.componentName}
                              {r.variantName ? ` (${r.variantName})` : ""}
                            </td>
                            <td className="px-3 py-2 text-right text-muted-foreground">
                              {r.perUnitQty} {r.stockUnit}
                            </td>
                            <td className="px-3 py-2 text-right font-semibold text-foreground">
                              {r.requiredQty} {r.stockUnit}
                            </td>
                            <td className="px-3 py-2 text-right text-muted-foreground">
                              {r.availableQty} {r.stockUnit}
                            </td>
                            <td className="px-3 py-2 text-right">
                              {r.shortageQty > 0 ? (
                                <span className="font-bold text-destructive">
                                  Short {r.shortageQty} {r.stockUnit}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 font-semibold text-success">
                                  <CheckCircle2 className="size-3.5" /> Ready
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs font-medium text-muted-foreground">
                    {hasUnsavedChanges
                      ? "Save recipe changes first before producing a batch."
                      : batchPreview.hasShortage
                        ? "Restock missing components before running production."
                        : `Adds ${numericBatchQty} ${selectedItem.sellBy} to ${selectedItem.name} and deducts components.`}
                  </span>
                  <PrimaryButton
                    inline
                    variant="navy"
                    disabled={
                      isReadOnly ||
                      producing ||
                      hasUnsavedChanges ||
                      evaluated.hasErrors ||
                      numericBatchQty <= 0 ||
                      batchPreview.hasShortage
                    }
                    title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                    onClick={handleProduceBatch}
                  >
                    {producing ? "Producing..." : "Produce batch"}
                  </PrimaryButton>
                </div>
              </GroupCard>
            )}
          </div>
        )}
      </div>

      {/* Item Picker Dialog */}
      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-lg font-extrabold">
              Choose item for recipe / BOM
            </DialogTitle>
          </DialogHeader>

          <SearchField
            value={pickerSearch}
            onChange={setPickerSearch}
            placeholder="Search items..."
          />

          <div className="max-h-72 divide-y divide-divider overflow-y-auto rounded-[10px] border border-border">
            {pickerItems.length === 0 ? (
              <div className="p-5 text-center text-sm text-muted-foreground">
                No matching items found.
              </div>
            ) : (
              pickerItems.map((it) => {
                const hasBom = recipesByProductId.has(it.id);
                return (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => {
                      selectProduct(it.id);
                      setPickerOpen(false);
                      setPickerSearch("");
                    }}
                    className="flex w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-muted/50"
                  >
                    <div className="min-w-0">
                      <span className="block truncate text-sm font-bold text-foreground">
                        {it.name}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {it.category} · {it.sellBy}
                      </span>
                    </div>
                    <StatusPill tone={hasBom ? "blue" : "slate"}>
                      {hasBom ? "Edit BOM" : "No BOM"}
                    </StatusPill>
                  </button>
                );
              })
            )}
          </div>
        </DialogContent>
      </Dialog>
    </PageStage>
  );
}

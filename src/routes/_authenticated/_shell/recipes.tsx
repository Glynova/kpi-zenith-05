import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChefHat,
  ChevronDown,
  ChevronLeft,
  ExternalLink,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import {
  GroupCard,
  PageStage,
  PrimaryButton,
  SearchField,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { navigateBackOrFallback } from "@/lib/nav-history";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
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

type EditorTab = "ingredients" | "batch";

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
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [expandedLineIds, setExpandedLineIds] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState<EditorTab>("ingredients");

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
      setExpandedLineIds([]);
    } else {
      const initialLines =
        state.items.length > 1 ? [createEmptyDraftLine(state.items, selectedProductId, 0)] : [];
      setDraftLines(initialLines);
      setConsumptionMode(mode);
      setSavedSignature(serializeDraftSignature([], mode));
      setExpandedLineIds(initialLines.map((l) => l.id));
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

  const currentPathname = useRouterState({ select: (s) => s.location.pathname });

  function handleBack() {
    navigateBackOrFallback({
      navigate,
      currentPathname,
      fallbackTo: "/stock",
    });
  }

  const filteredRecipes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.recipes.filter((rec) => {
      if (!q) return true;
      if (rec.name.toLowerCase().includes(q)) return true;
      return rec.ingredients.some((ing) => ing.name.toLowerCase().includes(q));
    });
  }, [searchQuery, state.recipes]);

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

  useEffect(() => {
    if (!evaluated || evaluated.lines.length === 0) {
      setActiveTab("ingredients");
    }
  }, [evaluated]);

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
    const nextLine = createEmptyDraftLine(state.items, selectedItem.id, draftLines.length);
    setDraftLines((prev) => [...prev, nextLine]);
    setExpandedLineIds((prev) => (prev.includes(nextLine.id) ? prev : [...prev, nextLine.id]));
  }

  function removeDraftLine(lineId: string) {
    setDraftLines((prev) => prev.filter((row) => row.id !== lineId));
    setExpandedLineIds((prev) => prev.filter((id) => id !== lineId));
  }

  function toggleLineExpanded(lineId: string) {
    setExpandedLineIds((prev) =>
      prev.includes(lineId) ? prev.filter((id) => id !== lineId) : [...prev, lineId],
    );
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
          : `Deleted recipe for ${selectedItem.name}`,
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
      toast.success(`Deleted recipe for ${selectedItem.name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete recipe.");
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
      toast.error("Save recipe changes before making a batch.");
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
    return <ShopLoadingState label="Loading product recipes..." />;
  }

  const hasBatchLines = Boolean(evaluated && evaluated.lines.length > 0);
  const myRecipesCount = filteredRecipes.length;

  return (
    <PageStage size="wide" className="space-y-4 lg:space-y-5">
      {/* Clean top bar matching reference design */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-divider pb-3.5 lg:pb-4">
        <div className="flex min-w-0 items-center gap-2 sm:gap-2.5 lg:min-w-[260px]">
          <button
            type="button"
            onClick={handleBack}
            aria-label="Go back"
            className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-[10px] text-foreground/80 transition hover:bg-muted hover:text-foreground"
          >
            <ChevronLeft className="size-5 stroke-[2]" />
          </button>
          <h1 className="truncate font-display text-lg font-extrabold tracking-tight text-foreground sm:text-xl lg:text-[22px]">
            Product Recipes
          </h1>
        </div>

        {/* Desktop inline search bar */}
        <div className="hidden flex-1 justify-center px-4 lg:flex">
          <div className="w-full max-w-md">
            <SearchField
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Search products..."
              className="h-10 rounded-[10px] shadow-none"
            />
          </div>
        </div>

        {/* Right spacer on desktop / + New Recipe button on mobile & tablet */}
        <div className="flex shrink-0 items-center justify-end lg:min-w-[140px]">
          <button
            type="button"
            disabled={isReadOnly}
            title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            onClick={() => setPickerOpen(true)}
            className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[8px] bg-primary px-3 text-xs font-semibold text-primary-foreground shadow-xs transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50 lg:hidden"
          >
            <Plus className="size-4 stroke-[2.2]" />
            <span className="sm:hidden">New Recipe</span>
            <span className="hidden sm:inline">New Recipe</span>
          </button>
        </div>
      </header>

      <ReadOnlyUpgradeNotice actionLabel="edit recipes or produce batches" />

      {/* Main Two-Column Workspace */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,296px)_minmax(0,1fr)] lg:items-start lg:gap-5">
        {/* Left column: My Recipes card (desktop) */}
        <GroupCard className="hidden lg:block">
          <div className="flex items-center justify-between gap-2 px-4 py-3.5">
            <h2 className="truncate font-display text-[15px] font-bold text-foreground">
              My Recipes ({myRecipesCount})
            </h2>
            <button
              type="button"
              disabled={isReadOnly}
              title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              onClick={() => setPickerOpen(true)}
              className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-[8px] bg-primary px-2.5 text-xs font-semibold text-primary-foreground transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Plus className="size-3.5 stroke-[2.4]" />
              <span>New Recipe</span>
            </button>
          </div>

          <div className="max-h-[560px] space-y-1 overflow-y-auto px-2.5 pb-3">
            {selectedItem && !savedRecipe && (
              <button
                type="button"
                onClick={() => selectProduct(selectedItem.id)}
                className="flex w-full cursor-pointer flex-col gap-0.5 rounded-[10px] bg-secondary/75 px-3 py-2.5 text-left transition"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate text-[13px] font-bold text-foreground">
                    {selectedItem.name}
                  </span>
                  <span className="shrink-0 text-[11px] font-semibold text-primary">Draft</span>
                </div>
                <span className="truncate text-xs tabular-nums text-muted-foreground">
                  {draftLines.length} {draftLines.length === 1 ? "item" : "items"} · Cost{" "}
                  {formatPhp(evaluated?.totalCost ?? 0)}
                </span>
              </button>
            )}

            {filteredRecipes.length === 0 ? (
              <div className="px-3 py-8 text-center">
                <ChefHat className="mx-auto size-7 text-muted-foreground/60" />
                <p className="mt-2 text-xs font-medium text-muted-foreground">
                  {searchQuery.trim() ? "No matching recipes found." : "No recipes created yet."}
                </p>
              </div>
            ) : (
              filteredRecipes.map((rec) => {
                const active = rec.productId === selectedProductId;
                const recCost = roundMoney2(
                  typeof rec.totalCost === "number"
                    ? rec.totalCost
                    : rec.ingredients.reduce((sum, ing) => sum + (Number(ing.cost) || 0), 0),
                );
                return (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => selectProduct(rec.productId)}
                    className={cn(
                      "flex w-full cursor-pointer flex-col gap-0.5 rounded-[10px] px-3 py-2.5 text-left transition",
                      active ? "bg-secondary/75" : "hover:bg-muted/60",
                    )}
                  >
                    <span className="truncate text-[13px] font-bold text-foreground">
                      {rec.name}
                    </span>
                    <span className="truncate text-xs tabular-nums text-muted-foreground">
                      {rec.ingredients.length} {rec.ingredients.length === 1 ? "item" : "items"} ·
                      Cost {formatPhp(recCost)}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </GroupCard>

        {/* Right column: Product Header Card + Unified Two-Tab Card */}
        {!selectedItem || !evaluated ? (
          <GroupCard className="p-8 text-center">
            <ChefHat className="mx-auto size-10 text-muted-foreground/60" />
            <h2 className="mt-3 font-display text-lg font-bold text-foreground">
              Choose a product to build its recipe
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Track ingredient costs, profit margin, and batch stock deductions in one place.
            </p>
            <div className="mt-4">
              <PrimaryButton
                inline
                disabled={isReadOnly}
                title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                onClick={() => setPickerOpen(true)}
              >
                <Plus className="size-4" /> New Recipe
              </PrimaryButton>
            </div>
          </GroupCard>
        ) : (
          <div className="min-w-0 space-y-4">
            {/* Product Header & Mode Toggle Card */}
            <GroupCard className="p-4 sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <h2 className="truncate font-display text-lg font-extrabold leading-tight text-foreground sm:text-xl">
                      {selectedItem.name}
                    </h2>
                    {hasUnsavedChanges && (
                      <span className="text-[11px] font-semibold text-warning">Unsaved</span>
                    )}
                    {!savedRecipe && !hasUnsavedChanges && (
                      <span className="text-[11px] font-semibold text-primary">Draft</span>
                    )}
                  </div>
                  <p className="mt-1 truncate text-xs font-medium tabular-nums text-muted-foreground sm:text-[13px]">
                    In stock: {selectedItem.stock} {selectedItem.sellBy}
                    <span aria-hidden="true" className="mx-1.5 text-border">
                      ·
                    </span>
                    Selling price: {formatPhp(selectedItem.price)}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {/* Mobile / tablet recipe switcher trigger */}
                  <button
                    type="button"
                    onClick={() => setSwitcherOpen(true)}
                    aria-expanded={switcherOpen}
                    className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-[8px] border border-border bg-card px-2.5 text-xs font-semibold text-primary transition hover:bg-muted/60 lg:hidden"
                  >
                    <span>Switch</span>
                    <ChevronDown className="size-3.5" />
                  </button>

                  {/* Subtle Item detail link (desktop inline) */}
                  <Link
                    to="/products/$productId"
                    params={{ productId: selectedItem.id }}
                    className="hidden items-center gap-1 whitespace-nowrap text-xs font-medium text-muted-foreground transition hover:text-primary sm:inline-flex"
                  >
                    <span>Item detail</span>
                    <ExternalLink className="size-3.5" />
                  </Link>
                </div>
              </div>

              {/* Framed Mode Toggle + mobile Item detail link */}
              <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2.5">
                <div
                  role="group"
                  aria-label="Recipe deduction mode"
                  className="grid w-full grid-cols-2 gap-1 rounded-[10px] border border-border bg-card p-1 sm:inline-flex sm:w-auto"
                >
                  <button
                    type="button"
                    disabled={isReadOnly}
                    aria-pressed={consumptionMode === "on_sale"}
                    onClick={() => setConsumptionMode("on_sale")}
                    className={cn(
                      "inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[7px] px-3 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 sm:h-8 sm:px-3.5",
                      consumptionMode === "on_sale"
                        ? "bg-primary text-primary-foreground shadow-xs"
                        : "text-foreground/80 hover:bg-muted/70 hover:text-foreground",
                    )}
                  >
                    {consumptionMode === "on_sale" && <Check className="size-3.5 stroke-[2.6]" />}
                    <span className="sm:hidden">Auto-deduct</span>
                    <span className="hidden sm:inline">Auto-deduct when sold</span>
                  </button>

                  <button
                    type="button"
                    disabled={isReadOnly}
                    aria-pressed={consumptionMode === "on_production"}
                    onClick={() => setConsumptionMode("on_production")}
                    className={cn(
                      "inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[7px] px-3 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 sm:h-8 sm:px-3.5",
                      consumptionMode === "on_production"
                        ? "bg-primary text-primary-foreground shadow-xs"
                        : "text-foreground/80 hover:bg-muted/70 hover:text-foreground",
                    )}
                  >
                    {consumptionMode === "on_production" && (
                      <Check className="size-3.5 stroke-[2.6]" />
                    )}
                    <span>Make in batches</span>
                  </button>
                </div>

                <Link
                  to="/products/$productId"
                  params={{ productId: selectedItem.id }}
                  className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium text-muted-foreground transition hover:text-primary sm:hidden"
                >
                  <span>Item detail</span>
                  <ExternalLink className="size-3.5" />
                </Link>
              </div>
            </GroupCard>

            {/* Unified Two-Tab Workspace Card */}
            <GroupCard className="overflow-hidden">
              {/* Underline Tab Bar */}
              <div
                role="tablist"
                aria-label="Recipe workflow steps"
                className="grid grid-cols-2 border-b border-divider"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "ingredients"}
                  onClick={() => setActiveTab("ingredients")}
                  className={cn(
                    "flex h-12 cursor-pointer items-center justify-center gap-2 whitespace-nowrap border-b-2 px-3 text-xs font-bold transition sm:text-sm",
                    activeTab === "ingredients"
                      ? "border-primary text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span className="truncate">1. Ingredients &amp; Cost</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "batch"}
                  disabled={!hasBatchLines}
                  onClick={() => setActiveTab("batch")}
                  className={cn(
                    "flex h-12 cursor-pointer items-center justify-center gap-2 whitespace-nowrap border-b-2 px-3 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-45 sm:text-sm",
                    activeTab === "batch"
                      ? "border-primary text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span className="truncate">2. Make a Batch</span>
                  {hasBatchLines && batchPreview.hasShortage && (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-[6px] bg-destructive/10 px-2 py-0.5 text-[11px] font-semibold text-destructive">
                      <span aria-hidden="true" className="size-1.5 rounded-full bg-destructive" />
                      <span className="hidden sm:inline">Needs stock</span>
                      <span className="sm:hidden">Short</span>
                    </span>
                  )}
                </button>
              </div>

              {/* TAB 1: 1. Ingredients & Cost */}
              {activeTab === "ingredients" && (
                <div className="space-y-4 p-4 sm:p-6">
                  <h3 className="font-display text-base font-extrabold text-foreground">
                    1. Ingredients &amp; Cost
                  </h3>

                  {draftLines.length === 0 ? (
                    <div className="rounded-[10px] border border-dashed border-border p-5 text-center">
                      <p className="text-sm font-medium text-muted-foreground">
                        No ingredients yet. Add items to calculate recipe cost and profit.
                      </p>
                    </div>
                  ) : (
                    <>
                      {/* Desktop / Tablet hairline-ruled table */}
                      <div className="hidden sm:block">
                        <div className="grid grid-cols-[minmax(0,1fr)_104px_112px_96px_36px] items-center gap-3 border-b border-divider pb-2.5 text-xs font-medium text-muted-foreground">
                          <span>Item</span>
                          <span>How much?</span>
                          <span>Unit</span>
                          <span className="text-right">Cost</span>
                          <span aria-hidden="true" />
                        </div>

                        <div className="divide-y divide-divider">
                          {draftLines.map((row, idx) => {
                            const comp = state.items.find((it) => it.id === row.componentProductId);
                            const evalLine = evaluated.lines[idx];
                            const variants = comp?.variants ?? [];
                            const hasVariants = variants.length > 0;
                            const availableUnits = comp
                              ? unitsFor(comp.sellBy, state.unitConversions, comp.id, row.variantId)
                              : [normalizeUnit(row.unit)];
                            const showConversion =
                              evalLine &&
                              evalLine.convertedStockQty !== null &&
                              normalizeUnit(row.unit) !== evalLine.stockUnit;

                            return (
                              <div
                                key={row.id}
                                className={cn(
                                  "py-3",
                                  evalLine?.error && "-mx-2 rounded-[8px] bg-destructive/5 px-2",
                                )}
                              >
                                <div className="grid grid-cols-[minmax(0,1fr)_104px_112px_96px_36px] items-center gap-3">
                                  <div className="min-w-0 space-y-1.5">
                                    <select
                                      value={row.componentProductId}
                                      aria-label="Ingredient item"
                                      onChange={(e) =>
                                        updateDraftLine(row.id, {
                                          componentProductId: e.target.value,
                                        })
                                      }
                                      className="h-9 w-full cursor-pointer rounded-[8px] border border-transparent bg-transparent px-1.5 text-sm font-medium text-foreground transition hover:border-border hover:bg-muted/30 focus:border-primary focus:bg-card focus:outline-none"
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

                                    {hasVariants && (
                                      <select
                                        value={row.variantId ?? ""}
                                        aria-label="Ingredient variant"
                                        onChange={(e) =>
                                          updateDraftLine(row.id, {
                                            variantId: e.target.value || null,
                                          })
                                        }
                                        className="h-8 w-full max-w-[260px] cursor-pointer rounded-[8px] border border-border bg-card px-2.5 text-xs font-medium text-foreground focus:border-primary focus:outline-none"
                                      >
                                        <option value="">Choose variant (required)...</option>
                                        {variants.map((v) => (
                                          <option key={v.id} value={v.id}>
                                            {v.name} ({v.stock} left ·{" "}
                                            {formatPhp(v.cost || comp?.cost || 0)})
                                          </option>
                                        ))}
                                      </select>
                                    )}
                                  </div>

                                  <input
                                    type="number"
                                    min="0"
                                    step="any"
                                    aria-label="Ingredient quantity"
                                    value={row.qty === 0 ? "" : row.qty}
                                    onChange={(e) =>
                                      updateDraftLine(row.id, {
                                        qty: Number(e.target.value) || 0,
                                      })
                                    }
                                    className="h-9 w-full rounded-[8px] border border-border bg-card px-3 text-sm font-semibold tabular-nums text-foreground focus:border-primary focus:outline-none"
                                  />

                                  <select
                                    value={normalizeUnit(row.unit)}
                                    aria-label="Ingredient unit"
                                    onChange={(e) =>
                                      updateDraftLine(row.id, { unit: e.target.value })
                                    }
                                    className="h-9 w-full cursor-pointer rounded-[8px] border border-border bg-card px-2.5 text-sm font-medium text-foreground focus:border-primary focus:outline-none"
                                  >
                                    {availableUnits.map((u) => (
                                      <option key={u} value={u}>
                                        {u}
                                      </option>
                                    ))}
                                  </select>

                                  <div className="min-w-0 text-right tabular-nums">
                                    <span className="block text-sm font-semibold text-foreground">
                                      {formatPhp(evalLine?.lineCost ?? 0)}
                                    </span>
                                    {showConversion && evalLine && (
                                      <span className="block truncate text-[11px] text-muted-foreground">
                                        = {evalLine.effectiveStockQty} {evalLine.stockUnit}
                                      </span>
                                    )}
                                  </div>

                                  <button
                                    type="button"
                                    disabled={isReadOnly}
                                    title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                                    onClick={() => removeDraftLine(row.id)}
                                    aria-label="Remove item"
                                    className="grid size-9 cursor-pointer place-items-center rounded-[8px] text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive disabled:cursor-not-allowed disabled:opacity-50"
                                  >
                                    <Trash2 className="size-4" />
                                  </button>
                                </div>

                                {evalLine?.error && (
                                  <p className="mt-1.5 pl-1.5 text-xs font-semibold text-destructive">
                                    {evalLine.error}
                                  </p>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Mobile tap-to-expand hairline-ruled rows */}
                      <div className="divide-y divide-divider border-y border-divider sm:hidden">
                        {draftLines.map((row, idx) => {
                          const comp = state.items.find((it) => it.id === row.componentProductId);
                          const evalLine = evaluated.lines[idx];
                          const variants = comp?.variants ?? [];
                          const hasVariants = variants.length > 0;
                          const selectedVariant = hasVariants
                            ? variants.find((v) => v.id === row.variantId)
                            : undefined;
                          const availableUnits = comp
                            ? unitsFor(comp.sellBy, state.unitConversions, comp.id, row.variantId)
                            : [normalizeUnit(row.unit)];
                          const isExpanded =
                            Boolean(evalLine?.error) ||
                            expandedLineIds.includes(row.id) ||
                            !row.componentProductId;

                          return (
                            <div key={row.id} className={cn(evalLine?.error && "bg-destructive/5")}>
                              <button
                                type="button"
                                onClick={() => toggleLineExpanded(row.id)}
                                aria-expanded={isExpanded}
                                className="flex min-h-[50px] w-full cursor-pointer items-center justify-between gap-2.5 py-2.5 text-left"
                              >
                                <div className="min-w-0 flex-1">
                                  <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                                    <span className="truncate">{comp?.name || "Select item"}</span>
                                    {evalLine?.error && (
                                      <AlertTriangle className="size-3.5 shrink-0 text-destructive" />
                                    )}
                                  </span>
                                  <span className="mt-0.5 block truncate text-[11px] font-medium tabular-nums text-muted-foreground">
                                    {selectedVariant ? `${selectedVariant.name} · ` : ""}
                                    {row.qty > 0 ? row.qty : 0} {normalizeUnit(row.unit)}
                                    {evalLine?.convertedStockQty !== null &&
                                    evalLine &&
                                    normalizeUnit(row.unit) !== evalLine.stockUnit
                                      ? ` (= ${evalLine.effectiveStockQty} ${evalLine.stockUnit})`
                                      : ""}
                                  </span>
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5">
                                  <span className="text-sm font-semibold tabular-nums text-foreground">
                                    {formatPhp(evalLine?.lineCost ?? 0)}
                                  </span>
                                  <ChevronDown
                                    className={cn(
                                      "size-4 text-muted-foreground transition-transform",
                                      isExpanded && "rotate-180",
                                    )}
                                  />
                                </div>
                              </button>

                              {isExpanded && (
                                <div className="space-y-2.5 border-t border-divider/70 pb-3 pt-2.5">
                                  <div>
                                    <label className="block text-[11px] font-semibold leading-4 text-muted-foreground">
                                      Item
                                    </label>
                                    <select
                                      value={row.componentProductId}
                                      onChange={(e) =>
                                        updateDraftLine(row.id, {
                                          componentProductId: e.target.value,
                                        })
                                      }
                                      className="mt-1 h-10 w-full rounded-[8px] border border-border bg-card px-3 text-sm font-medium text-foreground focus:border-primary focus:outline-none"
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
                                      <label className="block text-[11px] font-semibold leading-4 text-muted-foreground">
                                        Variant (required)
                                      </label>
                                      <select
                                        value={row.variantId ?? ""}
                                        onChange={(e) =>
                                          updateDraftLine(row.id, {
                                            variantId: e.target.value || null,
                                          })
                                        }
                                        className="mt-1 h-10 w-full rounded-[8px] border border-border bg-card px-3 text-sm font-medium text-foreground focus:border-primary focus:outline-none"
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

                                  <div className="grid grid-cols-2 gap-2.5">
                                    <div>
                                      <label className="block text-[11px] font-semibold leading-4 text-muted-foreground">
                                        How much?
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
                                        className="mt-1 h-10 w-full rounded-[8px] border border-border bg-card px-3 text-sm font-semibold tabular-nums text-foreground focus:border-primary focus:outline-none"
                                      />
                                    </div>
                                    <div>
                                      <label className="block text-[11px] font-semibold leading-4 text-muted-foreground">
                                        Unit
                                      </label>
                                      <select
                                        value={normalizeUnit(row.unit)}
                                        onChange={(e) =>
                                          updateDraftLine(row.id, { unit: e.target.value })
                                        }
                                        className="mt-1 h-10 w-full rounded-[8px] border border-border bg-card px-2.5 text-sm font-medium text-foreground focus:border-primary focus:outline-none"
                                      >
                                        {availableUnits.map((u) => (
                                          <option key={u} value={u}>
                                            {u}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                  </div>

                                  <div className="flex items-center justify-between gap-2 pt-1">
                                    <span className="min-w-0 truncate text-xs tabular-nums text-muted-foreground">
                                      {evalLine?.convertedStockQty !== null && evalLine
                                        ? `= ${evalLine.effectiveStockQty} ${evalLine.stockUnit}`
                                        : "Unit conversion required"}
                                    </span>
                                    <button
                                      type="button"
                                      disabled={isReadOnly}
                                      title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                                      onClick={() => removeDraftLine(row.id)}
                                      className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-[8px] px-2.5 text-xs font-semibold text-destructive hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-50"
                                    >
                                      <Trash2 className="size-3.5" />
                                      <span>Remove</span>
                                    </button>
                                  </div>

                                  {evalLine?.error && (
                                    <p className="text-xs font-semibold text-destructive">
                                      {evalLine.error}
                                    </p>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}

                  {/* Inline + Add an item trigger */}
                  <div>
                    <button
                      type="button"
                      onClick={addDraftLine}
                      disabled={isReadOnly || state.items.length < 2}
                      title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                      className="inline-flex cursor-pointer items-center gap-1.5 py-1 text-sm font-semibold text-primary transition hover:underline disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Plus className="size-4 stroke-[2.2]" />
                      <span>Add an item</span>
                    </button>
                  </div>

                  {/* 3 Equal Cost / Price / Profit Summary Cards */}
                  <div className="grid grid-cols-2 gap-2.5 pt-1 sm:grid-cols-3 sm:gap-3.5">
                    <div className="min-w-0 rounded-[10px] border border-border bg-card p-3.5 sm:p-4">
                      <span className="block text-xs font-medium text-muted-foreground">
                        Total Cost
                      </span>
                      <span className="mt-1 block truncate font-display text-lg font-extrabold tabular-nums text-foreground sm:text-xl">
                        {formatPhp(evaluated.totalCost)}
                      </span>
                    </div>

                    <div className="min-w-0 rounded-[10px] border border-border bg-card p-3.5 sm:p-4">
                      <span className="block text-xs font-medium text-muted-foreground">
                        Selling Price
                      </span>
                      <span className="mt-1 block truncate font-display text-lg font-extrabold tabular-nums text-foreground sm:text-xl">
                        {formatPhp(evaluated.sellingPrice)}
                      </span>
                    </div>

                    <div className="col-span-2 min-w-0 rounded-[10px] border border-border bg-card p-3.5 sm:col-span-1 sm:p-4">
                      <span className="block text-xs font-medium text-muted-foreground">
                        Your Profit
                      </span>
                      <div className="mt-1 flex flex-wrap items-baseline gap-1.5 tabular-nums">
                        <span
                          className={cn(
                            "font-display text-lg font-extrabold sm:text-xl",
                            evaluated.grossProfit < 0 ? "text-destructive" : "text-success",
                          )}
                        >
                          {formatPhp(evaluated.grossProfit)}
                        </span>
                        <span className="text-xs font-medium text-muted-foreground sm:text-sm">
                          ({evaluated.marginPercent}%)
                        </span>
                      </div>
                    </div>
                  </div>

                  {evaluated.isLossMaking && !evaluated.hasErrors && (
                    <div className="flex items-center gap-2 rounded-[10px] bg-warning/15 px-3.5 py-2.5 text-xs font-semibold text-warning">
                      <AlertTriangle className="size-4 shrink-0" />
                      <span>
                        Total cost ({formatPhp(evaluated.totalCost)}) exceeds selling price (
                        {formatPhp(evaluated.sellingPrice)}).
                      </span>
                    </div>
                  )}

                  {/* Footer: Delete recipe | Save Recipe */}
                  <div
                    className={cn(
                      "flex flex-col-reverse gap-2.5 border-t border-divider pt-4 sm:flex-row sm:items-center",
                      savedRecipe ? "sm:justify-between" : "sm:justify-end",
                    )}
                  >
                    {savedRecipe && !confirmClear && (
                      <button
                        type="button"
                        onClick={() => setConfirmClear(true)}
                        disabled={isReadOnly || saving}
                        title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                        className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] px-2 text-sm font-semibold text-destructive transition hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:justify-start"
                      >
                        <Trash2 className="size-4" />
                        <span>Delete recipe</span>
                      </button>
                    )}

                    {savedRecipe && confirmClear && (
                      <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                        <button
                          type="button"
                          onClick={handleClearRecipe}
                          disabled={isReadOnly || saving}
                          className="inline-flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-[8px] bg-destructive px-3.5 text-xs font-bold text-destructive-foreground disabled:opacity-50"
                        >
                          Confirm delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClear(false)}
                          disabled={saving}
                          className="inline-flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-[8px] border border-border px-3.5 text-xs font-semibold text-foreground"
                        >
                          Cancel
                        </button>
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={
                        isReadOnly ||
                        saving ||
                        evaluated.hasErrors ||
                        (draftLines.length === 0 && !savedRecipe)
                      }
                      title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                      onClick={handleSaveRecipe}
                      className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] bg-primary px-5 text-sm font-bold text-primary-foreground shadow-xs transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                    >
                      <Check className="size-4 stroke-[2.5]" />
                      <span>{saving ? "Saving..." : "Save Recipe"}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 2: 2. Make a Batch */}
              {activeTab === "batch" && hasBatchLines && (
                <div className="space-y-4 p-4 sm:p-6">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-base font-extrabold text-foreground">
                      2. Make a Batch
                    </h3>
                    <span
                      className={cn(
                        "text-xs font-semibold",
                        consumptionMode === "on_production"
                          ? "text-primary"
                          : "text-muted-foreground",
                      )}
                    >
                      {consumptionMode === "on_production" ? "Batch active" : "Optional prep"}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 items-end gap-2.5 sm:grid-cols-[180px_minmax(0,1fr)] sm:gap-3.5">
                    <div>
                      <label className="block text-xs font-medium leading-4 text-muted-foreground">
                        Qty ({selectedItem.sellBy})
                      </label>
                      <input
                        type="number"
                        min="0.01"
                        step="any"
                        value={batchQtyInput}
                        onChange={(e) => setBatchQtyInput(e.target.value)}
                        className="mt-1.5 h-10 w-full rounded-[8px] border border-border bg-card px-3 text-sm font-bold tabular-nums text-foreground focus:border-primary focus:outline-none"
                      />
                    </div>

                    <div className="flex h-10 min-w-0 items-center justify-between gap-2 rounded-[8px] border border-border bg-muted/35 px-3 text-xs tabular-nums sm:px-3.5">
                      <span className="truncate font-medium text-muted-foreground">
                        <span className="sm:hidden">Est. cost</span>
                        <span className="hidden sm:inline">Estimated batch cost</span>
                      </span>
                      <span className="shrink-0 font-display text-sm font-extrabold text-foreground">
                        {formatPhp(batchPreview.totalBatchCost)}
                      </span>
                    </div>
                  </div>

                  {batchPreview.rows.length > 0 && (
                    <>
                      {/* Mobile aligned 3-column summary ledger */}
                      <div className="divide-y divide-divider rounded-[10px] border border-border sm:hidden">
                        {batchPreview.rows.map((r) => (
                          <div
                            key={r.id}
                            className="space-y-1.5 px-3.5 py-2.5 text-xs tabular-nums"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="min-w-0 truncate font-semibold text-foreground">
                                {r.componentName}
                                {r.variantName ? ` (${r.variantName})` : ""}
                              </span>
                              {r.shortageQty > 0 ? (
                                <span className="shrink-0 whitespace-nowrap font-bold text-destructive">
                                  Short {r.shortageQty} {r.stockUnit}
                                </span>
                              ) : (
                                <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-semibold text-success">
                                  <CheckCircle2 className="size-3.5" /> Ready
                                </span>
                              )}
                            </div>
                            <div className="grid grid-cols-3 gap-2 text-[11px]">
                              <div className="min-w-0">
                                <span className="block text-muted-foreground">Per unit</span>
                                <span className="block truncate font-medium text-foreground">
                                  {r.perUnitQty} {r.stockUnit}
                                </span>
                              </div>
                              <div className="min-w-0 text-center">
                                <span className="block text-muted-foreground">Required</span>
                                <span className="block truncate font-semibold text-foreground">
                                  {r.requiredQty} {r.stockUnit}
                                </span>
                              </div>
                              <div className="min-w-0 text-right">
                                <span className="block text-muted-foreground">On hand</span>
                                <span className="block truncate font-medium text-foreground">
                                  {r.availableQty} {r.stockUnit}
                                </span>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>

                      {/* Desktop / Tablet hairline-ruled 5-column table */}
                      <div className="hidden overflow-x-auto sm:block">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-divider text-xs font-medium text-muted-foreground">
                            <tr>
                              <th className="py-2.5 pr-3 font-medium">Component</th>
                              <th className="whitespace-nowrap px-3 py-2.5 text-right font-medium">
                                Per unit
                              </th>
                              <th className="whitespace-nowrap px-3 py-2.5 text-right font-medium">
                                Required
                              </th>
                              <th className="whitespace-nowrap px-3 py-2.5 text-right font-medium">
                                On hand
                              </th>
                              <th className="whitespace-nowrap py-2.5 pl-3 text-right font-medium">
                                Status
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-divider tabular-nums">
                            {batchPreview.rows.map((r) => (
                              <tr key={r.id}>
                                <td className="py-3 pr-3 text-sm font-medium text-foreground">
                                  {r.componentName}
                                  {r.variantName ? ` (${r.variantName})` : ""}
                                </td>
                                <td className="whitespace-nowrap px-3 py-3 text-right text-muted-foreground">
                                  {r.perUnitQty} {r.stockUnit}
                                </td>
                                <td className="whitespace-nowrap px-3 py-3 text-right font-semibold text-foreground">
                                  {r.requiredQty} {r.stockUnit}
                                </td>
                                <td className="whitespace-nowrap px-3 py-3 text-right text-muted-foreground">
                                  {r.availableQty} {r.stockUnit}
                                </td>
                                <td className="whitespace-nowrap py-3 pl-3 text-right">
                                  {r.shortageQty > 0 ? (
                                    <span className="font-semibold text-destructive">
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
                    </>
                  )}

                  <div className="flex flex-col gap-2.5 border-t border-divider pt-4 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                    <span className="min-w-0 flex-1 text-xs font-medium text-muted-foreground">
                      {hasUnsavedChanges
                        ? "Save recipe changes first before making a batch."
                        : batchPreview.hasShortage
                          ? "Restock missing items before running batch production."
                          : `Adds ${numericBatchQty} ${selectedItem.sellBy} to ${selectedItem.name} and deducts components.`}
                    </span>
                    <button
                      type="button"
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
                      className="inline-flex h-10 w-full shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] bg-primary px-5 text-sm font-bold text-primary-foreground shadow-xs transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                    >
                      <Check className="size-4 stroke-[2.5]" />
                      <span>{producing ? "Producing..." : "Produce batch"}</span>
                    </button>
                  </div>
                </div>
              )}
            </GroupCard>
          </div>
        )}
      </div>

      {/* Mobile / Tablet Recipe Switcher Bottom Sheet */}
      <Sheet open={switcherOpen} onOpenChange={setSwitcherOpen}>
        <SheetContent side="bottom" className="flex flex-col gap-3">
          <SheetHeader className="flex-row items-center justify-between gap-2 space-y-0 pr-10">
            <SheetTitle className="font-display text-base font-extrabold">
              My Recipes ({myRecipesCount})
            </SheetTitle>
            <button
              type="button"
              disabled={isReadOnly}
              title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              onClick={() => {
                setSwitcherOpen(false);
                setPickerOpen(true);
              }}
              className="whitespace-nowrap text-xs font-bold text-primary hover:underline disabled:cursor-not-allowed disabled:opacity-50"
            >
              + New Recipe
            </button>
          </SheetHeader>

          <SearchField
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search products..."
          />

          <div className="max-h-[50dvh] divide-y divide-divider overflow-y-auto rounded-[10px] border border-border">
            {selectedItem && !savedRecipe && (
              <button
                type="button"
                onClick={() => {
                  selectProduct(selectedItem.id);
                  setSwitcherOpen(false);
                }}
                className="flex w-full items-center justify-between gap-2 bg-secondary/70 px-3.5 py-3 text-left"
              >
                <div className="min-w-0">
                  <span className="block truncate text-sm font-bold text-foreground">
                    {selectedItem.name}
                  </span>
                  <span className="mt-0.5 block text-xs tabular-nums text-muted-foreground">
                    {draftLines.length} {draftLines.length === 1 ? "item" : "items"} · Cost{" "}
                    {formatPhp(evaluated?.totalCost ?? 0)}
                  </span>
                </div>
                <span className="shrink-0 text-xs font-semibold text-primary">Draft</span>
              </button>
            )}

            {filteredRecipes.length === 0 ? (
              <div className="p-5 text-center">
                <span className="block text-sm font-semibold text-foreground">
                  No matching recipes
                </span>
                <div className="mt-3">
                  <PrimaryButton
                    variant="soft"
                    inline
                    disabled={isReadOnly}
                    title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                    onClick={() => {
                      setSwitcherOpen(false);
                      setPickerOpen(true);
                    }}
                  >
                    New Recipe
                  </PrimaryButton>
                </div>
              </div>
            ) : (
              filteredRecipes.map((rec) => {
                const active = rec.productId === selectedProductId;
                const recCost = roundMoney2(
                  typeof rec.totalCost === "number"
                    ? rec.totalCost
                    : rec.ingredients.reduce((sum, ing) => sum + (Number(ing.cost) || 0), 0),
                );
                return (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => {
                      selectProduct(rec.productId);
                      setSwitcherOpen(false);
                    }}
                    className={cn(
                      "flex min-h-[54px] w-full cursor-pointer flex-col justify-center gap-0.5 px-3.5 py-2.5 text-left transition",
                      active ? "bg-secondary/70" : "hover:bg-muted/50",
                    )}
                  >
                    <span className="truncate text-sm font-bold text-foreground">{rec.name}</span>
                    <span className="text-xs font-medium tabular-nums text-muted-foreground">
                      {rec.ingredients.length} {rec.ingredients.length === 1 ? "item" : "items"} ·
                      Cost {formatPhp(recCost)}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </SheetContent>
      </Sheet>

      {/* Pick Product / New Recipe Dialog */}
      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-lg font-extrabold">
              Choose product for recipe
            </DialogTitle>
          </DialogHeader>

          <SearchField
            value={pickerSearch}
            onChange={setPickerSearch}
            placeholder="Search products..."
          />

          <div className="max-h-72 divide-y divide-divider overflow-y-auto rounded-[10px] border border-border">
            {pickerItems.length === 0 ? (
              <div className="p-5 text-center text-sm text-muted-foreground">
                No matching products found.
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
                      {hasBom ? "Edit recipe" : "New"}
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

import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate, useParams } from "@tanstack/react-router";
import { AlertCircle, ChefHat, Plus, ScanBarcode, Trash2, X } from "lucide-react";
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
import { InlineBarcodeAssistant } from "@/components/barcode-preview";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { Switch } from "@/components/ui/switch";
import { computeReversibleSerialSyncs, computeSerializedStockDrift } from "@/lib/serials";
import { extractErrorMessage } from "@/lib/setup-helpers";
import { useShopStore } from "@/lib/shop-store";
import { useWorkspaceWriteAccess } from "@/lib/subscription-guard";

export const Route = createFileRoute("/_authenticated/_shell/products_/$productId")({
  component: ItemDetailPage,
});

function ItemDetailPage() {
  const { productId } = useParams({ from: "/_authenticated/_shell/products_/$productId" });
  const navigate = useNavigate();
  const {
    state,
    loading,
    updateItem,
    deleteItem,
    addOptionToItem,
    removeOptionChoice,
    removeOptionGroupFromItem,
    reconcileSerializedStock,
    restoreSerialSyncStock,
    formatPhp,
  } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const readOnlyTitle = isReadOnly ? "Renew in Billing to edit or delete items" : undefined;
  const item = state.items.find((i) => i.id === productId);

  const [name, setName] = useState("");
  const [price, setPrice] = useState("0");
  const [cost, setCost] = useState("0");
  const [stock, setStock] = useState("0");
  const [lowAlert, setLowAlert] = useState("5");
  const [barcode, setBarcode] = useState("");
  const [unitSelection, setUnitSelection] = useState("pc");
  const [customUnit, setCustomUnit] = useState("");
  const [trackSerials, setTrackSerials] = useState(false);
  const [newOptionName, setNewOptionName] = useState("");
  const [newOptionDelta, setNewOptionDelta] = useState("0");
  const [saving, setSaving] = useState(false);
  const [syncingSerialStock, setSyncingSerialStock] = useState(false);
  const [restoringSerialStock, setRestoringSerialStock] = useState(false);
  const [adjustRestoreOpen, setAdjustRestoreOpen] = useState(false);
  const [adjustRestoreQty, setAdjustRestoreQty] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);

  const unitOptions = useMemo(() => {
    const source =
      state.units.length > 0
        ? state.units.map((u) => ({ code: u.short, label: `${u.name} (${u.short})` }))
        : [
            { code: "pc", label: "Piece (pc)" },
            { code: "serving", label: "Serving (serving)" },
            { code: "kg", label: "Kilogram (kg)" },
            { code: "g", label: "Gram (g)" },
            { code: "L", label: "Liter (L)" },
            { code: "mL", label: "Milliliter (mL)" },
            { code: "pack", label: "Pack (pack)" },
            { code: "box", label: "Box (box)" },
          ];
    const seen = new Set<string>();
    return source.filter((u) => {
      const key = u.code.trim().toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [state.units]);

  const itemSerials = useMemo(
    () => (item ? state.serials.filter((s) => s.productId === item.id) : []),
    [item, state.serials],
  );
  const inStockSerialCount = useMemo(
    () => itemSerials.filter((s) => s.status === "in_stock").length,
    [itemSerials],
  );
  const soldSerialCount = useMemo(
    () => itemSerials.filter((s) => s.status === "sold").length,
    [itemSerials],
  );
  const serialDrift = useMemo(() => {
    if (!item) return null;
    return (
      computeSerializedStockDrift({
        items: [item],
        serials: state.serials,
        movements: state.stockMovements,
        activeWarehouseId: state.activeWarehouseId,
      })[0] ?? null
    );
  }, [item, state.serials, state.stockMovements, state.activeWarehouseId]);
  const reversibleSerialSync = useMemo(() => {
    if (!item) return null;
    return (
      computeReversibleSerialSyncs({
        items: [item],
        serials: state.serials,
        movements: state.stockMovements,
        activeWarehouseId: state.activeWarehouseId,
      })[0] ?? null
    );
  }, [item, state.serials, state.stockMovements, state.activeWarehouseId]);

  useEffect(() => {
    if (!item) return;
    setName(item.name);
    setPrice(String(item.price));
    setCost(String(item.cost));
    setStock(String(item.stock));
    setLowAlert(String(item.lowStockAlert));
    setBarcode(item.barcode ?? "");
    setTrackSerials(Boolean(item.trackSerials));
    const existingUnit = (item.sellBy || "pc").trim();
    const matched = unitOptions.find((u) => u.code.toLowerCase() === existingUnit.toLowerCase());
    if (matched) {
      setUnitSelection(matched.code);
      setCustomUnit("");
    } else {
      setUnitSelection("__custom__");
      setCustomUnit(existingUnit);
    }
  }, [item, unitOptions]);

  if (loading) {
    return <ShopLoadingState label="Loading item..." />;
  }

  if (!item) {
    return (
      <PageStage size="narrow">
        <BackHeader title="Item not found" backTo="/stock" />
        <GroupCard className="p-6 text-center">
          <span className="block text-sm text-muted-foreground">
            This item was removed or does not exist.
          </span>
        </GroupCard>
      </PageStage>
    );
  }

  const numPrice = Number(price) || 0;
  const numCost = Number(cost) || 0;
  const margin = Math.max(0, numPrice - numCost);
  const recipe = state.recipes.find((r) => r.productId === item.id) ?? null;
  const recipeCost = recipe
    ? (recipe.totalCost ??
      recipe.ingredients.reduce((sum, ing) => sum + (Number(ing.cost) || 0), 0))
    : 0;
  const recipeMode = recipe?.consumptionMode ?? item.consumptionMode ?? "on_sale";

  const resolvedUnit =
    (unitSelection === "__custom__" ? customUnit.trim() : unitSelection.trim()) ||
    item.sellBy ||
    "pc";

  async function saveItem() {
    if (!item || isReadOnly) return;
    setSaving(true);
    setSaveError(null);
    try {
      await updateItem(item.id, {
        name: name.trim() || item.name,
        price: numPrice,
        cost: numCost,
        stock: Math.max(0, Number(stock) || 0),
        lowStockAlert: Math.max(0, Number(lowAlert) || 0),
        barcode: barcode.trim(),
        sellBy: resolvedUnit,
        trackSerials,
      });
      toast.success("Item saved!");
      navigate({ to: "/stock" });
    } catch (err) {
      const msg = extractErrorMessage(err, "Could not update item.");
      setSaveError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  async function addChoice() {
    if (!item || !newOptionName.trim() || isReadOnly) return;
    const delta = Number(newOptionDelta) || 0;
    try {
      await addOptionToItem(item.id, "Sizes & options", newOptionName.trim(), delta);
      setNewOptionName("");
      setNewOptionDelta("0");
      toast.success("Option added");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add option.");
    }
  }

  async function deleteChoice(groupId: string, choiceId: string, label: string) {
    if (!item || isReadOnly) return;
    try {
      await removeOptionChoice(item.id, groupId, choiceId);
      toast.success(`Removed "${label}"`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not remove option.");
    }
  }

  async function deleteGroup(groupId: string, groupName: string) {
    if (!item || isReadOnly) return;
    try {
      await removeOptionGroupFromItem(item.id, groupId);
      toast.success(`Removed "${groupName}"`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not remove option group.");
    }
  }

  async function removeItem() {
    if (!item || isReadOnly) return;
    setSaving(true);
    try {
      await deleteItem(item.id);
      toast.success(`${item.name} deleted`);
      navigate({ to: "/stock" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete item.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Item detail"
        backTo="/stock"
        right={
          item.stock === 0 ? (
            <StatusPill tone="red">Out</StatusPill>
          ) : item.stock <= item.lowStockAlert ? (
            <StatusPill tone="amber">{item.stock} left</StatusPill>
          ) : (
            <StatusPill tone="green">{item.stock} left</StatusPill>
          )
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="edit or delete this item" />

      {saveError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-[12px] border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 break-words">{saveError}</span>
        </div>
      )}

      <div className="grid gap-5 md:grid-cols-2 md:items-start">
        <GroupCard className="space-y-4 p-5">
          <div>
            <label className="text-xs font-semibold text-muted-foreground">Item name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-base font-semibold text-foreground focus:border-primary focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-muted-foreground">
                Selling price ({state.currency})
              </label>
              <input
                type="number"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-base font-bold tabular-nums text-foreground focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-muted-foreground">
                Cost ({state.currency})
              </label>
              <input
                type="number"
                value={cost}
                onChange={(e) => setCost(e.target.value)}
                className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-base font-bold tabular-nums text-foreground focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <div className="rounded-2xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
            You earn about {formatPhp(margin)} on each {resolvedUnit}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-muted-foreground">How many left</label>
              <input
                type="number"
                value={stock}
                onChange={(e) => setStock(e.target.value)}
                className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-base font-bold tabular-nums text-foreground focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-muted-foreground">Low stock alert</label>
              <input
                type="number"
                value={lowAlert}
                onChange={(e) => setLowAlert(e.target.value)}
                className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-base font-bold tabular-nums text-foreground focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="item-unit-select"
                className="text-xs font-semibold text-muted-foreground"
              >
                Unit
              </label>
              <select
                id="item-unit-select"
                value={unitSelection}
                onChange={(e) => setUnitSelection(e.target.value)}
                className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-3.5 text-sm font-semibold text-foreground focus:border-primary focus:outline-none"
              >
                {unitOptions.map((u) => (
                  <option key={u.code} value={u.code}>
                    {u.label}
                  </option>
                ))}
                <option value="__custom__">Custom unit...</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-muted-foreground">Barcode / SKU</label>
              <input
                type="text"
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                placeholder="Scan or enter barcode"
                className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 font-mono text-sm text-foreground focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <InlineBarcodeAssistant
            value={barcode}
            onChange={setBarcode}
            existingCodes={state.items
              .filter((other) => other.id !== item.id)
              .flatMap((other) => [other.barcode, other.sku ?? ""])}
            itemName={name.trim() || item.name}
            priceLabel={formatPhp(numPrice)}
            shopName={state.shopName || "Daraven"}
          />

          {unitSelection === "__custom__" && (
            <div>
              <label
                htmlFor="item-custom-unit"
                className="text-xs font-semibold text-muted-foreground"
              >
                Custom unit
              </label>
              <input
                id="item-custom-unit"
                type="text"
                value={customUnit}
                onChange={(e) => setCustomUnit(e.target.value)}
                placeholder="e.g. tray, bottle, sack"
                className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-sm font-semibold text-foreground focus:border-primary focus:outline-none"
              />
            </div>
          )}

          <div className="flex items-center justify-between gap-4 rounded-2xl border border-border bg-muted/35 px-4 py-3">
            <span className="min-w-0 text-sm font-semibold text-foreground">
              Track serial numbers
            </span>
            <Switch
              checked={trackSerials}
              onCheckedChange={setTrackSerials}
              disabled={isReadOnly}
              aria-label="Track serial numbers"
            />
          </div>
        </GroupCard>

        <div className="space-y-4">
          <GroupCard className="space-y-3 p-5">
            <h2 className="font-display text-lg font-bold text-foreground">Sizes and options</h2>

            {item.optionGroups?.map((grp) => (
              <div key={grp.id} className="space-y-2 rounded-2xl bg-muted/60 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="min-w-0 truncate text-sm font-bold text-foreground">{grp.name}</h3>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <StatusPill tone={grp.required ? "blue" : "slate"}>
                      {grp.required ? "Pick 1" : "Optional"}
                    </StatusPill>
                    <button
                      type="button"
                      disabled={isReadOnly}
                      title={readOnlyTitle}
                      onClick={() => deleteGroup(grp.id, grp.name)}
                      aria-label={`Delete ${grp.name}`}
                      className="grid size-7 cursor-pointer place-items-center rounded-lg text-muted-foreground transition hover:bg-destructive/12 hover:text-destructive disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {grp.choices.map((ch) => (
                    <span
                      key={ch.id}
                      className="inline-flex items-center gap-1.5 rounded-full bg-card py-1 pl-3 pr-1.5 text-xs font-semibold text-foreground ring-1 ring-border"
                    >
                      {ch.label}
                      {ch.priceDelta > 0 && (
                        <span className="text-primary dark:text-blue-300">
                          +{formatPhp(ch.priceDelta)}
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={isReadOnly}
                        title={readOnlyTitle}
                        onClick={() => deleteChoice(grp.id, ch.id, ch.label)}
                        aria-label={`Remove ${ch.label}`}
                        className="grid size-5 cursor-pointer place-items-center rounded-full text-muted-foreground transition hover:bg-destructive/12 hover:text-destructive disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <X className="size-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            ))}

            <div className="grid grid-cols-[minmax(0,1fr)_84px_auto] gap-2 pt-1">
              <input
                type="text"
                value={newOptionName}
                onChange={(e) => setNewOptionName(e.target.value)}
                placeholder="Option name"
                className="h-11 min-w-0 rounded-xl border border-border bg-input-bg px-3 text-sm text-foreground focus:border-primary focus:outline-none"
              />
              <input
                type="number"
                value={newOptionDelta}
                onChange={(e) => setNewOptionDelta(e.target.value)}
                placeholder="+0"
                className="h-11 min-w-0 rounded-xl border border-border bg-input-bg px-3 text-sm font-bold tabular-nums text-foreground focus:border-primary focus:outline-none"
              />
              <button
                type="button"
                disabled={isReadOnly}
                title={readOnlyTitle}
                onClick={addChoice}
                className="grid size-11 cursor-pointer place-items-center rounded-xl bg-secondary text-primary disabled:cursor-not-allowed disabled:opacity-50 dark:text-blue-300"
                aria-label="Add option"
              >
                <Plus className="size-5" />
              </button>
            </div>
          </GroupCard>

          <GroupCard className="space-y-3 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ChefHat className="size-4 text-primary" />
                <h2 className="font-display text-lg font-bold text-foreground">Recipe / BOM</h2>
              </div>
              {recipe && recipe.ingredients.length > 0 ? (
                <StatusPill tone={recipeMode === "on_production" ? "amber" : "blue"}>
                  {recipeMode === "on_production" ? "Batch production" : "On sale"}
                </StatusPill>
              ) : (
                <StatusPill tone="slate">Not set</StatusPill>
              )}
            </div>

            {recipe && recipe.ingredients.length > 0 ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between rounded-xl bg-muted/60 px-3.5 py-2.5 text-xs font-semibold tabular-nums">
                  <span className="text-muted-foreground">
                    {recipe.ingredients.length}{" "}
                    {recipe.ingredients.length === 1 ? "ingredient" : "ingredients"}
                  </span>
                  <span className="text-foreground">BOM cost: {formatPhp(recipeCost)}</span>
                </div>
                <div className="divide-y divide-divider rounded-xl border border-border">
                  {recipe.ingredients.map((ing) => (
                    <div
                      key={ing.id}
                      className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                    >
                      <span className="min-w-0 truncate font-semibold text-foreground">
                        {ing.name}
                        {ing.variantName ? ` (${ing.variantName})` : ""}
                      </span>
                      <span className="shrink-0 tabular-nums text-muted-foreground">
                        {ing.qty} · {formatPhp(ing.cost)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <span className="block text-sm text-muted-foreground">
                No ingredients configured yet. Add a BOM to track ingredient deductions and costing.
              </span>
            )}

            <Link
              to="/recipes"
              search={{ productId: item.id }}
              className="inline-flex h-11 w-full items-center justify-center rounded-full bg-secondary px-4 text-sm font-semibold text-primary hover:bg-accent dark:text-blue-300"
            >
              {recipe && recipe.ingredients.length > 0 ? "Edit BOM" : "Add recipe"}
            </Link>
          </GroupCard>

          {(trackSerials || itemSerials.length > 0) && (
            <GroupCard className="space-y-3 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ScanBarcode className="size-4 text-primary" />
                  <h2 className="font-display text-lg font-bold text-foreground">Serial numbers</h2>
                </div>
                <StatusPill tone={inStockSerialCount > 0 ? "green" : "slate"}>
                  {inStockSerialCount} in stock
                </StatusPill>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/60 px-3.5 py-2.5 text-xs font-semibold tabular-nums">
                <span className="text-muted-foreground">
                  Total tracked: {itemSerials.length}
                  {soldSerialCount > 0 ? ` · ${soldSerialCount} sold` : ""}
                </span>
                <span className="text-foreground">Stock: {item.stock}</span>
              </div>
              {reversibleSerialSync && (
                <div className="space-y-2.5 rounded-xl border border-primary/30 bg-secondary/50 px-3.5 py-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-foreground tabular-nums">
                      Earlier serial sync deducted {reversibleSerialSync.deductedQty} (stock:{" "}
                      {reversibleSerialSync.currentStock}).
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isReadOnly || restoringSerialStock}
                        onClick={async () => {
                          if (!item || isReadOnly) return;
                          setRestoringSerialStock(true);
                          try {
                            const res = await restoreSerialSyncStock({
                              productId: item.id,
                              targetStock: reversibleSerialSync.restoredTargetStock,
                            });
                            toast.success(`Restored stock to ${res.newStock}`);
                            setAdjustRestoreOpen(false);
                          } catch (err) {
                            toast.error(
                              err instanceof Error ? err.message : "Could not restore stock.",
                            );
                          } finally {
                            setRestoringSerialStock(false);
                          }
                        }}
                        className="cursor-pointer whitespace-nowrap rounded-[8px] bg-primary px-2.5 py-1 font-bold text-primary-foreground hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {restoringSerialStock
                          ? "Restoring..."
                          : `Restore to ${reversibleSerialSync.restoredTargetStock}`}
                      </button>
                      <button
                        type="button"
                        disabled={isReadOnly || restoringSerialStock}
                        onClick={() => {
                          setAdjustRestoreOpen((prev) => !prev);
                          setAdjustRestoreQty(String(reversibleSerialSync.restoredTargetStock));
                        }}
                        className="cursor-pointer whitespace-nowrap rounded-[8px] border border-border bg-card px-2.5 py-1 font-bold text-foreground hover:bg-muted/60 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Adjust
                      </button>
                    </div>
                  </div>
                  {adjustRestoreOpen && (
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        aria-label="Restored stock quantity"
                        value={adjustRestoreQty}
                        onChange={(e) => setAdjustRestoreQty(e.target.value)}
                        className="h-9 w-28 rounded-[8px] border border-border bg-card px-2.5 text-xs font-bold tabular-nums text-foreground focus:border-primary focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={isReadOnly || restoringSerialStock}
                        onClick={async () => {
                          if (!item || isReadOnly) return;
                          const parsed = Number(adjustRestoreQty);
                          if (!Number.isFinite(parsed) || parsed < 0) {
                            toast.error("Enter a valid stock quantity.");
                            return;
                          }
                          setRestoringSerialStock(true);
                          try {
                            const res = await restoreSerialSyncStock({
                              productId: item.id,
                              targetStock: parsed,
                            });
                            toast.success(`Updated stock to ${res.newStock}`);
                            setAdjustRestoreOpen(false);
                          } catch (err) {
                            toast.error(
                              err instanceof Error ? err.message : "Could not adjust stock.",
                            );
                          } finally {
                            setRestoringSerialStock(false);
                          }
                        }}
                        className="h-9 cursor-pointer whitespace-nowrap rounded-[8px] bg-primary px-3 text-xs font-bold text-primary-foreground hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Apply
                      </button>
                    </div>
                  )}
                </div>
              )}
              {item.trackStock !== false && serialDrift && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning/35 bg-warning/10 px-3.5 py-2.5 text-xs">
                  <span className="font-semibold text-foreground tabular-nums">
                    {serialDrift.delta > 0
                      ? `Stock (${serialDrift.stockQty}) is below in-stock serials (${serialDrift.inStockSerialCount}).`
                      : `${serialDrift.unDeductedSoldCount} un-deducted sold serial(s) (${serialDrift.stockQty} -> ${serialDrift.targetStock}).`}
                  </span>
                  <button
                    type="button"
                    disabled={isReadOnly || syncingSerialStock}
                    onClick={async () => {
                      if (!item || isReadOnly) return;
                      setSyncingSerialStock(true);
                      try {
                        await reconcileSerializedStock(item.id);
                        toast.success(`Updated stock to ${serialDrift.targetStock}`);
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : "Could not sync stock.");
                      } finally {
                        setSyncingSerialStock(false);
                      }
                    }}
                    className="cursor-pointer whitespace-nowrap rounded-[8px] border border-border bg-card px-2.5 py-1 font-bold text-foreground hover:bg-muted/60 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {syncingSerialStock
                      ? "Syncing..."
                      : `Update stock (${serialDrift.stockQty} -> ${serialDrift.targetStock})`}
                  </button>
                </div>
              )}
              <Link
                to="/serials"
                search={{ productId: item.id }}
                className="inline-flex h-11 w-full items-center justify-center rounded-full bg-secondary px-4 text-sm font-semibold text-primary hover:bg-accent dark:text-blue-300"
              >
                Manage serials
              </Link>
            </GroupCard>
          )}

          <ActionBar>
            <button
              type="button"
              disabled={saving || isReadOnly}
              title={readOnlyTitle}
              onClick={removeItem}
              className="inline-flex h-12 w-full cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-full bg-red-50 px-5 text-sm font-semibold text-destructive hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-red-500/15 dark:hover:bg-red-500/25 sm:w-auto"
            >
              <Trash2 className="size-4" /> Delete item
            </button>
            <PrimaryButton
              inline
              disabled={saving || isReadOnly}
              title={readOnlyTitle}
              onClick={saveItem}
            >
              {saving ? "Saving..." : "Save changes"}
            </PrimaryButton>
          </ActionBar>
        </div>
      </div>
    </PageStage>
  );
}

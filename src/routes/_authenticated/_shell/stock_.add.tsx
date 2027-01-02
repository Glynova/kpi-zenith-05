import { useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { FileSpreadsheet, Plus } from "lucide-react";
import { toast } from "sonner";

import { InlineBarcodeAssistant } from "@/components/barcode-preview";
import {
  BackHeader,
  GroupCard,
  PageStage,
  PrimaryButton,
  ShopLoadingState,
} from "@/components/shop-ui";
import { StockBulkImportDialog } from "@/components/stock-bulk-import-dialog";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { Switch } from "@/components/ui/switch";
import { extractErrorMessage } from "@/lib/setup-helpers";
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";

export const Route = createFileRoute("/_authenticated/_shell/stock_/add")({
  component: AddStockItemPage,
});

function AddStockItemPage() {
  const navigate = useNavigate();
  const { state, loading, createItem, formatPhp } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();

  const [bulkOpen, setBulkOpen] = useState(false);
  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [customCategory, setCustomCategory] = useState("");
  const [sellBy, setSellBy] = useState("pc");
  const [price, setPrice] = useState("");
  const [cost, setCost] = useState("");
  const [stock, setStock] = useState("0");
  const [lowStockAlert, setLowStockAlert] = useState("5");
  const [sku, setSku] = useState("");
  const [barcode, setBarcode] = useState("");
  const [trackSerials, setTrackSerials] = useState(false);
  const [isIngredientOnly, setIsIngredientOnly] = useState(false);
  const [sellOnline, setSellOnline] = useState(true);
  const [saving, setSaving] = useState(false);

  const unitOptions = useMemo(() => {
    const base =
      state.units.length > 0
        ? state.units.map((u) => ({ code: u.short, label: `${u.name} (${u.short})` }))
        : [
            { code: "pc", label: "Piece (pc)" },
            { code: "serving", label: "Serving (serving)" },
            { code: "pack", label: "Pack (pack)" },
            { code: "box", label: "Box (box)" },
            { code: "kg", label: "Kilogram (kg)" },
            { code: "g", label: "Gram (g)" },
            { code: "L", label: "Liter (L)" },
            { code: "mL", label: "Milliliter (mL)" },
          ];
    const seen = new Set<string>();
    return base.filter((u) => {
      const k = u.code.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [state.units]);

  const existingBarcodes = useMemo(
    () => state.items.map((i) => i.barcode).filter((b): b is string => Boolean(b)),
    [state.items],
  );

  if (loading) {
    return (
      <PageStage size="narrow">
        <BackHeader title="Add item" backTo="/stock" />
        <ShopLoadingState label="Preparing item form..." />
      </PageStage>
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    const trimmedName = name.trim();
    if (!trimmedName) {
      toast.error("Please enter an item name.");
      return;
    }

    const numPrice = Number(price || 0);
    const numCost = Number(cost || 0);
    const numStock = Number(stock || 0);
    const numAlert = Number(lowStockAlert || 0);

    if (numPrice < 0 || numCost < 0 || numStock < 0 || numAlert < 0) {
      toast.error("Prices and quantities cannot be negative.");
      return;
    }

    setSaving(true);
    try {
      const created = await createItem({
        name: trimmedName,
        categoryId: categoryId && categoryId !== "__custom__" ? categoryId : null,
        categoryName: categoryId === "__custom__" ? customCategory.trim() || undefined : undefined,
        sellBy: sellBy.trim() || "pc",
        price: numPrice,
        cost: numCost,
        stock: numStock,
        lowStockAlert: numAlert,
        sku: sku.trim() || undefined,
        barcode: barcode.trim() || undefined,
        trackSerials,
        isIngredientOnly,
        sellOnline: isIngredientOnly ? false : sellOnline,
      });
      toast.success(`Added ${trimmedName}`);
      if (created?.id) {
        await navigate({ to: "/products/$productId", params: { productId: created.id } });
      } else {
        await navigate({ to: "/stock" });
      }
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not add item."));
    } finally {
      setSaving(false);
    }
  }

  const parsedPrice = Number(price || 0);
  const priceLabel = parsedPrice > 0 ? formatPhp(parsedPrice) : undefined;

  return (
    <PageStage size="narrow">
      <BackHeader
        title="Add item"
        backTo="/stock"
        right={
          <button
            type="button"
            disabled={isReadOnly}
            onClick={() => setBulkOpen(true)}
            className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-[10px] border border-border bg-card px-3 text-xs font-bold text-foreground transition hover:bg-muted disabled:opacity-50"
          >
            <FileSpreadsheet className="size-4 text-primary" />
            Bulk import
          </button>
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="add catalog items" />

      <form onSubmit={handleSubmit} className="space-y-4">
        <GroupCard className="space-y-4 p-5">
          <div>
            <label className="text-xs font-semibold text-muted-foreground">Item name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Iced Caramel Latte"
              className="mt-1 h-12 w-full rounded-xl border border-border bg-input-bg px-3.5 text-[15px] text-foreground"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="text-xs font-semibold text-muted-foreground">Category</label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="mt-1 h-12 w-full rounded-xl border border-border bg-input-bg px-3 text-[15px] text-foreground"
              >
                <option value="">Uncategorized</option>
                {state.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
                <option value="__custom__">+ New category...</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-semibold text-muted-foreground">Unit</label>
              <select
                value={sellBy}
                onChange={(e) => setSellBy(e.target.value)}
                className="mt-1 h-12 w-full rounded-xl border border-border bg-input-bg px-3 text-[15px] text-foreground"
              >
                {unitOptions.map((u) => (
                  <option key={u.code} value={u.code}>
                    {u.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {categoryId === "__custom__" && (
            <div>
              <label className="text-xs font-semibold text-muted-foreground">
                New category name
              </label>
              <input
                type="text"
                value={customCategory}
                onChange={(e) => setCustomCategory(e.target.value)}
                placeholder="e.g. Beverages"
                className="mt-1 h-12 w-full rounded-xl border border-border bg-input-bg px-3.5 text-[15px] text-foreground"
              />
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="text-xs font-semibold text-muted-foreground">
                Selling price ({state.currency || "₱"})
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="0.00"
                className="mt-1 h-12 w-full rounded-xl border border-border bg-input-bg px-3.5 text-[15px] tabular-nums text-foreground"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-muted-foreground">
                Cost ({state.currency || "₱"})
              </label>
              <input
                type="number"
                step="any"
                min="0"
                value={cost}
                onChange={(e) => setCost(e.target.value)}
                placeholder="0.00"
                className="mt-1 h-12 w-full rounded-xl border border-border bg-input-bg px-3.5 text-[15px] tabular-nums text-foreground"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="text-xs font-semibold text-muted-foreground">Opening stock</label>
              <input
                type="number"
                step="any"
                min="0"
                value={stock}
                onChange={(e) => setStock(e.target.value)}
                className="mt-1 h-12 w-full rounded-xl border border-border bg-input-bg px-3.5 text-[15px] tabular-nums text-foreground"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-muted-foreground">Low stock alert</label>
              <input
                type="number"
                step="any"
                min="0"
                value={lowStockAlert}
                onChange={(e) => setLowStockAlert(e.target.value)}
                className="mt-1 h-12 w-full rounded-xl border border-border bg-input-bg px-3.5 text-[15px] tabular-nums text-foreground"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="text-xs font-semibold text-muted-foreground">SKU (optional)</label>
              <input
                type="text"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="Auto-generated if blank"
                className="mt-1 h-12 w-full rounded-xl border border-border bg-input-bg px-3.5 text-[15px] text-foreground"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-muted-foreground">
                Barcode (optional)
              </label>
              <input
                type="text"
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                placeholder="Scan or enter barcode"
                className="mt-1 h-12 w-full rounded-xl border border-border bg-input-bg px-3.5 text-[15px] text-foreground"
              />
            </div>
          </div>

          <InlineBarcodeAssistant
            value={barcode}
            onChange={setBarcode}
            itemName={name}
            priceLabel={priceLabel}
            shopName={state.shopName}
            existingCodes={existingBarcodes}
          />
        </GroupCard>

        <GroupCard className="divide-y divide-divider px-5 py-1">
          <div className="flex items-center justify-between gap-4 py-3.5">
            <div>
              <p className="text-sm font-bold text-foreground">Track serial numbers</p>
              <p className="text-xs text-muted-foreground">
                Require individual serial IDs on stock in and sales
              </p>
            </div>
            <Switch checked={trackSerials} onCheckedChange={setTrackSerials} />
          </div>
          <div className="flex items-center justify-between gap-4 py-3.5">
            <div>
              <p className="text-sm font-bold text-foreground">Ingredient / supply only</p>
              <p className="text-xs text-muted-foreground">
                Hide from POS register and use in recipes
              </p>
            </div>
            <Switch checked={isIngredientOnly} onCheckedChange={setIsIngredientOnly} />
          </div>
          {!isIngredientOnly && (
            <div className="flex items-center justify-between gap-4 py-3.5">
              <div>
                <p className="text-sm font-bold text-foreground">Available in online store</p>
                <p className="text-xs text-muted-foreground">
                  Show item on your connected storefront catalog
                </p>
              </div>
              <Switch checked={sellOnline} onCheckedChange={setSellOnline} />
            </div>
          )}
        </GroupCard>

        <PrimaryButton
          type="submit"
          disabled={isReadOnly || saving}
          title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
        >
          <Plus className="size-4" />
          {saving ? "Saving item..." : "Save item"}
        </PrimaryButton>
      </form>

      <StockBulkImportDialog open={bulkOpen} onOpenChange={setBulkOpen} />
    </PageStage>
  );
}

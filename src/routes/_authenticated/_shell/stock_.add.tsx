import { useMemo, useRef, useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Camera, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { db, type Row } from "@/lib/db";
import { hasConfiguredSupabaseEnv } from "@/lib/env";
import { supabase } from "@/integrations/supabase/client";
import { useBusiness } from "@/lib/business-context";
import { resolvePackCountryCode } from "@/lib/locale-catalog";
import { extractErrorMessage } from "@/lib/setup-helpers";
import { resolveConcreteWarehouseId, useShopStore } from "@/lib/shop-store";
import {
  assertActiveBusinessSubscription,
  useWorkspaceWriteAccess,
} from "@/lib/subscription-guard";
import { InlineBarcodeAssistant } from "@/components/barcode-preview";
import { useImageSrc } from "@/components/image-upload";
import { ActionBar, BackHeader, GroupCard, PageStage, PrimaryButton } from "@/components/shop-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/stock_/add")({
  head: () => ({
    meta: [
      { title: "Add item — Daraven" },
      {
        name: "description",
        content: "Add a new item, price, opening stock, and low-stock alert.",
      },
      { property: "og:title", content: "Add item — Daraven" },
      {
        property: "og:description",
        content: "Add a new item, price, opening stock, and low-stock alert.",
      },
    ],
  }),
  component: AddItemPage,
});

const BUCKET = "product-images";
const ACCEPTED_IMAGE_TYPES = ["image/png", "image/jpeg", "image/jpg", "image/webp"];
const DEFAULT_LOW_STOCK_THRESHOLD = 5;

function currencySymbolFor(code: string) {
  try {
    const part = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
    })
      .formatToParts(0)
      .find((p) => p.type === "currency");
    return part?.value ?? code;
  } catch {
    return code;
  }
}

function AddItemPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { businessId, currency, canWrite: roleCanWrite } = useBusiness();
  const { isReadOnly: subReadOnly } = useWorkspaceWriteAccess();
  const canWrite = roleCanWrite && !subReadOnly;
  const { state, refresh, createItem } = useShopStore();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [imagePath, setImagePath] = useState<string | null>(null);
  const [imageName, setImageName] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);

  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [quantity, setQuantity] = useState("");
  const [barcode, setBarcode] = useState("");
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [warnLow, setWarnLow] = useState(true);
  const [trackSerials, setTrackSerials] = useState(false);

  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);

  const imagePreview = useImageSrc(imagePath);
  const symbol = useMemo(() => currencySymbolFor(currency), [currency]);
  const existingBarcodePool = useMemo(
    () =>
      state.items
        .flatMap((it) => [it.barcode, it.sku ?? ""])
        .map((c) => c.trim())
        .filter(Boolean),
    [state.items],
  );

  const categoriesQuery = useQuery({
    queryKey: ["stock-add-categories", businessId],
    enabled: !!businessId && hasConfiguredSupabaseEnv(),
    queryFn: async () => {
      const { data, error } = await db
        .from("categories")
        .select("id,name")
        .eq("business_id", businessId)
        .order("name");
      if (error) throw error;
      return (data ?? []) as Row[];
    },
  });

  const categories = hasConfiguredSupabaseEnv()
    ? (categoriesQuery.data ?? [])
    : state.categories.map((c) => ({ id: c.id, name: c.name }) as Row);

  async function handleFilePick(file?: File | null) {
    if (!file) return;
    if (!canWrite) {
      toast.error(
        subReadOnly ? "Renew in Billing to upload photos" : "Your role has view-only access",
      );
      return;
    }
    if (!businessId) {
      toast.error("Select a shop first");
      return;
    }
    if (!ACCEPTED_IMAGE_TYPES.includes(file.type.toLowerCase())) {
      toast.error("Please choose a PNG, JPG, or WEBP image");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Image must be smaller than 10MB");
      return;
    }
    setUploading(true);
    try {
      const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
      const path = `${businessId}/${crypto.randomUUID()}.${ext}`;
      const { error } = await supabase.storage.from(BUCKET).upload(path, file, {
        cacheControl: "3600",
        upsert: false,
        contentType: file.type,
      });
      if (error) throw error;
      setImagePath(path);
      setImageName(file.name);
      toast.success("Photo added");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  const createCategory = useMutation({
    mutationFn: async (catName: string) => {
      if (!businessId) throw new Error("Select a shop first");
      await assertActiveBusinessSubscription(businessId);
      const { data, error } = await db
        .from("categories")
        .insert({ business_id: businessId, name: catName })
        .select("id,name")
        .single();
      if (error) throw error;
      return data as Row;
    },
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["stock-add-categories", businessId] });
      queryClient.invalidateQueries({ queryKey: ["stock-hub"] });
      refresh();
      setCategoryId(String(created.id));
      setNewCategoryName("");
      setAddingCategory(false);
      toast.success(`Added ${String(created.name)}`);
    },
    onError: (err: Error) => toast.error(err.message ?? "Could not add category"),
  });

  const saveItem = useMutation({
    mutationFn: async () => {
      if (!businessId) throw new Error("Select a shop first");
      if (!roleCanWrite) throw new Error("Your role has view-only access");
      await assertActiveBusinessSubscription(businessId);

      const trimmedName = name.trim();
      if (!trimmedName) throw new Error("Enter an item name");

      const parsedPrice = price.trim() === "" ? 0 : Number(price);
      const parsedQty = quantity.trim() === "" ? 0 : Number(quantity);

      if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
        throw new Error("Price cannot be negative");
      }
      if (!Number.isFinite(parsedQty) || parsedQty < 0) {
        throw new Error("Quantity cannot be negative");
      }

      const alertLevel = warnLow ? DEFAULT_LOW_STOCK_THRESHOLD : 0;
      if (!hasConfiguredSupabaseEnv()) {
        const selectedCategory = categories.find((c) => String(c.id) === categoryId);
        await createItem({
          name: trimmedName,
          categoryId,
          categoryName: selectedCategory ? String(selectedCategory.name) : "General",
          sellBy: "pcs",
          price: parsedPrice,
          cost: 0,
          stock: parsedQty,
          lowStockAlert: alertLevel,
          barcode: barcode.trim(),
          trackSerials,
        });
        return "";
      }

      const sku = `ITM-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const packCode = resolvePackCountryCode(state.country || "PH");
      const isNonVatPh = packCode === "PH" && !state.vatRegistered;
      const warehouseId = await resolveConcreteWarehouseId(
        businessId,
        state.activeWarehouseId ?? state.defaultWarehouseId,
      );

      const { data: created, error } = await db
        .from("products")
        .insert({
          business_id: businessId,
          name: trimmedName,
          sku,
          barcode: barcode.trim() || null,
          category_id: categoryId,
          unit: "pcs",
          selling_price: parsedPrice,
          cost_price: 0,
          reorder_level: alertLevel,
          min_stock: alertLevel,
          track_stock: true,
          track_serial: trackSerials,
          tax_rate: isNonVatPh ? 0 : packCode === "PH" ? 12 : 0,
          default_tax_type: isNonVatPh ? "VAT_EXEMPT" : "VAT",
          negative_stock_mode: "inherit",
          inventory_model: "stocked_item",
          product_type: "standard",
          item_type: "product",
          item_subtype: "standard_product",
          consumption_mode: "on_sale",
          default_location_id: warehouseId,
          status: "active",
          is_sellable: true,
          is_purchasable: true,
          image_url: imagePath,
          image_urls: imagePath ? [imagePath] : [],
        })
        .select("id")
        .single();

      if (error) throw error;
      const productId = String(created.id);

      if (parsedQty > 0) {
        const { error: moveError } = await db.from("inventory_movements").insert({
          business_id: businessId,
          product_id: productId,
          warehouse_id: warehouseId,
          type: "opening_balance",
          quantity: parsedQty,
          base_quantity: parsedQty,
          unit_cost: 0,
          total_cost: 0,
          reference: "Opening stock",
          reference_type: "opening",
          reason: "Opening stock",
          movement_date: new Date().toISOString().slice(0, 10),
          created_by: state.userId ?? null,
        });
        if (moveError) {
          await db
            .from("products")
            .delete()
            .eq("id", productId)
            .eq("business_id", businessId)
            .then(
              () => undefined,
              () => undefined,
            );
          throw new Error(
            extractErrorMessage(moveError, "Could not record opening stock for item."),
          );
        }
      }

      return productId;
    },
    onSuccess: () => {
      setSaveError(null);
      queryClient.invalidateQueries({ queryKey: ["stock-hub"] });
      queryClient.invalidateQueries({ queryKey: ["pos-products"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-data"] });
      queryClient.invalidateQueries({ queryKey: ["resource", "products"] });
      refresh();
      toast.success("Item saved");
      navigate({ to: "/stock" });
    },
    onError: (err: unknown) => {
      const msg = extractErrorMessage(err, "Could not save item.");
      setSaveError(msg);
      toast.error(msg);
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (saveItem.isPending || uploading) return;
    setSaveError(null);
    saveItem.mutate();
  }

  function handleAddCategory() {
    const trimmed = newCategoryName.trim();
    if (!trimmed) {
      toast.error("Enter a category name");
      return;
    }
    createCategory.mutate(trimmed);
  }

  return (
    <PageStage size="narrow">
      <BackHeader title="Add item" backTo="/stock" />

      {subReadOnly && <ReadOnlyUpgradeNotice actionLabel="add new items" className="mb-4" />}

      {saveError && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2.5 rounded-[12px] border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 break-words">{saveError}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Optional photo upload card */}
        <div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            disabled={!canWrite || uploading}
            onChange={(e) => handleFilePick(e.target.files?.[0])}
          />

          {imagePath ? (
            <GroupCard className="flex items-center gap-3.5 p-3.5">
              <div className="size-14 shrink-0 overflow-hidden rounded-2xl border border-border bg-muted">
                {imagePreview ? (
                  <img src={imagePreview} alt={name || "Item"} className="size-full object-cover" />
                ) : (
                  <div className="grid size-full place-items-center text-muted-foreground">
                    <Loader2 className="size-4 animate-spin" />
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <span className="block truncate whitespace-nowrap text-[15px] font-bold text-foreground">
                  {imageName ?? "Photo attached"}
                </span>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-10 rounded-xl font-semibold"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
              >
                Replace
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Remove photo"
                className="size-10 rounded-xl"
                disabled={uploading}
                onClick={() => {
                  setImagePath(null);
                  setImageName(null);
                }}
              >
                <Trash2 className="size-4" />
              </Button>
            </GroupCard>
          ) : (
            <button
              type="button"
              disabled={!canWrite || uploading}
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                handleFilePick(e.dataTransfer.files?.[0]);
              }}
              className={cn(
                "flex w-full cursor-pointer items-center gap-4 rounded-[22px] border-2 border-dashed px-5 py-4 text-left transition-colors",
                dragging
                  ? "border-primary bg-primary/10"
                  : "border-border bg-card/80 hover:border-primary/50 hover:bg-card",
              )}
            >
              <span className="grid size-13 shrink-0 place-items-center rounded-2xl bg-secondary text-primary">
                {uploading ? (
                  <Loader2 className="size-6 animate-spin" />
                ) : (
                  <Camera className="size-6" />
                )}
              </span>
              <span className="min-w-0 truncate text-[15px] font-bold text-primary dark:text-blue-300">
                {uploading ? "Uploading photo..." : "Add a photo"}
              </span>
            </button>
          )}
        </div>

        {/* Item name, Price, Opening Qty */}
        <GroupCard className="space-y-4 p-5">
          <div>
            <label htmlFor="add-item-name" className="text-xs font-semibold text-muted-foreground">
              Item name
            </label>
            <Input
              id="add-item-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Item name"
              autoComplete="off"
              required
              className="mt-1.5 h-12 rounded-2xl text-base font-semibold"
            />
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label
                htmlFor="add-item-price"
                className="text-xs font-semibold text-muted-foreground"
              >
                Price
              </label>
              <div className="relative mt-1.5">
                <span className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-base font-bold text-foreground">
                  {symbol}
                </span>
                <Input
                  id="add-item-price"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="0.00"
                  className="h-12 rounded-2xl pr-4 pl-9 text-base font-bold tabular-nums"
                />
              </div>
            </div>

            <div>
              <label htmlFor="add-item-qty" className="text-xs font-semibold text-muted-foreground">
                How many do you have?
              </label>
              <Input
                id="add-item-qty"
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder="0"
                className="mt-1.5 h-12 rounded-2xl px-4 text-base font-bold tabular-nums"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="add-item-barcode"
              className="text-xs font-semibold text-muted-foreground"
            >
              Barcode (optional)
            </label>
            <Input
              id="add-item-barcode"
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
              placeholder="Scan or enter barcode number"
              className="mt-1.5 h-12 rounded-2xl px-4 font-mono text-sm"
            />
            <InlineBarcodeAssistant
              value={barcode}
              onChange={setBarcode}
              existingCodes={existingBarcodePool}
              itemName={name.trim() || undefined}
              priceLabel={
                price.trim() && Number.isFinite(Number(price))
                  ? `${symbol}${Number(price).toFixed(2)}`
                  : undefined
              }
              shopName={state.shopName || "Daraven"}
            />
          </div>
        </GroupCard>

        {/* Category dropdown + inline + New creator */}
        <GroupCard className="space-y-3 p-5">
          <label
            htmlFor="add-item-category"
            className="block text-xs font-semibold text-muted-foreground"
          >
            Category
          </label>
          <div className="flex items-center gap-2.5">
            <Select
              value={categoryId ?? "none"}
              onValueChange={(value) => setCategoryId(value === "none" ? null : value)}
            >
              <SelectTrigger
                id="add-item-category"
                aria-label="Category"
                className="h-12 min-w-0 flex-1 rounded-2xl px-4 text-[15px] font-semibold"
              >
                <SelectValue placeholder="Choose a category" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">No category</SelectItem>
                {categories.map((cat) => (
                  <SelectItem key={String(cat.id)} value={String(cat.id)}>
                    {String(cat.name)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {(roleCanWrite || subReadOnly) && (
              <button
                type="button"
                disabled={!canWrite}
                title={subReadOnly ? "Renew in Billing to add categories" : undefined}
                onClick={() => setAddingCategory((v) => !v)}
                className="inline-flex h-12 shrink-0 cursor-pointer items-center gap-1.5 rounded-2xl bg-secondary px-4 text-sm font-semibold whitespace-nowrap text-primary transition hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 dark:text-blue-300"
              >
                <Plus className="size-4" />
                New
              </button>
            )}
          </div>

          {addingCategory && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Input
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddCategory();
                  }
                }}
                placeholder="New category name"
                autoFocus
                className="h-11 min-w-0 flex-1 rounded-xl px-3.5 text-sm font-semibold"
              />
              <Button
                type="button"
                onClick={handleAddCategory}
                disabled={createCategory.isPending}
                className="h-11 rounded-xl px-4 font-bold"
              >
                {createCategory.isPending ? "Adding..." : "Add"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setAddingCategory(false);
                  setNewCategoryName("");
                }}
                className="h-11 rounded-xl px-3.5 font-bold"
              >
                Cancel
              </Button>
            </div>
          )}
        </GroupCard>

        {/* Low stock alert & serial tracking cards */}
        <GroupCard className="flex items-center justify-between gap-4 px-5 py-4">
          <span className="min-w-0 text-[15px] font-bold text-foreground">
            Warn me when it is low
          </span>
          <Switch
            checked={warnLow}
            onCheckedChange={setWarnLow}
            aria-label="Warn me when it is low"
          />
        </GroupCard>

        <GroupCard className="flex items-center justify-between gap-4 px-5 py-4">
          <span className="min-w-0 text-[15px] font-bold text-foreground">
            Track serial numbers
          </span>
          <Switch
            checked={trackSerials}
            onCheckedChange={setTrackSerials}
            aria-label="Track serial numbers"
          />
        </GroupCard>

        {/* Save button */}
        <ActionBar>
          <PrimaryButton
            type="submit"
            disabled={!canWrite || saveItem.isPending || uploading}
            title={subReadOnly ? "Renew in Billing to save items" : undefined}
          >
            {saveItem.isPending ? "Saving item..." : "Save item"}
          </PrimaryButton>
        </ActionBar>
      </form>
    </PageStage>
  );
}

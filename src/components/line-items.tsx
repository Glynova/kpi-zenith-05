import { Plus, Trash2 } from "lucide-react";

import type { Row } from "@/lib/db";
import { formatCurrency } from "@/lib/format";
import { lineTotals } from "@/lib/sales";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export type LineItem = {
  key: string;
  product_id: string | null;
  /** Exact sellable identity when the product has variants. */
  variant_id: string | null;
  product_name: string;
  quantity: number;
  unit_price: number;
  unit_cost: number;
  discount: number;
  tax_rate: number;
  tax_type: "VAT" | "VAT_EXEMPT" | "ZERO_RATED";
};

export function emptyLine(taxEnabled = true): LineItem {
  return {
    key: Math.random().toString(36).slice(2),
    product_id: null,
    variant_id: null,
    product_name: "",
    quantity: 1,
    unit_price: 0,
    unit_cost: 0,
    discount: 0,
    tax_rate: 0,
    tax_type: taxEnabled ? "VAT" : "VAT_EXEMPT",
  };
}

export function lineTotal(item: LineItem, taxInclusive = true) {
  return lineTotals(
    {
      key: item.key,
      product_id: item.product_id ?? "",
      product_name: item.product_name,
      quantity: Number(item.quantity || 0),
      unit_price: Number(item.unit_price || 0),
      unit_cost: Number(item.unit_cost || 0),
      discount: Number(item.discount || 0),
      discount_type: "amount",
      tax_rate: Number(item.tax_rate || 0),
      tax_type: item.tax_type,
    },
    taxInclusive,
  ).total;
}

export function itemsSubtotal(items: LineItem[], taxInclusive = true) {
  return items.reduce((sum, i) => sum + lineTotal(i, taxInclusive), 0);
}

export function itemsCost(items: LineItem[]) {
  return items.reduce((sum, i) => sum + i.quantity * i.unit_cost, 0);
}

export function LineItemsEditor({
  items,
  setItems,
  products,
  variants = [],
  currency,
  defaultTaxRate = 0,
  taxEnabled = true,
  taxInclusive = false,
  canOverrideTaxType = false,
  priceKey = "selling_price",
  priceLabel = "Unit price",
  negativeStock,
}: {
  items: LineItem[];
  setItems: (items: LineItem[]) => void;
  products: Row[];
  /** Active variants for the current business, used to resolve exact SKUs. */
  variants?: Row[];
  currency: string;
  defaultTaxRate?: number;
  taxEnabled?: boolean;
  taxInclusive?: boolean;
  canOverrideTaxType?: boolean;
  priceKey?: "selling_price" | "cost_price";
  priceLabel?: string;
  negativeStock?: {
    enabled: boolean;
    allowedRoles: string[];
    role: string | null;
    maxQuantity: number | null;
  };
}) {
  function update(key: string, patch: Partial<LineItem>) {
    setItems(items.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  }

  const variantsFor = (productId: string | null) =>
    productId ? variants.filter((v) => v.product_id === productId && v.status !== "archived") : [];

  function pickProduct(key: string, productId: string) {
    const p = products.find((x) => x.id === productId);
    const taxType = taxEnabled ? (p?.default_tax_type ?? "VAT") : "VAT_EXEMPT";
    update(key, {
      product_id: productId,
      variant_id: null,
      product_name: p?.name ?? "",
      unit_price: Number(p?.[priceKey] ?? 0),
      unit_cost: Number(p?.average_cost || p?.cost_price || 0),
      tax_type: taxType,
      tax_rate: taxEnabled && taxType === "VAT" ? Number(p?.tax_rate ?? defaultTaxRate) : 0,
    });
  }

  function pickVariant(key: string, variantId: string) {
    const item = items.find((i) => i.key === key);
    const v = variants.find((x) => x.id === variantId);
    const p = products.find((x) => x.id === item?.product_id);
    const taxType = taxEnabled ? (p?.default_tax_type ?? "VAT") : "VAT_EXEMPT";
    update(key, {
      variant_id: variantId,
      product_name: `${p?.name ?? ""} — ${v?.name ?? ""}`,
      unit_price: Number(v?.[priceKey] ?? p?.[priceKey] ?? 0),
      unit_cost: Number(v?.cost_price || p?.average_cost || p?.cost_price || 0),
      tax_type: taxType,
      tax_rate: taxEnabled && taxType === "VAT" ? Number(p?.tax_rate ?? defaultTaxRate) : 0,
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <Label className="text-xs">Line items</Label>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setItems([...items, emptyLine(taxEnabled)])}
        >
          <Plus className="size-4" /> Add line
        </Button>
      </div>

      {items.length === 0 && (
        <span className="block rounded-lg border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
          No line items yet. Add one to build this document.
        </span>
      )}

      <div className="space-y-2">
        {items.map((item) => {
          const product = products.find((p) => p.id === item.product_id);
          const variant = variants.find((v) => v.id === item.variant_id);
          const available = variant ? Number(variant.stock) : Number(product?.stock);
          const resultingStock = available - item.quantity;
          const effectiveRate = taxEnabled ? Number(product?.tax_rate ?? defaultTaxRate) : 0;
          const negative = item.product_id && item.quantity > 0 && resultingStock < 0;
          const productAllowsNegative =
            product?.negative_stock_mode === "allow" ||
            (product?.negative_stock_mode !== "block" && !!negativeStock?.enabled);
          const roleAllowsNegative = negativeStock?.allowedRoles.includes(negativeStock.role ?? "");
          const withinLimit =
            negativeStock?.maxQuantity == null || -resultingStock <= negativeStock.maxQuantity;
          return (
            <div
              key={item.key}
              className="grid grid-cols-2 items-end gap-2 rounded-lg border border-border p-3 sm:grid-cols-[minmax(0,2fr)_80px_110px_100px_auto]"
            >
              <div className="col-span-2 min-w-0 sm:col-span-1">
                <Label className="mb-1 block text-[11px] text-muted-foreground">Product</Label>
                <Select
                  value={item.product_id ?? undefined}
                  onValueChange={(v) => pickProduct(item.key, v)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select product" />
                  </SelectTrigger>
                  <SelectContent>
                    {products.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {variantsFor(item.product_id).length > 0 && (
                  <div className="mt-2">
                    <Label className="mb-1 block text-[11px] text-muted-foreground">Variant</Label>
                    <Select
                      value={item.variant_id ?? undefined}
                      onValueChange={(v) => pickVariant(item.key, v)}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select variant" />
                      </SelectTrigger>
                      <SelectContent>
                        {variantsFor(item.product_id).map((v) => (
                          <SelectItem key={v.id} value={v.id}>
                            {v.name}
                            {v.sku ? ` · ${v.sku}` : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                {canOverrideTaxType && (
                  <div className="mt-2">
                    <Label className="mb-1 block text-[11px] text-muted-foreground">Tax type</Label>
                    <Select
                      value={
                        taxEnabled
                          ? item.tax_type
                          : item.tax_type === "VAT"
                            ? "VAT_EXEMPT"
                            : item.tax_type
                      }
                      onValueChange={(taxType) =>
                        update(item.key, {
                          tax_type: (taxEnabled ? taxType : "VAT_EXEMPT") as LineItem["tax_type"],
                          tax_rate: taxEnabled && taxType === "VAT" ? effectiveRate : 0,
                        })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {taxEnabled && <SelectItem value="VAT">VATable</SelectItem>}
                        <SelectItem value="VAT_EXEMPT">
                          {taxEnabled ? "VAT-exempt" : "Non-VAT / Exempt"}
                        </SelectItem>
                        <SelectItem value="ZERO_RATED">Zero-rated</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
              <div>
                <Label className="mb-1 block text-[11px] text-muted-foreground">Qty</Label>
                <Input
                  type="number"
                  step="any"
                  value={item.quantity}
                  onChange={(e) => update(item.key, { quantity: Number(e.target.value) })}
                />
              </div>
              <div>
                <Label className="mb-1 block text-[11px] text-muted-foreground">{priceLabel}</Label>
                <Input
                  type="number"
                  step="any"
                  value={item.unit_price}
                  onChange={(e) => update(item.key, { unit_price: Number(e.target.value) })}
                />
              </div>
              <div>
                <Label className="mb-1 block text-[11px] text-muted-foreground">Discount</Label>
                <Input
                  type="number"
                  step="any"
                  value={item.discount}
                  onChange={(e) => update(item.key, { discount: Number(e.target.value) })}
                />
              </div>
              <div className="flex items-center justify-between gap-2 sm:justify-end">
                <span className="text-sm font-medium tabular-nums">
                  {formatCurrency(lineTotal(item, taxInclusive), currency)}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setItems(items.filter((i) => i.key !== item.key))}
                  aria-label="Remove line"
                >
                  <Trash2 className="size-4 text-destructive" />
                </Button>
              </div>
              {negative && (
                <span
                  role="status"
                  className={`col-span-2 block text-xs font-medium sm:col-span-5 ${
                    productAllowsNegative && roleAllowsNegative && withinLimit
                      ? "text-warning"
                      : "text-destructive"
                  }`}
                >
                  {productAllowsNegative && roleAllowsNegative && withinLimit
                    ? `This sale will result in negative stock (−${-resultingStock})`
                    : !roleAllowsNegative
                      ? "Your role is not allowed to sell into negative stock"
                      : !withinLimit
                        ? `This sale exceeds the maximum negative stock limit of ${negativeStock?.maxQuantity}`
                        : "Insufficient stock"}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

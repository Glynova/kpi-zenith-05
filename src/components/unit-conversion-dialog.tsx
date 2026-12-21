import { useEffect, useId, useMemo, useState } from "react";
import { ArrowRightLeft, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { normalizeUnit, type UnitConversionRule } from "@/lib/units";
import { cn } from "@/lib/utils";

type DraftConversionRow = {
  localId: string;
  id?: string;
  fromUnit: string;
  factor: string;
};

const COMMON_UNITS = [
  "pcs",
  "box",
  "case",
  "pack",
  "bag",
  "bottle",
  "can",
  "jar",
  "tray",
  "sack",
  "dz",
  "g",
  "kg",
  "lb",
  "oz",
  "ml",
  "L",
  "tsp",
  "tbsp",
  "cup",
];

function formatFactor(value: number): string {
  if (!Number.isFinite(value)) return "";
  return String(Math.round(value * 10000) / 10000);
}

function rulesToDraftRows(
  rules: UnitConversionRule[],
  productId: string,
  variantId: string | null,
  baseUnit: string,
): DraftConversionRow[] {
  const baseNorm = normalizeUnit(baseUnit);
  return rules
    .filter((r) => r.product_id === productId && (r.variant_id ?? null) === variantId)
    .map((r, idx) => {
      const fromNorm = normalizeUnit(r.from_unit);
      const toNorm = normalizeUnit(r.to_unit);
      const rawFactor = Number(r.factor);
      // Orient every rule visually as: 1 [conversion unit] = [factor] [base unit]
      if (toNorm === baseNorm) {
        return {
          localId: r.id || `existing-${idx}-${fromNorm}`,
          id: r.id,
          fromUnit: r.from_unit,
          factor: formatFactor(rawFactor),
        };
      }
      if (fromNorm === baseNorm && rawFactor > 0) {
        return {
          localId: r.id || `existing-${idx}-${toNorm}`,
          id: r.id,
          fromUnit: r.to_unit,
          factor: formatFactor(1 / rawFactor),
        };
      }
      return {
        localId: r.id || `existing-${idx}-${fromNorm}`,
        id: r.id,
        fromUnit: r.from_unit,
        factor: formatFactor(rawFactor),
      };
    });
}

function createEmptyRow(indexHint: number): DraftConversionRow {
  return {
    localId: `new-${Date.now()}-${indexHint}-${Math.random().toString(36).slice(2, 6)}`,
    fromUnit: "",
    factor: "",
  };
}

export function UnitConversionDialog({
  open,
  onOpenChange,
  initialProductId,
  initialVariantId = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialProductId?: string;
  initialVariantId?: string | null;
}) {
  const { state, saveItemUnitConversions } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const datalistId = useId();

  const [itemSearch, setItemSearch] = useState("");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [rows, setRows] = useState<DraftConversionRow[]>([]);
  const [saving, setSaving] = useState(false);

  const sortedItems = useMemo(
    () => [...state.items].sort((a, b) => a.name.localeCompare(b.name)),
    [state.items],
  );

  const filteredItems = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    if (!q) return sortedItems;
    return sortedItems.filter(
      (it) =>
        it.name.toLowerCase().includes(q) ||
        (it.sku ?? "").toLowerCase().includes(q) ||
        it.sellBy.toLowerCase().includes(q),
    );
  }, [itemSearch, sortedItems]);

  const selectedItem = useMemo(
    () => state.items.find((it) => it.id === selectedProductId) ?? null,
    [selectedProductId, state.items],
  );

  const baseUnit = selectedItem ? normalizeUnit(selectedItem.sellBy || "pcs") : "pcs";
  const itemVariants = selectedItem?.variants ?? [];

  const unitSuggestions = useMemo(() => {
    const map = new Map<string, string>();
    for (const u of state.units) {
      const code = u.short.trim();
      if (!code) continue;
      const norm = normalizeUnit(code);
      if (norm !== baseUnit && !map.has(norm)) {
        map.set(norm, code);
      }
    }
    for (const code of COMMON_UNITS) {
      const norm = normalizeUnit(code);
      if (norm !== baseUnit && !map.has(norm)) {
        map.set(norm, code);
      }
    }
    return [...map.values()];
  }, [baseUnit, state.units]);

  // Initialize product & variant when dialog opens
  useEffect(() => {
    if (!open) return;
    setItemSearch("");
    const targetId =
      initialProductId && state.items.some((it) => it.id === initialProductId)
        ? initialProductId
        : (sortedItems[0]?.id ?? "");
    const targetItem = state.items.find((it) => it.id === targetId) ?? null;
    const validVariantId =
      initialVariantId && targetItem?.variants?.some((v) => v.id === initialVariantId)
        ? initialVariantId
        : null;
    setSelectedProductId(targetId);
    setSelectedVariantId(validVariantId);
  }, [open, initialProductId, initialVariantId, sortedItems, state.items]);

  // Hydrate rows for current (productId, variantId) scope
  useEffect(() => {
    if (!open || !selectedItem) {
      setRows([]);
      return;
    }
    const existing = rulesToDraftRows(
      state.unitConversions,
      selectedItem.id,
      selectedVariantId,
      selectedItem.sellBy || "pcs",
    );
    setRows(existing.length > 0 ? existing : [createEmptyRow(0)]);
  }, [open, selectedItem, selectedVariantId, state.unitConversions]);

  // Validate rows
  const validation = useMemo(() => {
    const rowErrors = new Map<string, string>();
    const seenUnits = new Set<string>();
    const validRows: Array<{ id?: string; fromUnit: string; factor: number }> = [];

    for (const row of rows) {
      const unitTrim = row.fromUnit.trim();
      const factorRaw = row.factor.trim();
      // Ignore completely blank extra rows
      if (!unitTrim && !factorRaw) continue;

      if (!unitTrim) {
        rowErrors.set(row.localId, "Enter or pick a conversion unit.");
        continue;
      }

      const norm = normalizeUnit(unitTrim);
      if (norm === baseUnit) {
        rowErrors.set(row.localId, `Conversion unit cannot match base unit (${baseUnit}).`);
        continue;
      }
      if (seenUnits.has(norm)) {
        rowErrors.set(row.localId, `Duplicate unit "${unitTrim}" for this scope.`);
        continue;
      }
      seenUnits.add(norm);

      const numericFactor = Number(factorRaw);
      if (!factorRaw || !Number.isFinite(numericFactor) || numericFactor <= 0) {
        rowErrors.set(row.localId, "Enter a multiplier greater than 0.");
        continue;
      }

      validRows.push({
        id: row.id,
        fromUnit: unitTrim,
        factor: Math.round(numericFactor * 10000) / 10000,
      });
    }

    return {
      rowErrors,
      validRows,
      hasErrors: rowErrors.size > 0,
    };
  }, [baseUnit, rows]);

  function handleSelectProduct(nextId: string) {
    setSelectedProductId(nextId);
    setSelectedVariantId(null);
  }

  function updateRow(
    localId: string,
    patch: Partial<Pick<DraftConversionRow, "fromUnit" | "factor">>,
  ) {
    setRows((prev) => prev.map((r) => (r.localId === localId ? { ...r, ...patch } : r)));
  }

  function addRow() {
    setRows((prev) => [...prev, createEmptyRow(prev.length)]);
  }

  function removeRow(localId: string) {
    setRows((prev) => prev.filter((r) => r.localId !== localId));
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (!selectedItem) {
      toast.error("Select an item first.");
      return;
    }
    if (validation.hasErrors) {
      toast.error("Fix highlighted conversion rules before saving.");
      return;
    }

    setSaving(true);
    try {
      await saveItemUnitConversions(
        selectedItem.id,
        selectedVariantId,
        baseUnit,
        validation.validRows,
      );
      const count = validation.validRows.length;
      toast.success(
        count === 0
          ? `Cleared conversions for ${selectedItem.name}`
          : `Saved ${count} ${count === 1 ? "conversion" : "conversions"} for ${selectedItem.name}`,
      );
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save unit conversions.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90dvh] w-full max-w-[680px] flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="border-b border-divider px-5 py-4 text-left">
          <DialogTitle className="flex items-center gap-2 font-display text-lg font-extrabold text-foreground">
            <ArrowRightLeft className="size-4 text-primary" />
            <span>Unit conversion</span>
          </DialogTitle>
          <p className="text-xs text-muted-foreground">
            Define how other units convert to an item&apos;s base stock unit. Add multiple units per
            item.
          </p>
        </DialogHeader>

        <form onSubmit={handleSave} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {/* Item, Base Unit & Scope controls */}
            {state.items.length === 0 ? (
              <div className="rounded-[10px] border border-dashed border-border p-5 text-center text-sm text-muted-foreground">
                Add items in Stock before setting per-item unit conversions.
              </div>
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_96px_170px]">
                  <div className="min-w-0 space-y-1">
                    <label className="block text-[11px] font-semibold leading-4 text-muted-foreground">
                      Item
                    </label>
                    {sortedItems.length > 8 && (
                      <input
                        type="search"
                        value={itemSearch}
                        onChange={(e) => setItemSearch(e.target.value)}
                        placeholder="Filter items..."
                        className="mb-1.5 h-8 w-full rounded-[8px] border border-border bg-muted/30 px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                      />
                    )}
                    <select
                      value={selectedProductId}
                      onChange={(e) => handleSelectProduct(e.target.value)}
                      className="h-10 w-full cursor-pointer rounded-[10px] border border-border bg-card px-3 text-sm font-semibold text-foreground focus:border-primary focus:outline-none"
                    >
                      {filteredItems.length === 0 ? (
                        <option value="">No matching items</option>
                      ) : (
                        filteredItems.map((it) => (
                          <option key={it.id} value={it.id}>
                            {it.name} ({normalizeUnit(it.sellBy)})
                          </option>
                        ))
                      )}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold leading-4 text-muted-foreground">
                      Base unit
                    </label>
                    <div className="mt-1 flex h-10 items-center justify-center rounded-[10px] border border-border bg-muted/40 px-2.5 text-sm font-bold tabular-nums text-foreground">
                      {baseUnit}
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold leading-4 text-muted-foreground">
                      Scope
                    </label>
                    {itemVariants.length > 0 ? (
                      <select
                        value={selectedVariantId ?? ""}
                        onChange={(e) => setSelectedVariantId(e.target.value || null)}
                        className="mt-1 h-10 w-full cursor-pointer rounded-[10px] border border-border bg-card px-2.5 text-xs font-semibold text-foreground focus:border-primary focus:outline-none"
                      >
                        <option value="">Whole item (default)</option>
                        {itemVariants.map((v) => (
                          <option key={v.id} value={v.id}>
                            Variant: {v.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <div className="mt-1 flex h-10 items-center rounded-[10px] border border-border/70 bg-muted/30 px-2.5 text-xs font-medium text-muted-foreground">
                        Whole item
                      </div>
                    )}
                  </div>
                </div>

                {/* Conversion rules list */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 border-b border-divider pb-2">
                    <span className="text-xs font-bold text-foreground">
                      Conversion rules ({rows.length})
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      Format: 1 conversion unit = X {baseUnit}
                    </span>
                  </div>

                  <datalist id={datalistId}>
                    {unitSuggestions.map((u) => (
                      <option key={u} value={u} />
                    ))}
                  </datalist>

                  {rows.length === 0 ? (
                    <div className="rounded-[10px] border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                      No conversions configured for this scope. Click &ldquo;Add conversion
                      unit&rdquo; below.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {rows.map((row) => {
                        const rowError = validation.rowErrors.get(row.localId);
                        const numFactor = Number(row.factor);
                        const hasPreview =
                          row.fromUnit.trim() !== "" &&
                          row.factor.trim() !== "" &&
                          Number.isFinite(numFactor) &&
                          numFactor > 0 &&
                          !rowError;

                        return (
                          <div
                            key={row.localId}
                            className={cn(
                              "rounded-[10px] border p-2.5",
                              rowError
                                ? "border-destructive/60 bg-destructive/5"
                                : "border-border bg-muted/20",
                            )}
                          >
                            <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                              <span className="shrink-0 text-xs font-bold text-muted-foreground">
                                1
                              </span>

                              <input
                                type="text"
                                list={datalistId}
                                value={row.fromUnit}
                                onChange={(e) =>
                                  updateRow(row.localId, { fromUnit: e.target.value })
                                }
                                placeholder="Unit (e.g. box)"
                                aria-label="Conversion unit"
                                className="h-10 min-w-[120px] flex-1 rounded-[8px] border border-border bg-card px-3 text-sm font-semibold text-foreground placeholder:font-normal placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                              />

                              <span className="shrink-0 text-xs font-bold text-muted-foreground">
                                =
                              </span>

                              <input
                                type="number"
                                min="0"
                                step="any"
                                value={row.factor}
                                onChange={(e) => updateRow(row.localId, { factor: e.target.value })}
                                placeholder="Qty"
                                aria-label="Conversion factor"
                                className="h-10 w-24 shrink-0 rounded-[8px] border border-border bg-card px-3 text-sm font-bold tabular-nums text-foreground placeholder:font-normal placeholder:text-muted-foreground focus:border-primary focus:outline-none sm:w-28"
                              />

                              <span className="min-w-[38px] shrink-0 text-xs font-semibold text-muted-foreground">
                                {baseUnit}
                              </span>

                              <button
                                type="button"
                                disabled={isReadOnly}
                                title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : "Remove rule"}
                                onClick={() => removeRow(row.localId)}
                                aria-label="Remove conversion rule"
                                className="ml-auto grid size-9 shrink-0 cursor-pointer place-items-center rounded-[8px] border border-border bg-card text-muted-foreground transition hover:border-destructive/40 hover:text-destructive disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                <Trash2 className="size-4" />
                              </button>
                            </div>

                            {hasPreview && (
                              <p className="mt-1.5 pl-4 text-[11px] font-medium tabular-nums text-muted-foreground">
                                1 {row.fromUnit.trim()} converts to {numFactor} {baseUnit}
                              </p>
                            )}
                            {rowError && (
                              <p className="mt-1.5 pl-4 text-xs font-semibold text-destructive">
                                {rowError}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={isReadOnly}
                    onClick={addRow}
                    className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[8px] px-2 text-xs font-bold text-primary transition hover:bg-secondary/70 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Plus className="size-4 stroke-[2.2]" />
                    <span>Add conversion unit</span>
                  </button>
                </div>
              </>
            )}
          </div>

          <div className="flex flex-col-reverse gap-2 border-t border-divider bg-card px-5 py-3.5 sm:flex-row sm:items-center sm:justify-end">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="inline-flex h-10 w-full cursor-pointer items-center justify-center rounded-[10px] border border-border bg-card px-4 text-sm font-semibold text-foreground hover:bg-muted/60 sm:w-auto"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isReadOnly || saving || !selectedItem || validation.hasErrors}
              title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              className="inline-flex h-10 w-full cursor-pointer items-center justify-center rounded-[10px] bg-primary px-5 text-sm font-bold text-primary-foreground shadow-xs transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
            >
              {saving ? "Saving..." : "Save rules"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

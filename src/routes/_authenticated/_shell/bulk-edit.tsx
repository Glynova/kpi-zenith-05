import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Check, Layers } from "lucide-react";
import { toast } from "sonner";

import {
  ActionBar,
  BackHeader,
  GroupCard,
  ListRow,
  PageStage,
  PrimaryButton,
  SearchField,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/bulk-edit")({
  component: BulkEditPage,
});

function BulkEditPage() {
  const { state, loading, updateItem, formatPhp } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [step, setStep] = useState<"select" | "edit">("select");
  const [field, setField] = useState<"price" | "category" | "lowStock">("price");
  const [priceAction, setPriceAction] = useState<"add" | "sub" | "set">("add");
  const [numericVal, setNumericVal] = useState("10");
  const [categoryId, setCategoryId] = useState<string>(state.categories[0]?.id ?? "");
  const [saving, setSaving] = useState(false);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.items.filter(
      (it) =>
        !q ||
        it.name.toLowerCase().includes(q) ||
        it.category.toLowerCase().includes(q) ||
        it.barcode.toLowerCase().includes(q),
    );
  }, [state.items, search]);

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Bulk edit" backTo="/stock" />
        <ShopLoadingState label="Loading items..." />
      </PageStage>
    );
  }

  const selectedItems = state.items.filter((it) => selectedIds.includes(it.id));

  function toggle(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  if (step === "edit") {
    const delta = Number(numericVal) || 0;
    return (
      <PageStage size="narrow">
        <BackHeader
          title="Change selected items"
          subtitle={`${selectedItems.length} item${selectedItems.length === 1 ? "" : "s"} picked`}
          onBack={() => setStep("select")}
        />

        <ReadOnlyUpgradeNotice actionLabel="save bulk item updates" />

        <GroupCard className="space-y-4 p-5">
          <div>
            <span className="mb-2 block text-xs font-extrabold text-muted-foreground">
              What to change?
            </span>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: "price", label: "Price" },
                  { id: "category", label: "Group" },
                  { id: "lowStock", label: "Low alert" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setField(opt.id)}
                  className={cn(
                    "inline-flex h-11 items-center rounded-[22px] px-4.5 text-sm font-bold transition",
                    field === opt.id
                      ? "bg-pill-active text-pill-active-foreground"
                      : "border border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {field === "price" && (
            <>
              <div>
                <span className="mb-2 block text-xs font-extrabold text-muted-foreground">
                  Action
                </span>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: "add", label: `Add ${state.currency}` },
                      { id: "sub", label: `Subtract ${state.currency}` },
                      { id: "set", label: "Set price to" },
                    ] as const
                  ).map((act) => (
                    <button
                      key={act.id}
                      type="button"
                      onClick={() => setPriceAction(act.id)}
                      className={cn(
                        "inline-flex h-11 items-center rounded-[22px] px-4.5 text-sm font-bold transition",
                        priceAction === act.id
                          ? "bg-pill-active text-pill-active-foreground"
                          : "border border-border bg-card text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {act.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-extrabold text-muted-foreground">
                  Amount ({state.currency})
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={numericVal}
                  onChange={(e) => setNumericVal(e.target.value)}
                  className="mt-1.5 h-13 w-full rounded-[14px] border border-border bg-input-bg px-4 font-display text-xl font-extrabold tabular-nums text-foreground"
                />
              </div>
            </>
          )}

          {field === "category" && (
            <div>
              <label className="block text-xs font-extrabold text-muted-foreground">
                New group
              </label>
              <select
                value={categoryId || state.categories[0]?.id || ""}
                onChange={(e) => setCategoryId(e.target.value)}
                className="mt-1.5 h-12 w-full rounded-[14px] border border-border bg-input-bg px-4 text-sm font-semibold text-foreground"
              >
                {state.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {field === "lowStock" && (
            <div>
              <label className="block text-xs font-extrabold text-muted-foreground">
                Low-stock warning threshold
              </label>
              <input
                type="number"
                min={0}
                value={numericVal}
                onChange={(e) => setNumericVal(e.target.value)}
                className="mt-1.5 h-13 w-full rounded-[14px] border border-border bg-input-bg px-4 font-display text-xl font-extrabold tabular-nums text-foreground"
              />
            </div>
          )}
        </GroupCard>

        <GroupCard>
          {selectedItems.slice(0, 6).map((item) => {
            const nextPrice =
              field === "price"
                ? priceAction === "add"
                  ? item.price + delta
                  : priceAction === "sub"
                    ? Math.max(0, item.price - delta)
                    : Math.max(0, delta)
                : item.price;
            return (
              <ListRow
                key={item.id}
                title={item.name}
                subtitle={item.category}
                trailing={
                  <span className="font-display text-sm font-extrabold tabular-nums text-foreground">
                    {field === "price"
                      ? `${formatPhp(item.price)} -> ${formatPhp(nextPrice)}`
                      : formatPhp(item.price)}
                  </span>
                }
              />
            );
          })}
        </GroupCard>

        <ActionBar>
          <PrimaryButton
            inline
            disabled={isReadOnly || saving}
            title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            onClick={async () => {
              if (isReadOnly) {
                toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
                return;
              }
              setSaving(true);
              try {
                for (const item of selectedItems) {
                  if (field === "price") {
                    const nextPrice =
                      priceAction === "add"
                        ? item.price + delta
                        : priceAction === "sub"
                          ? Math.max(0, item.price - delta)
                          : Math.max(0, delta);
                    await updateItem(item.id, { price: nextPrice });
                  } else if (field === "category") {
                    const targetCatId = categoryId || state.categories[0]?.id || null;
                    await updateItem(item.id, { categoryId: targetCatId });
                  } else {
                    await updateItem(item.id, { lowStockAlert: Math.max(0, Math.round(delta)) });
                  }
                }
                toast.success(`Updated ${selectedItems.length} items!`);
                setSelectedIds([]);
                setStep("select");
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Could not update items.");
              } finally {
                setSaving(false);
              }
            }}
          >
            <Layers className="size-4" />
            {saving ? "Saving..." : `Update ${selectedItems.length} items`}
          </PrimaryButton>
        </ActionBar>
      </PageStage>
    );
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Pick items to change"
        backTo="/stock"
        right={
          <button
            type="button"
            onClick={() =>
              setSelectedIds((prev) =>
                prev.length === visible.length ? [] : visible.map((i) => i.id),
              )
            }
            className="inline-flex h-10 items-center rounded-full bg-card px-4 text-xs font-bold text-foreground ring-1 ring-border hover:bg-muted/60"
          >
            {selectedIds.length === visible.length && visible.length > 0
              ? "Clear all"
              : "Select all"}
          </button>
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="bulk edit items" />

      <SearchField value={search} onChange={setSearch} placeholder="Search items" />

      <GroupCard>
        {visible.length === 0 ? (
          <div className="p-7 text-center text-sm text-muted-foreground">No items found.</div>
        ) : (
          visible.map((item) => {
            const checked = selectedIds.includes(item.id);
            return (
              <ListRow
                key={item.id}
                onClick={() => toggle(item.id)}
                leading={
                  <span
                    className={cn(
                      "grid size-7 place-items-center rounded-lg border-2 transition",
                      checked
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card",
                    )}
                  >
                    {checked && <Check className="size-4" />}
                  </span>
                }
                title={item.name}
                subtitle={`${item.category} · ${item.stock} left`}
                trailing={<StatusPill tone="blue">{formatPhp(item.price)}</StatusPill>}
              />
            );
          })
        )}
      </GroupCard>

      <ActionBar>
        <PrimaryButton
          inline
          disabled={isReadOnly || selectedIds.length === 0}
          title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
          onClick={() => setStep("edit")}
        >
          Edit {selectedIds.length} picked item{selectedIds.length === 1 ? "" : "s"}
        </PrimaryButton>
      </ActionBar>
    </PageStage>
  );
}

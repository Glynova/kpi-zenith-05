import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { ArrowRightLeft, Ruler, X } from "lucide-react";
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
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { UnitConversionDialog } from "@/components/unit-conversion-dialog";
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { normalizeUnit } from "@/lib/units";

export const Route = createFileRoute("/_authenticated/_shell/units")({
  component: WaysToSellPage,
});

function formatRuleFactor(value: number): string {
  if (!Number.isFinite(value)) return "0";
  return String(Math.round(value * 1_000_000) / 1_000_000);
}

function WaysToSellPage() {
  const { state, loading, createUnit } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const [openAdd, setOpenAdd] = useState(false);
  const [conversionOpen, setConversionOpen] = useState(false);
  const [conversionProductId, setConversionProductId] = useState<string | undefined>(undefined);
  const [conversionVariantId, setConversionVariantId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [short, setShort] = useState("");
  const [saving, setSaving] = useState(false);

  const conversionGroups = useMemo(() => {
    const itemsById = new Map(state.items.map((it) => [it.id, it]));
    const groups = new Map<
      string,
      {
        productId: string;
        variantId: string | null;
        itemName: string;
        variantName: string | null;
        baseUnit: string;
        rulesText: string[];
      }
    >();

    for (const rule of state.unitConversions) {
      if (!rule.product_id) continue;
      const item = itemsById.get(rule.product_id);
      if (!item) continue;
      const variantId = rule.variant_id ?? null;
      const variantName = variantId
        ? (item.variants?.find((v) => v.id === variantId)?.name ?? null)
        : null;
      const baseUnit = normalizeUnit(item.sellBy || "pcs");
      const fromNorm = normalizeUnit(rule.from_unit);
      const toNorm = normalizeUnit(rule.to_unit);
      const rawFactor = Number(rule.factor);
      const eq =
        fromNorm === baseUnit
          ? `1 ${baseUnit} = ${formatRuleFactor(rawFactor)} ${rule.to_unit}`
          : toNorm === baseUnit && rawFactor > 0
            ? `1 ${baseUnit} = ${formatRuleFactor(1 / rawFactor)} ${rule.from_unit}`
            : `1 ${rule.from_unit} = ${formatRuleFactor(rawFactor)} ${rule.to_unit}`;

      const key = `${rule.product_id}::${variantId ?? ""}`;
      const current = groups.get(key) ?? {
        productId: rule.product_id,
        variantId,
        itemName: item.name,
        variantName,
        baseUnit,
        rulesText: [],
      };
      current.rulesText.push(eq);
      groups.set(key, current);
    }

    return [...groups.values()].sort((a, b) => {
      const byName = a.itemName.localeCompare(b.itemName);
      if (byName !== 0) return byName;
      return (a.variantName ?? "").localeCompare(b.variantName ?? "");
    });
  }, [state.items, state.unitConversions]);

  if (loading) {
    return <ShopLoadingState label="Loading units..." />;
  }

  function openConversionModal(productId?: string, variantId: string | null = null) {
    setConversionProductId(productId);
    setConversionVariantId(variantId);
    setConversionOpen(true);
  }

  async function addUnit(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (!name.trim() || !short.trim()) {
      toast.error("Enter a unit name and short label.");
      return;
    }
    setSaving(true);
    try {
      await createUnit(name.trim(), short.trim());
      toast.success(`Added ${name.trim()}`);
      setName("");
      setShort("");
      setOpenAdd(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save unit.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Ways to sell"
        backTo="/stock"
        right={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={isReadOnly}
              title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              onClick={() => openConversionModal()}
              className="inline-flex h-11 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[10px] border border-border bg-card px-3.5 text-[13px] font-semibold text-foreground shadow-[var(--shadow-card)] transition hover:bg-muted/60 disabled:cursor-not-allowed disabled:opacity-50 sm:px-4 sm:text-sm"
            >
              <ArrowRightLeft className="size-4 shrink-0 text-primary" />
              <span>Unit conversion</span>
            </button>
            <InlineAddButton
              label="Add way"
              disabled={isReadOnly}
              title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              onClick={() => setOpenAdd(true)}
            />
          </div>
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="add ways to sell or edit unit conversions" />

      <GroupCard>
        {state.units.length === 0 ? (
          <div className="p-7 text-center">
            <h2 className="font-display text-base font-bold text-foreground">
              No custom units yet
            </h2>
          </div>
        ) : (
          state.units.map((u) => (
            <ListRow
              key={u.id}
              leading={
                <IconTile tone="blue">
                  <Ruler className="size-5" />
                </IconTile>
              }
              title={u.name}
              subtitle={u.example}
              trailing={<StatusPill tone="slate">{u.short}</StatusPill>}
            />
          ))
        )}
      </GroupCard>

      {/* Per-item conversions quick-scan summary */}
      <GroupCard>
        <div className="flex items-center justify-between gap-3 border-b border-divider px-4 py-3.5 sm:px-5">
          <div className="min-w-0">
            <h2 className="font-display text-sm font-bold text-foreground sm:text-base">
              Item unit conversions ({conversionGroups.length})
            </h2>
            <p className="text-xs text-muted-foreground">
              Custom base-to-conversion rules used in recipes, POs, stock counts, and transfers.
            </p>
          </div>
        </div>

        {conversionGroups.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="text-sm text-muted-foreground">No per-item conversions configured yet.</p>
            <button
              type="button"
              disabled={isReadOnly}
              title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              onClick={() => openConversionModal()}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[10px] bg-secondary px-3.5 text-xs font-bold text-primary transition hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ArrowRightLeft className="size-3.5" />
              <span>Set unit conversion</span>
            </button>
          </div>
        ) : (
          <div className="divide-y divide-divider">
            {conversionGroups.map((group) => (
              <div
                key={`${group.productId}::${group.variantId ?? "all"}`}
                className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="truncate text-sm font-bold text-foreground">
                      {group.itemName}
                    </span>
                    {group.variantName && (
                      <span className="text-xs font-medium text-primary">
                        ({group.variantName})
                      </span>
                    )}
                    <span className="text-xs font-medium text-muted-foreground">
                      · Base: {group.baseUnit}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs font-medium tabular-nums text-muted-foreground">
                    {group.rulesText.join(" · ")}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isReadOnly}
                  title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                  onClick={() => openConversionModal(group.productId, group.variantId)}
                  className="inline-flex h-9 shrink-0 cursor-pointer items-center rounded-[10px] border border-border bg-card px-3 text-xs font-semibold text-foreground transition hover:bg-muted/60 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Edit
                </button>
              </div>
            ))}
          </div>
        )}
      </GroupCard>

      <UnitConversionDialog
        open={conversionOpen}
        onOpenChange={setConversionOpen}
        initialProductId={conversionProductId}
        initialVariantId={conversionVariantId}
      />

      {openAdd && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-[20px] border-t border-border/80 bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl sm:rounded-[16px] sm:border sm:p-5">
            <div
              aria-hidden="true"
              className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-muted-foreground/25 sm:hidden"
            />
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-bold text-foreground">Add way to sell</h2>
              <button
                type="button"
                onClick={() => setOpenAdd(false)}
                aria-label="Close modal"
                className="grid size-11 shrink-0 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted sm:size-9 sm:rounded-[10px]"
              >
                <X className="size-5" />
              </button>
            </div>
            <form onSubmit={addUnit} className="space-y-4">
              <GroupCard className="space-y-3 p-4">
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Name</label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Pack"
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Short label</label>
                  <input
                    value={short}
                    onChange={(e) => setShort(e.target.value)}
                    placeholder="e.g. pk"
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                  />
                </div>
              </GroupCard>
              <PrimaryButton
                type="submit"
                disabled={isReadOnly || saving}
                title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              >
                {saving ? "Saving..." : "Save"}
              </PrimaryButton>
            </form>
          </div>
        </div>
      )}
    </PageStage>
  );
}

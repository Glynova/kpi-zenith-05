import { useState } from "react";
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
import { extractErrorMessage } from "@/lib/setup-helpers";
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";

export const Route = createFileRoute("/_authenticated/_shell/units")({
  component: UnitsPage,
});

function UnitsPage() {
  const { state, loading, createUnit } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const [openAdd, setOpenAdd] = useState(false);
  const [name, setName] = useState("");
  const [short, setShort] = useState("");
  const [saving, setSaving] = useState(false);
  const [conversionOpen, setConversionOpen] = useState(false);
  const [conversionItemId, setConversionItemId] = useState<string | undefined>(undefined);

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Units & conversions" backTo="/stock" />
        <ShopLoadingState label="Loading units..." />
      </PageStage>
    );
  }

  async function handleSaveUnit(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (!name.trim() || !short.trim()) {
      toast.error("Enter both the unit name and short code.");
      return;
    }
    setSaving(true);
    try {
      await createUnit(name.trim(), short.trim());
      toast.success(`Added ${name.trim()} (${short.trim()})`);
      setName("");
      setShort("");
      setOpenAdd(false);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not add unit."));
    } finally {
      setSaving(false);
    }
  }

  const productNameById = new Map(state.items.map((it) => [it.id, it.name]));

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Units & conversions"
        backTo="/stock"
        right={
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={state.items.length === 0}
              onClick={() => {
                setConversionItemId(state.items[0]?.id);
                setConversionOpen(true);
              }}
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-[10px] border border-border bg-card px-3 text-xs font-bold text-foreground transition hover:bg-muted disabled:opacity-50"
            >
              <ArrowRightLeft className="size-4 text-primary" />
              Conversions
            </button>
            <InlineAddButton
              label="Add unit"
              disabled={isReadOnly}
              title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              onClick={() => setOpenAdd(true)}
            />
          </div>
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="manage units and conversions" />

      <div className="space-y-2">
        <h2 className="font-display text-lg font-bold text-foreground">Measurement units</h2>
        <GroupCard>
          {state.units.length === 0 ? (
            <div className="p-7 text-center text-sm text-muted-foreground">
              No custom units added yet.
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
                subtitle={u.example || `Abbreviation: ${u.short}`}
                trailing={<StatusPill tone="slate">{u.short}</StatusPill>}
              />
            ))
          )}
        </GroupCard>
      </div>

      <div className="space-y-2">
        <h2 className="font-display text-lg font-bold text-foreground">Item unit conversions</h2>
        <GroupCard>
          {state.unitConversions.length === 0 ? (
            <div className="space-y-3 p-7 text-center">
              <p className="text-sm text-muted-foreground">
                Define how selling packs, boxes, or recipe quantities convert into stock units.
              </p>
              {state.items.length > 0 && (
                <PrimaryButton
                  inline
                  onClick={() => {
                    setConversionItemId(state.items[0]?.id);
                    setConversionOpen(true);
                  }}
                >
                  <ArrowRightLeft className="size-4" />
                  Configure item conversions
                </PrimaryButton>
              )}
            </div>
          ) : (
            state.unitConversions.map((rule, idx) => {
              const itemName = rule.product_id
                ? (productNameById.get(rule.product_id) ?? "Item")
                : "Global rule";
              return (
                <ListRow
                  key={rule.id ?? `${rule.from_unit}-${rule.to_unit}-${idx}`}
                  onClick={
                    rule.product_id
                      ? () => {
                          setConversionItemId(rule.product_id ?? undefined);
                          setConversionOpen(true);
                        }
                      : undefined
                  }
                  leading={
                    <IconTile tone="green">
                      <ArrowRightLeft className="size-5" />
                    </IconTile>
                  }
                  title={itemName}
                  subtitle={`1 ${rule.from_unit} = ${rule.factor} ${rule.to_unit}`}
                  trailing={<StatusPill tone="green">{rule.to_unit}</StatusPill>}
                  showChevron={Boolean(rule.product_id)}
                />
              );
            })
          )}
        </GroupCard>
      </div>

      {openAdd && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-[20px] border-t border-border/80 bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl sm:rounded-[16px] sm:border sm:p-5">
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-bold text-foreground">
                Add measurement unit
              </h2>
              <button
                type="button"
                onClick={() => setOpenAdd(false)}
                aria-label="Close modal"
                className="grid size-10 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted"
              >
                <X className="size-5" />
              </button>
            </div>
            <form onSubmit={handleSaveUnit} className="space-y-4">
              <div className="space-y-3 rounded-2xl bg-card p-4 ring-1 ring-border/80">
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Unit name</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Case"
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Short code</label>
                  <input
                    type="text"
                    required
                    value={short}
                    onChange={(e) => setShort(e.target.value)}
                    placeholder="e.g. case"
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                  />
                </div>
              </div>
              <PrimaryButton type="submit" disabled={isReadOnly || saving}>
                {saving ? "Saving..." : "Save unit"}
              </PrimaryButton>
            </form>
          </div>
        </div>
      )}

      <UnitConversionDialog
        open={conversionOpen}
        onOpenChange={setConversionOpen}
        initialProductId={conversionItemId}
      />
    </PageStage>
  );
}

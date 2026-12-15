import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { toast } from "sonner";

import {
  ActionBar,
  BackHeader,
  GroupCard,
  PageStage,
  PrimaryButton,
  ShopLoadingState,
} from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";

export const Route = createFileRoute("/_authenticated/_shell/transfers")({
  component: MoveStockPage,
});

function MoveStockPage() {
  const navigate = useNavigate();
  const { state, loading, moveStock } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const otherBusinesses = state.businesses.filter((b) => b.id !== state.businessId);

  const [itemId, setItemId] = useState("");
  const [qty, setQty] = useState("1");
  const [toBusinessId, setToBusinessId] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!itemId && state.items[0]?.id) setItemId(state.items[0].id);
    if (!toBusinessId && otherBusinesses[0]?.id) setToBusinessId(otherBusinesses[0].id);
  }, [itemId, toBusinessId, state.items, otherBusinesses]);

  if (loading) {
    return <ShopLoadingState label="Loading transfers..." />;
  }

  const targetBusiness = otherBusinesses.find((b) => b.id === toBusinessId) ?? otherBusinesses[0];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    const targetItem = itemId || state.items[0]?.id;
    const destId = toBusinessId || targetBusiness?.id;
    if (!targetItem || !destId) {
      toast.error("Select an item and destination business.");
      return;
    }
    setSaving(true);
    try {
      await moveStock(targetItem, Math.max(1, Number(qty) || 1), destId);
      toast.success(`Moved stock to ${targetBusiness?.name ?? "business"}`);
      navigate({ to: "/stock" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not move stock.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <PageStage size="narrow">
      <BackHeader title="Move stock" backTo="/stock" />

      <ReadOnlyUpgradeNotice actionLabel="move stock between businesses" />

      {otherBusinesses.length === 0 || state.items.length === 0 ? (
        <GroupCard className="space-y-3 p-7 text-center">
          <h2 className="font-display text-base font-bold text-foreground">
            {otherBusinesses.length === 0 ? "Add another business first" : "No items to move yet"}
          </h2>
          <div>
            <PrimaryButton
              inline
              variant="soft"
              onClick={() =>
                navigate(
                  otherBusinesses.length === 0
                    ? { to: "/setup", search: { new: "1" } as never }
                    : { to: "/stock" },
                )
              }
            >
              {otherBusinesses.length === 0 ? "Create new business" : "Go to stock"}
            </PrimaryButton>
          </div>
        </GroupCard>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <GroupCard className="space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-muted p-3.5 text-sm font-semibold text-foreground">
              <span className="truncate">{state.shopName || "Current business"}</span>
              <ArrowRight className="size-4 shrink-0 text-primary dark:text-blue-400" />
              <span className="truncate">{targetBusiness?.name ?? "Destination"}</span>
            </div>

            <div>
              <label className="text-xs font-semibold text-muted-foreground">
                Send to business
              </label>
              <select
                value={toBusinessId || targetBusiness?.id || ""}
                onChange={(e) => setToBusinessId(e.target.value)}
                className="mt-1.5 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-sm font-semibold text-foreground"
              >
                {otherBusinesses.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-semibold text-muted-foreground">Item</label>
              <select
                value={itemId || state.items[0]?.id || ""}
                onChange={(e) => setItemId(e.target.value)}
                className="mt-1.5 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-sm font-semibold text-foreground"
              >
                {state.items.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.name} ({it.stock} available)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-semibold text-muted-foreground">
                How many to move
              </label>
              <input
                type="number"
                min={1}
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                className="mt-1.5 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-base font-bold tabular-nums text-foreground"
              />
            </div>
          </GroupCard>

          <ActionBar>
            <PrimaryButton
              inline
              type="submit"
              disabled={isReadOnly || saving}
              title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            >
              {saving ? "Moving..." : "Move stock"}
            </PrimaryButton>
          </ActionBar>
        </form>
      )}
    </PageStage>
  );
}

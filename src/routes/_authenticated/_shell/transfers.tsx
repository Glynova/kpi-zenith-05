import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, ArrowRight, Building2 } from "lucide-react";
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
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { db } from "@/lib/db";
import { hasConfiguredSupabaseEnv } from "@/lib/env";
import { extractErrorMessage } from "@/lib/setup-helpers";
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";

export const Route = createFileRoute("/_authenticated/_shell/transfers")({
  component: MoveStockPage,
});

type TransferHistoryRow = {
  id: string;
  reference: string;
  source_business_id: string;
  source_business_name: string | null;
  dest_business_id: string;
  dest_business_name: string | null;
  status: string;
  notes: string | null;
  created_at: string;
};

function MoveStockPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { state, loading, moveStock } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const otherBusinesses = useMemo(
    () => state.businesses.filter((b) => b.id !== state.businessId),
    [state.businesses, state.businessId],
  );
  const transferableItems = useMemo(
    () => state.items.filter((it) => it.trackStock !== false),
    [state.items],
  );

  const [itemId, setItemId] = useState("");
  const [qty, setQty] = useState("1");
  const [toBusinessId, setToBusinessId] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (
      (!itemId || !transferableItems.some((it) => it.id === itemId)) &&
      transferableItems[0]?.id
    ) {
      const stocked = transferableItems.find((it) => it.stock > 0);
      setItemId(stocked?.id ?? transferableItems[0].id);
    }
    if (
      (!toBusinessId || !otherBusinesses.some((b) => b.id === toBusinessId)) &&
      otherBusinesses[0]?.id
    ) {
      setToBusinessId(otherBusinesses[0].id);
    }
  }, [itemId, toBusinessId, transferableItems, otherBusinesses]);

  const historyQuery = useQuery({
    queryKey: ["cross-business-transfers", state.businessId],
    enabled: Boolean(state.businessId) && hasConfiguredSupabaseEnv(),
    queryFn: async (): Promise<TransferHistoryRow[]> => {
      if (!state.businessId) return [];
      const { data, error } = await db
        .from("stock_transfers")
        .select(
          "id,reference,source_business_id,source_business_name,dest_business_id,dest_business_name,status,notes,created_at",
        )
        .eq("is_cross_business", true)
        .or(`source_business_id.eq.${state.businessId},dest_business_id.eq.${state.businessId}`)
        .order("created_at", { ascending: false })
        .limit(12);
      if (error) return [];
      return (data ?? []) as TransferHistoryRow[];
    },
  });

  if (loading) {
    return <ShopLoadingState label="Loading stock transfers..." />;
  }

  const targetBusiness = otherBusinesses.find((b) => b.id === toBusinessId) ?? otherBusinesses[0];
  const selectedItem = transferableItems.find((it) => it.id === itemId) ?? transferableItems[0];
  const parsedQty = Number(qty);
  const availableStock = selectedItem ? Number(selectedItem.stock ?? 0) : 0;
  const qtyInvalid =
    !selectedItem || !Number.isFinite(parsedQty) || parsedQty <= 0 || parsedQty > availableStock;

  const businessNameById = new Map<string, string>();
  for (const b of state.businesses) {
    businessNameById.set(b.id, b.name);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    const targetItem = selectedItem?.id;
    const destId = toBusinessId || targetBusiness?.id;
    if (!targetItem || !destId) {
      toast.error("Select an item and destination business.");
      return;
    }
    if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
      toast.error("Enter a quantity greater than zero.");
      return;
    }
    if (parsedQty > availableStock) {
      toast.error(
        `Only ${availableStock} ${selectedItem?.sellBy ?? "units"} available for ${selectedItem?.name ?? "this item"}.`,
      );
      return;
    }

    setSaving(true);
    try {
      await moveStock(targetItem, parsedQty, destId, notes);
      toast.success(
        `Moved ${parsedQty} ${selectedItem?.sellBy ?? ""} of ${selectedItem?.name ?? "item"} to ${targetBusiness?.name ?? "destination business"}`,
      );
      setQty("1");
      setNotes("");
      await queryClient.invalidateQueries({
        queryKey: ["cross-business-transfers", state.businessId],
      });
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not move stock."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <PageStage size="narrow">
      <BackHeader
        title="Move stock"
        subtitle="Transfer stock from this business into another business you manage"
        backTo="/stock"
      />

      <ReadOnlyUpgradeNotice actionLabel="move stock between businesses" />

      {otherBusinesses.length === 0 || transferableItems.length === 0 ? (
        <GroupCard className="space-y-3 p-7 text-center">
          <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-muted text-muted-foreground">
            <Building2 className="size-6" />
          </div>
          <h2 className="font-display text-base font-bold text-foreground">
            {otherBusinesses.length === 0
              ? "Add another business first"
              : "No tracked items to move"}
          </h2>
          <p className="mx-auto max-w-sm text-sm text-muted-foreground">
            {otherBusinesses.length === 0
              ? "Each business manages one unified inventory. Create another business to move stock between them."
              : "Add tracked stock items in this business before transferring quantities to another business."}
          </p>
          <div className="pt-1">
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
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-muted/60 p-3.5 text-sm font-semibold text-foreground">
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-muted-foreground">From business</div>
                <div className="truncate">{state.shopName || "Current business"}</div>
              </div>
              <ArrowRight className="size-4 shrink-0 text-primary dark:text-blue-400" />
              <div className="min-w-0 text-right">
                <div className="text-[11px] font-medium text-muted-foreground">To business</div>
                <div className="truncate">{targetBusiness?.name ?? "Destination"}</div>
              </div>
            </div>

            <div>
              <label
                htmlFor="move-stock-dest-business"
                className="text-xs font-semibold text-muted-foreground"
              >
                Send to business
              </label>
              <select
                id="move-stock-dest-business"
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
              <label
                htmlFor="move-stock-item"
                className="text-xs font-semibold text-muted-foreground"
              >
                Item
              </label>
              <select
                id="move-stock-item"
                value={selectedItem?.id ?? ""}
                onChange={(e) => setItemId(e.target.value)}
                className="mt-1.5 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-sm font-semibold text-foreground"
              >
                {transferableItems.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.name} ({it.stock} {it.sellBy} available)
                  </option>
                ))}
              </select>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="move-stock-qty"
                    className="text-xs font-semibold text-muted-foreground"
                  >
                    Quantity to move
                  </label>
                  <span className="text-xs font-medium tabular-nums text-muted-foreground">
                    Available: {availableStock} {selectedItem?.sellBy ?? ""}
                  </span>
                </div>
                <input
                  id="move-stock-qty"
                  type="number"
                  min="0.001"
                  step="any"
                  max={availableStock > 0 ? availableStock : undefined}
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                  className="mt-1.5 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-base font-bold tabular-nums text-foreground"
                />
                {availableStock <= 0 ? (
                  <p className="mt-1 text-xs font-medium text-amber-600 dark:text-amber-400">
                    This item has 0 available stock in {state.shopName || "this business"}.
                  </p>
                ) : parsedQty > availableStock ? (
                  <p className="mt-1 text-xs font-medium text-destructive">
                    Cannot exceed {availableStock} available.
                  </p>
                ) : null}
              </div>

              <div>
                <label
                  htmlFor="move-stock-notes"
                  className="text-xs font-semibold text-muted-foreground"
                >
                  Note (optional)
                </label>
                <input
                  id="move-stock-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Restock or branch request"
                  className="mt-1.5 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-sm text-foreground placeholder:text-muted-foreground"
                />
              </div>
            </div>
          </GroupCard>

          <ActionBar>
            <PrimaryButton
              inline
              type="submit"
              disabled={isReadOnly || saving || qtyInvalid}
              title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            >
              {saving ? "Moving stock..." : "Move stock"}
            </PrimaryButton>
          </ActionBar>
        </form>
      )}

      {(historyQuery.data ?? []).length > 0 && (
        <GroupCard className="divide-y divide-border overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5">
            <h2 className="font-display text-sm font-bold text-foreground">
              Recent business transfers
            </h2>
            <span className="text-xs font-medium tabular-nums text-muted-foreground">
              {(historyQuery.data ?? []).length} recent
            </span>
          </div>
          {(historyQuery.data ?? []).map((row) => {
            const isOutbound = row.source_business_id === state.businessId;
            const fromName =
              row.source_business_name ??
              businessNameById.get(row.source_business_id) ??
              "Source business";
            const toName =
              row.dest_business_name ??
              businessNameById.get(row.dest_business_id) ??
              "Destination business";
            return (
              <div
                key={row.id}
                className="flex items-center justify-between gap-3 px-5 py-3.5 text-sm"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-primary">
                    <ArrowLeftRight className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-foreground">
                      {fromName} → {toName}
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                      <span className="tabular-nums">{row.reference}</span>
                      {row.notes ? ` · ${row.notes}` : ""}
                    </div>
                  </div>
                </div>
                <StatusPill tone={isOutbound ? "blue" : "green"}>
                  {isOutbound ? "Sent" : "Received"}
                </StatusPill>
              </div>
            );
          })}
        </GroupCard>
      )}
    </PageStage>
  );
}

import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { CheckCircle2, Truck, X } from "lucide-react";
import { toast } from "sonner";

import {
  ActionBar,
  BackHeader,
  FilterPills,
  GroupCard,
  IconTile,
  InlineAddButton,
  ListRow,
  PageStage,
  PrimaryButton,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { useShopStore, type ShopPurchaseOrder } from "@/lib/shop-store";

export const Route = createFileRoute("/_authenticated/_shell/purchase-orders")({
  component: OrdersToSuppliersPage,
});

function OrdersToSuppliersPage() {
  const { state, loading, createPurchaseOrder, receivePurchaseOrder, formatPhp } = useShopStore();
  const [filter, setFilter] = useState<"all" | "On the way" | "Received">("all");
  const [receiveOrder, setReceiveOrder] = useState<ShopPurchaseOrder | null>(null);
  const [openNew, setOpenNew] = useState(false);
  const [supplierId, setSupplierId] = useState("");
  const [itemId, setItemId] = useState("");
  const [qty, setQty] = useState("10");
  const [busy, setBusy] = useState(false);

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Orders to suppliers" backTo="/stock" />
        <ShopLoadingState />
      </PageStage>
    );
  }

  const activeSupplierId = supplierId || state.suppliers[0]?.id || "";
  const activeItemId = itemId || state.items[0]?.id || "";

  const filtered = state.purchaseOrders.filter((po) =>
    filter === "all" ? true : po.status === filter,
  );

  async function handleCreateOrder(e: React.FormEvent) {
    e.preventDefault();
    const sup = state.suppliers.find((s) => s.id === activeSupplierId);
    const item = state.items.find((i) => i.id === activeItemId);
    if (!sup || !item) {
      toast.error("Add a supplier and at least one item first.");
      return;
    }
    const count = Math.max(1, Number(qty) || 1);
    setBusy(true);
    try {
      await createPurchaseOrder({
        supplierId: sup.id,
        itemId: item.id,
        qty: count,
        unitCost: item.cost,
      });
      toast.success(`Sent order to ${sup.name}`);
      setOpenNew(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create order.");
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmDelivery(po: ShopPurchaseOrder) {
    setBusy(true);
    try {
      await receivePurchaseOrder(po.id);
      toast.success(`Delivery received for ${po.poNumber}! Stock updated.`);
      setReceiveOrder(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not receive delivery.");
    } finally {
      setBusy(false);
    }
  }

  /* 32 Receive a delivery */
  if (receiveOrder) {
    return (
      <PageStage size="balanced">
        <BackHeader
          title="Receive a delivery"
          subtitle={`${receiveOrder.poNumber} from ${receiveOrder.supplierName}`}
          onBack={() => setReceiveOrder(null)}
          right={
            <StatusPill tone={receiveOrder.status === "On the way" ? "amber" : "green"}>
              {receiveOrder.status}
            </StatusPill>
          }
        />

        <GroupCard>
          {receiveOrder.items.length === 0 ? (
            <div className="p-6 text-center text-sm text-muted-foreground">
              No line items recorded on this order.
            </div>
          ) : (
            receiveOrder.items.map((line) => (
              <ListRow
                key={line.itemId}
                leading={
                  <IconTile tone="green">
                    <CheckCircle2 className="size-5" />
                  </IconTile>
                }
                title={line.name}
                subtitle={`Ordered ${line.ordered} · ${formatPhp(line.unitCost)} each`}
                trailing={<StatusPill tone="blue">+{line.ordered} arriving</StatusPill>}
              />
            ))
          )}
        </GroupCard>

        {receiveOrder.status === "On the way" && (
          <ActionBar>
            <PrimaryButton
              inline
              disabled={busy}
              onClick={() => handleConfirmDelivery(receiveOrder)}
            >
              Confirm arrived & add to stock
            </PrimaryButton>
          </ActionBar>
        )}
      </PageStage>
    );
  }

  /* W7 Orders to suppliers */
  return (
    <PageStage size="balanced">
      <BackHeader
        title="Orders to suppliers"
        subtitle="Track restock orders and check deliveries."
        backTo="/stock"
        right={<InlineAddButton label="New order" onClick={() => setOpenNew(true)} />}
      />

      <FilterPills
        value={filter}
        onChange={setFilter}
        options={[
          { id: "all", label: `All ${state.purchaseOrders.length}` },
          { id: "On the way", label: "On the way" },
          { id: "Received", label: "Received" },
        ]}
      />

      {filtered.length === 0 ? (
        <GroupCard className="p-8 text-center">
          <p className="font-display text-lg font-bold text-foreground">No supplier orders yet</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Create a purchase order when you need to restock from a supplier.
          </p>
          <div className="mt-5 flex justify-center">
            <PrimaryButton inline onClick={() => setOpenNew(true)}>
              New order
            </PrimaryButton>
          </div>
        </GroupCard>
      ) : (
        <GroupCard>
          {filtered.map((po) => (
            <ListRow
              key={po.id}
              onClick={() => setReceiveOrder(po)}
              leading={
                <IconTile tone={po.status === "On the way" ? "amber" : "green"}>
                  <Truck className="size-5" />
                </IconTile>
              }
              title={po.supplierName}
              subtitle={`${po.poNumber} · ${po.date} · ${formatPhp(po.total)}`}
              trailing={
                <StatusPill tone={po.status === "On the way" ? "amber" : "green"}>
                  {po.status}
                </StatusPill>
              }
              showChevron
            />
          ))}
        </GroupCard>
      )}

      {/* W8 New order */}
      {openNew && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-4 backdrop-blur-xs sm:items-center sm:p-6">
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-[28px] border border-border/80 bg-background p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-foreground">New order</h2>
              <button
                type="button"
                onClick={() => setOpenNew(false)}
                className="grid size-10 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted"
              >
                <X className="size-5" />
              </button>
            </div>
            {state.suppliers.length === 0 || state.items.length === 0 ? (
              <GroupCard className="p-5 text-center">
                <p className="text-sm text-muted-foreground">
                  Add at least one supplier and one item before creating a restock order.
                </p>
              </GroupCard>
            ) : (
              <form onSubmit={handleCreateOrder} className="space-y-4">
                <GroupCard className="space-y-3 p-4">
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">Supplier</label>
                    <select
                      value={activeSupplierId}
                      onChange={(e) => setSupplierId(e.target.value)}
                      className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3 text-sm font-semibold text-foreground"
                    >
                      {state.suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">
                      Item to order
                    </label>
                    <select
                      value={activeItemId}
                      onChange={(e) => setItemId(e.target.value)}
                      className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3 text-sm font-semibold text-foreground"
                    >
                      {state.items.map((it) => (
                        <option key={it.id} value={it.id}>
                          {it.name} ({formatPhp(it.cost)} cost)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">How many</label>
                    <input
                      type="number"
                      min={1}
                      value={qty}
                      onChange={(e) => setQty(e.target.value)}
                      className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-base font-bold tabular-nums text-foreground"
                    />
                  </div>
                </GroupCard>
                <PrimaryButton type="submit" disabled={busy}>
                  Send order
                </PrimaryButton>
              </form>
            )}
          </div>
        </div>
      )}
    </PageStage>
  );
}

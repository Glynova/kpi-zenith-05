import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RotateCcw, Truck } from "lucide-react";
import { toast } from "sonner";

import {
  BackHeader,
  FilterPills,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  PrimaryButton,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { SupplierReturnDialog } from "@/components/supplier-return-dialog";
import { db, type Row } from "@/lib/db";
import { useShopStore } from "@/lib/shop-store";

export const Route = createFileRoute("/_authenticated/_shell/supplier-returns")({
  component: SupplierReturnsPage,
});

function SupplierReturnsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { state, loading, formatPhp, refresh } = useShopStore();
  const [tab, setTab] = useState<"orders" | "history">("orders");
  const [activeOrderRow, setActiveOrderRow] = useState<Row | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);

  const returnsQuery = useQuery({
    queryKey: ["purchase-returns-list", state.businessId],
    enabled: !!state.businessId,
    queryFn: async () => {
      const { data, error } = await db
        .from("purchase_returns")
        .select(
          "id, return_number, return_date, reason, total, status, supplier_id, purchase_order_id",
        )
        .eq("business_id", state.businessId!)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as Row[];
    },
  });

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Supplier returns" backTo="/suppliers" />
        <ShopLoadingState label="Loading supplier orders..." />
      </PageStage>
    );
  }

  const receivedOrders = state.purchaseOrders.filter((po) => po.status === "Received");
  const returnRows = returnsQuery.data ?? [];
  const supById = new Map(state.suppliers.map((s) => [s.id, s.name]));

  async function openReturnForPo(poId: string) {
    if (!state.businessId) return;
    setOpeningId(poId);
    try {
      const { data, error } = await db
        .from("purchase_orders")
        .select("*")
        .eq("id", poId)
        .eq("business_id", state.businessId)
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        toast.error("Could not load purchase order details.");
        return;
      }
      setActiveOrderRow(data as Row);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not open return dialog.");
    } finally {
      setOpeningId(null);
    }
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Supplier returns"
        subtitle="Send damaged or extra goods back to suppliers and raise supplier credits."
        backTo="/suppliers"
      />

      <FilterPills
        value={tab}
        onChange={setTab}
        options={[
          { id: "orders", label: `Received orders (${receivedOrders.length})` },
          { id: "history", label: `Past returns (${returnRows.length})` },
        ]}
      />

      {tab === "orders" ? (
        receivedOrders.length === 0 ? (
          <GroupCard className="space-y-3 p-8 text-center">
            <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-secondary text-primary">
              <Truck className="size-7" />
            </div>
            <h2 className="font-display text-lg font-extrabold text-foreground">
              No received deliveries yet
            </h2>
            <p className="mx-auto max-w-sm text-sm text-muted-foreground">
              Once a supplier delivery is marked Received under Orders to suppliers, you can start a
              return here.
            </p>
            <div>
              <PrimaryButton inline onClick={() => navigate({ to: "/purchase-orders" })}>
                Go to Orders to suppliers
              </PrimaryButton>
            </div>
          </GroupCard>
        ) : (
          <GroupCard>
            {receivedOrders.map((po) => (
              <ListRow
                key={po.id}
                onClick={() => void openReturnForPo(po.id)}
                leading={
                  <IconTile tone="amber">
                    <RotateCcw className="size-5" />
                  </IconTile>
                }
                title={`${po.supplierName} · ${po.poNumber}`}
                subtitle={`${po.date} · ${po.items.length} item line${po.items.length === 1 ? "" : "s"}`}
                trailing={
                  <StatusPill tone="blue">
                    {openingId === po.id ? "Opening..." : `Return · ${formatPhp(po.total)}`}
                  </StatusPill>
                }
                showChevron
              />
            ))}
          </GroupCard>
        )
      ) : returnRows.length === 0 ? (
        <GroupCard className="p-8 text-center">
          <p className="font-display text-base font-extrabold text-foreground">
            No supplier returns posted yet
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Completed supplier returns will appear here with credit amounts.
          </p>
        </GroupCard>
      ) : (
        <GroupCard>
          {returnRows.map((ret) => {
            const supName = ret.supplier_id
              ? (supById.get(String(ret.supplier_id)) ?? "Supplier")
              : "Supplier";
            const status = String(ret.status ?? "draft");
            return (
              <ListRow
                key={String(ret.id)}
                leading={
                  <IconTile tone={status === "posted" ? "green" : "amber"}>
                    <RotateCcw className="size-5" />
                  </IconTile>
                }
                title={`${String(ret.return_number ?? "Return")} · ${supName}`}
                subtitle={`${String(ret.return_date ?? "")}${ret.reason ? ` · ${String(ret.reason)}` : ""}`}
                trailing={
                  <StatusPill tone={status === "posted" ? "green" : "amber"}>
                    {formatPhp(Number(ret.total ?? 0))} · {status}
                  </StatusPill>
                }
              />
            );
          })}
        </GroupCard>
      )}

      <SupplierReturnDialog
        order={activeOrderRow}
        onOpenChange={(open) => {
          if (!open) {
            setActiveOrderRow(null);
            void queryClient.invalidateQueries({
              queryKey: ["purchase-returns-list", state.businessId],
            });
            refresh();
          }
        }}
      />
    </PageStage>
  );
}

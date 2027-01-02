import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { RotateCcw, ShoppingBag } from "lucide-react";

import {
  BackHeader,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  SearchField,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { SupplierReturnDialog } from "@/components/supplier-return-dialog";
import { db, type Row } from "@/lib/db";
import { useBusiness } from "@/lib/business-context";
import { useShopStore } from "@/lib/shop-store";

export const Route = createFileRoute("/_authenticated/_shell/supplier-returns")({
  component: SupplierReturnsPage,
});

function SupplierReturnsPage() {
  const { businessId } = useBusiness();
  const { state, loading, formatPhp } = useShopStore();
  const [query, setQuery] = useState("");
  const [selectedOrder, setSelectedOrder] = useState<Row | null>(null);

  const { data: dbData } = useQuery({
    queryKey: ["purchase_returns_and_orders", businessId],
    enabled: Boolean(businessId),
    queryFn: async () => {
      const [ordersRes, returnsRes] = await Promise.all([
        db
          .from("purchase_orders")
          .select("*, suppliers(name)")
          .eq("business_id", businessId)
          .in("status", ["received", "partially_received"])
          .order("created_at", { ascending: false })
          .limit(100),
        db
          .from("purchase_returns")
          .select("id, return_number, return_date, total_amount, reason, status, suppliers(name)")
          .eq("business_id", businessId)
          .order("created_at", { ascending: false })
          .limit(100),
      ]);
      return {
        orders: (ordersRes.data ?? []) as Row[],
        returns: (returnsRes.data ?? []) as Row[],
      };
    },
  });

  const returnableOrders = useMemo(() => {
    if (dbData?.orders?.length) return dbData.orders;
    return state.purchaseOrders
      .filter(
        (po) =>
          po.rawStatus === "received" ||
          po.rawStatus === "partially_received" ||
          po.status === "Received",
      )
      .map((po) => ({
        id: po.id,
        po_number: po.poNumber,
        supplier_id: po.supplierId,
        suppliers: { name: po.supplierName },
        status: po.rawStatus,
        total: po.total,
        created_at: po.rawDate ?? po.date,
      })) as Row[];
  }, [dbData?.orders, state.purchaseOrders]);

  const filteredOrders = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return returnableOrders;
    return returnableOrders.filter((o) => {
      const poNo = String(o.po_number ?? "").toLowerCase();
      const supName = String((o.suppliers as { name?: string } | null)?.name ?? "").toLowerCase();
      return poNo.includes(q) || supName.includes(q);
    });
  }, [returnableOrders, query]);

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Supplier returns" backTo="/purchase-orders" />
        <ShopLoadingState label="Loading purchase orders and returns..." />
      </PageStage>
    );
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Supplier returns"
        backTo="/purchase-orders"
        right={
          <Link
            to="/purchase-orders"
            className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-border bg-card px-3 text-xs font-bold text-foreground transition hover:bg-muted"
          >
            <ShoppingBag className="size-4 text-primary" />
            All orders
          </Link>
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="submit supplier returns" />

      <SearchField
        value={query}
        onChange={setQuery}
        placeholder="Search received POs by PO number or supplier"
      />

      <div className="space-y-2">
        <h2 className="font-display text-lg font-bold text-foreground">
          Create return from received PO
        </h2>
        <GroupCard>
          {filteredOrders.length === 0 ? (
            <div className="space-y-2 p-7 text-center">
              <RotateCcw className="mx-auto size-8 text-muted-foreground" />
              <p className="font-display text-base font-bold text-foreground">
                No received purchase orders available
              </p>
              <p className="text-sm text-muted-foreground">
                Receive a supplier purchase order first to create a supplier return.
              </p>
            </div>
          ) : (
            filteredOrders.map((po) => {
              const supName =
                String((po.suppliers as { name?: string } | null)?.name ?? "") || "Supplier";
              return (
                <ListRow
                  key={String(po.id)}
                  onClick={() => setSelectedOrder(po)}
                  leading={
                    <IconTile tone="amber">
                      <RotateCcw className="size-5" />
                    </IconTile>
                  }
                  title={`${String(po.po_number ?? "PO")} · ${supName}`}
                  subtitle={`Status: ${String(po.status ?? "received").replace(/_/g, " ")}`}
                  trailing={
                    <div className="flex flex-col items-end gap-1">
                      <span className="font-display text-sm font-extrabold tabular-nums text-foreground">
                        {formatPhp(Number(po.total ?? 0))}
                      </span>
                      <StatusPill tone="amber">Return items</StatusPill>
                    </div>
                  }
                  showChevron
                />
              );
            })
          )}
        </GroupCard>
      </div>

      {(dbData?.returns ?? []).length > 0 && (
        <div className="space-y-2">
          <h2 className="font-display text-lg font-bold text-foreground">Posted returns</h2>
          <GroupCard>
            {(dbData?.returns ?? []).map((ret) => {
              const supName =
                String((ret.suppliers as { name?: string } | null)?.name ?? "") || "Supplier";
              return (
                <ListRow
                  key={String(ret.id)}
                  leading={
                    <IconTile tone="green">
                      <RotateCcw className="size-5" />
                    </IconTile>
                  }
                  title={`${String(ret.return_number ?? "RET")} · ${supName}`}
                  subtitle={`${String(ret.reason ?? "Supplier return")} · ${String(ret.return_date ?? "")}`}
                  trailing={
                    <StatusPill tone="green" className="tabular-nums">
                      {formatPhp(Number(ret.total_amount ?? 0))}
                    </StatusPill>
                  }
                />
              );
            })}
          </GroupCard>
        </div>
      )}

      <SupplierReturnDialog
        order={selectedOrder}
        onOpenChange={(open) => {
          if (!open) setSelectedOrder(null);
        }}
      />
    </PageStage>
  );
}

import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Receipt, RotateCcw, ShoppingCart, X } from "lucide-react";
import { toast } from "sonner";

import {
  BackHeader,
  FilterPills,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  PrimaryButton,
  SearchField,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { extractErrorMessage } from "@/lib/setup-helpers";
import { useShopStore, type ShopSale } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";

export const Route = createFileRoute("/_authenticated/_shell/sales")({
  component: SalesPage,
});

type SalesFilter = "all" | "Paid" | "Pay later" | "Refunded";

function SalesPage() {
  const { state, loading, refundSale, formatPhp } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const [filter, setFilter] = useState<SalesFilter>("all");
  const [query, setQuery] = useState("");
  const [selectedSale, setSelectedSale] = useState<ShopSale | null>(null);
  const [refundReason, setRefundReason] = useState("");
  const [refunding, setRefunding] = useState(false);

  const counts = useMemo(() => {
    let paid = 0;
    let payLater = 0;
    let refunded = 0;
    let totalPaidRevenue = 0;
    for (const s of state.sales) {
      if (s.status === "Paid") {
        paid += 1;
        totalPaidRevenue += s.total;
      } else if (s.status === "Pay later") {
        payLater += 1;
        totalPaidRevenue += s.total;
      } else {
        refunded += 1;
      }
    }
    return {
      all: state.sales.length,
      paid,
      payLater,
      refunded,
      totalPaidRevenue,
    };
  }, [state.sales]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.sales.filter((sale) => {
      if (filter !== "all" && sale.status !== filter) return false;
      if (!q) return true;
      return (
        sale.receiptNo.toLowerCase().includes(q) ||
        sale.customerName.toLowerCase().includes(q) ||
        sale.cashierName.toLowerCase().includes(q) ||
        sale.method.toLowerCase().includes(q) ||
        sale.items.some((line) => line.name.toLowerCase().includes(q))
      );
    });
  }, [state.sales, filter, query]);

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Sales" backTo="/money" />
        <ShopLoadingState label="Loading sales history..." />
      </PageStage>
    );
  }

  async function handleRefund(sale: ShopSale) {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    setRefunding(true);
    try {
      await refundSale(sale.id, refundReason.trim() || undefined);
      toast.success(`Refunded ${sale.receiptNo}`);
      setSelectedSale(null);
      setRefundReason("");
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not refund sale."));
    } finally {
      setRefunding(false);
    }
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Sales"
        backTo="/money"
        right={
          <Link
            to="/pos"
            className="inline-flex h-10 items-center gap-1.5 rounded-[10px] bg-primary px-3.5 text-xs font-bold text-primary-foreground shadow-sm transition hover:bg-primary/90"
          >
            <ShoppingCart className="size-4" />
            New sale
          </Link>
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="refund sales" />

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        <GroupCard className="p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
            Total sales
          </p>
          <p className="mt-1 font-display text-xl font-extrabold tabular-nums text-foreground">
            {formatPhp(counts.totalPaidRevenue)}
          </p>
        </GroupCard>
        <GroupCard className="p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
            Orders
          </p>
          <p className="mt-1 font-display text-xl font-extrabold tabular-nums text-foreground">
            {counts.paid + counts.payLater}
          </p>
        </GroupCard>
        <GroupCard className="col-span-2 p-3.5 sm:col-span-1">
          <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
            Pay later
          </p>
          <p className="mt-1 font-display text-xl font-extrabold tabular-nums text-amber-600 dark:text-amber-400">
            {counts.payLater}
          </p>
        </GroupCard>
      </div>

      <SearchField
        value={query}
        onChange={setQuery}
        placeholder="Search receipt, customer, cashier, or item"
      />

      <FilterPills<SalesFilter>
        singleRow
        value={filter}
        onChange={setFilter}
        options={[
          { id: "all", label: `All (${counts.all})` },
          { id: "Paid", label: `Paid (${counts.paid})` },
          { id: "Pay later", label: `Pay later (${counts.payLater})` },
          { id: "Refunded", label: `Refunded (${counts.refunded})` },
        ]}
      />

      <GroupCard>
        {filtered.length === 0 ? (
          <div className="space-y-3 p-8 text-center">
            <Receipt className="mx-auto size-8 text-muted-foreground" />
            <h2 className="font-display text-base font-bold text-foreground">
              {state.sales.length === 0 ? "No sales recorded yet" : "No matching sales"}
            </h2>
          </div>
        ) : (
          filtered.map((sale) => {
            const tone =
              sale.status === "Paid" ? "green" : sale.status === "Pay later" ? "amber" : "red";
            return (
              <ListRow
                key={sale.id}
                onClick={() => {
                  setSelectedSale(sale);
                  setRefundReason("");
                }}
                leading={
                  <IconTile tone={tone === "red" ? "red" : tone === "amber" ? "amber" : "blue"}>
                    <Receipt className="size-5" />
                  </IconTile>
                }
                title={`${sale.receiptNo} · ${sale.customerName}`}
                subtitle={`${sale.items.length} item${sale.items.length === 1 ? "" : "s"} · ${sale.method} · ${sale.timeLabel}`}
                trailing={
                  <div className="flex flex-col items-end gap-1">
                    <span className="font-display text-sm font-extrabold tabular-nums text-foreground">
                      {formatPhp(sale.total)}
                    </span>
                    <StatusPill tone={tone}>{sale.status}</StatusPill>
                  </div>
                }
                showChevron
              />
            );
          })
        )}
      </GroupCard>

      {selectedSale && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-[20px] border-t border-border/80 bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl sm:rounded-[16px] sm:border sm:p-5">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-xl font-bold text-foreground">
                  {selectedSale.receiptNo}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {selectedSale.customerName} · {selectedSale.timeLabel} · Cashier:{" "}
                  {selectedSale.cashierName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedSale(null)}
                aria-label="Close modal"
                className="grid size-10 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted"
              >
                <X className="size-5" />
              </button>
            </div>

            <div className="space-y-4">
              <GroupCard className="divide-y divide-divider p-4">
                {selectedSale.items.map((line, idx) => (
                  <div
                    key={`${line.itemId}-${idx}`}
                    className="flex items-center justify-between py-2"
                  >
                    <div className="min-w-0 pr-3">
                      <p className="text-sm font-bold text-foreground">{line.name}</p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {line.qty} {line.unit || "pc"} × {formatPhp(line.price)}
                      </p>
                    </div>
                    <span className="font-display text-sm font-extrabold tabular-nums text-foreground">
                      {formatPhp(line.qty * line.price)}
                    </span>
                  </div>
                ))}
                <div className="space-y-1 pt-3 text-xs text-muted-foreground">
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span className="tabular-nums">{formatPhp(selectedSale.subtotal)}</span>
                  </div>
                  {selectedSale.discountAmount > 0 && (
                    <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                      <span>Discount {selectedSale.discountLabel ?? ""}</span>
                      <span className="tabular-nums">
                        -{formatPhp(selectedSale.discountAmount)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between pt-1 text-base font-extrabold text-foreground">
                    <span>Total ({selectedSale.method})</span>
                    <span className="tabular-nums">{formatPhp(selectedSale.total)}</span>
                  </div>
                </div>
              </GroupCard>

              {selectedSale.status !== "Refunded" && (
                <div className="space-y-3 rounded-2xl border border-border bg-card p-4">
                  <label className="text-xs font-semibold text-muted-foreground">
                    Refund reason (optional)
                  </label>
                  <input
                    type="text"
                    value={refundReason}
                    onChange={(e) => setRefundReason(e.target.value)}
                    placeholder="e.g. Customer returned item"
                    className="h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                  />
                  <PrimaryButton
                    type="button"
                    disabled={isReadOnly || refunding}
                    onClick={() => void handleRefund(selectedSale)}
                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  >
                    <RotateCcw className="size-4" />
                    {refunding ? "Refunding..." : "Refund sale & restore stock"}
                  </PrimaryButton>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </PageStage>
  );
}

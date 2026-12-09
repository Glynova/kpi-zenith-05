import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Receipt, RotateCcw } from "lucide-react";
import { toast } from "sonner";

import {
  ActionBar,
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
import { useShopStore, type ShopSale } from "@/lib/shop-store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/sales")({
  component: SalesHistoryPage,
});

function SalesHistoryPage() {
  const { state, loading, refundSale, formatPhp } = useShopStore();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "Paid" | "Pay later" | "Refunded">("all");
  const [selected, setSelected] = useState<ShopSale | null>(null);
  const [refundMode, setRefundMode] = useState(false);
  const [refundMethod, setRefundMethod] = useState<"Cash" | "GCash">("Cash");
  const [refundReason, setRefundReason] = useState("Customer changed mind");
  const [refunding, setRefunding] = useState(false);

  if (loading) {
    return <ShopLoadingState label="Loading sales history..." />;
  }

  const filtered = state.sales.filter((s) => {
    if (filter !== "all" && s.status !== filter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      s.receiptNo.toLowerCase().includes(q) ||
      s.customerName.toLowerCase().includes(q) ||
      s.items.some((i) => i.name.toLowerCase().includes(q))
    );
  });

  if (selected && refundMode) {
    return (
      <PageStage size="narrow">
        <BackHeader
          title="Refund"
          subtitle={`Receipt ${selected.receiptNo} · ${selected.customerName}`}
          onBack={() => setRefundMode(false)}
        />

        <GroupCard className="space-y-4 p-5">
          <div>
            <p className="text-xs font-semibold text-muted-foreground">Give money back via</p>
            <div className="mt-2 grid grid-cols-2 gap-2.5">
              {(["Cash", "GCash"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setRefundMethod(m)}
                  className={cn(
                    "h-12 rounded-2xl text-sm font-semibold",
                    refundMethod === m
                      ? "bg-pill-active text-pill-active-foreground"
                      : "bg-muted text-muted-foreground hover:text-foreground",
                  )}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-muted-foreground">Reason</label>
            <input
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-sm text-foreground"
            />
          </div>
        </GroupCard>

        <ActionBar>
          <PrimaryButton
            inline
            variant="danger"
            disabled={refunding}
            onClick={async () => {
              setRefunding(true);
              try {
                await refundSale(selected.id, `${refundMethod}: ${refundReason}`);
                toast.success(`Refunded ${formatPhp(selected.total)}`);
                setRefundMode(false);
                setSelected(null);
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Could not refund sale.");
              } finally {
                setRefunding(false);
              }
            }}
          >
            {refunding ? "Refunding..." : `Give ${formatPhp(selected.total)} back`}
          </PrimaryButton>
        </ActionBar>
      </PageStage>
    );
  }

  if (selected) {
    return (
      <PageStage size="balanced">
        <BackHeader
          title={`Sale ${selected.receiptNo}`}
          subtitle={`${selected.timeLabel} · ${selected.cashierName}`}
          onBack={() => setSelected(null)}
          right={
            <StatusPill
              tone={
                selected.status === "Paid"
                  ? "green"
                  : selected.status === "Refunded"
                    ? "red"
                    : "amber"
              }
            >
              {selected.status}
            </StatusPill>
          }
        />

        <div className="grid gap-5 md:grid-cols-[0.82fr_1.18fr] md:items-start">
          <div className="space-y-4">
            <div className="shop-navy-card p-6 text-center">
              <p className="text-xs text-white/70">{selected.method}</p>
              <p className="shop-hero-fluid mt-1 font-display font-extrabold tabular-nums">
                {formatPhp(selected.total)}
              </p>
              <p className="mt-1 text-xs text-white/75">{selected.customerName}</p>
            </div>

            {selected.status !== "Refunded" && !selected.queuedOffline && (
              <ActionBar align="start">
                <PrimaryButton inline variant="white" onClick={() => setRefundMode(true)}>
                  <RotateCcw className="size-4 text-destructive" />
                  Refund this sale
                </PrimaryButton>
              </ActionBar>
            )}
          </div>

          <GroupCard>
            {selected.items.length === 0 ? (
              <div className="p-6 text-center text-sm text-muted-foreground">
                No line items recorded on this receipt.
              </div>
            ) : (
              selected.items.map((line, i) => (
                <ListRow
                  key={i}
                  title={line.name}
                  subtitle={`${line.qty} × ${formatPhp(line.price)}`}
                  trailing={
                    <span className="font-display text-sm font-bold tabular-nums">
                      {formatPhp(line.qty * line.price)}
                    </span>
                  }
                />
              ))
            )}
          </GroupCard>
        </div>
      </PageStage>
    );
  }

  return (
    <PageStage size="balanced">
      <BackHeader title="Sales history" subtitle="Every receipt you rang up." backTo="/dashboard" />

      <SearchField value={search} onChange={setSearch} placeholder="Search receipt or item" />

      <FilterPills
        value={filter}
        onChange={setFilter}
        options={[
          { id: "all", label: `All ${state.sales.length}` },
          { id: "Paid", label: "Paid" },
          { id: "Pay later", label: "Pay later" },
          { id: "Refunded", label: "Refunded" },
        ]}
      />

      <GroupCard>
        {filtered.length === 0 ? (
          <div className="p-7 text-center">
            <p className="font-display text-base font-bold text-foreground">No sales recorded</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {state.sales.length === 0
                ? "Completed POS sales will show up here."
                : "No sales match your current filter."}
            </p>
          </div>
        ) : (
          filtered.map((sale) => (
            <ListRow
              key={sale.id}
              onClick={() => setSelected(sale)}
              leading={
                <IconTile
                  tone={
                    sale.status === "Refunded"
                      ? "red"
                      : sale.status === "Pay later"
                        ? "amber"
                        : "green"
                  }
                >
                  <Receipt className="size-5" />
                </IconTile>
              }
              title={`${sale.receiptNo} · ${sale.customerName}`}
              subtitle={`${sale.timeLabel} · ${sale.method}`}
              trailing={
                <div className="text-right">
                  <p className="font-display text-[15px] font-bold tabular-nums text-foreground">
                    {formatPhp(sale.total)}
                  </p>
                  {sale.status !== "Paid" && (
                    <StatusPill tone={sale.status === "Refunded" ? "red" : "amber"}>
                      {sale.status}
                    </StatusPill>
                  )}
                </div>
              }
              showChevron
            />
          ))
        )}
      </GroupCard>
    </PageStage>
  );
}

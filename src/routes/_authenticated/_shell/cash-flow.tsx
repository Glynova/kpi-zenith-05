import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";

import {
  BackHeader,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  PrimaryButton,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useShopStore, type ExpenseEntry, type ShopSale } from "@/lib/shop-store";

export const Route = createFileRoute("/_authenticated/_shell/cash-flow")({
  component: CashFlowPage,
});

type CashFlowSelection =
  { kind: "sale"; sale: ShopSale } | { kind: "expense"; expense: ExpenseEntry };

function CashFlowPage() {
  const navigate = useNavigate();
  const { state, loading, formatPhp } = useShopStore();
  const [selected, setSelected] = useState<CashFlowSelection | null>(null);

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Cash flow" backTo="/money" />
        <ShopLoadingState />
      </PageStage>
    );
  }

  const totalIn = state.sales
    .filter((s) => s.status !== "Refunded")
    .reduce((sum, s) => sum + s.total, 0);
  const totalOut = state.expenses.reduce((sum, e) => sum + e.amount, 0);
  const net = totalIn - totalOut;

  const entries = [
    ...state.sales
      .filter((s) => s.status !== "Refunded")
      .slice(0, 15)
      .map((s) => ({
        key: `sale-${s.id}`,
        in: true,
        title: `Sale ${s.receiptNo} (${s.method})`,
        subtitle: `${s.customerName} · ${s.timeLabel}`,
        amount: s.total,
        selection: { kind: "sale", sale: s } as CashFlowSelection,
      })),
    ...state.expenses.slice(0, 15).map((e) => ({
      key: `expense-${e.id}`,
      in: false,
      title: e.title,
      subtitle: `${e.category} · ${e.date}`,
      amount: e.amount,
      selection: { kind: "expense", expense: e } as CashFlowSelection,
    })),
  ];

  return (
    <PageStage size="balanced">
      <BackHeader title="Cash flow" subtitle="Money coming in and going out." backTo="/money" />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <GroupCard className="p-4 sm:p-5">
          <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">In</p>
          <p className="mt-1 font-display text-xl font-bold tabular-nums text-foreground">
            {formatPhp(totalIn)}
          </p>
        </GroupCard>
        <GroupCard className="p-4 sm:p-5">
          <p className="text-xs font-semibold text-destructive">Out</p>
          <p className="mt-1 font-display text-xl font-bold tabular-nums text-foreground">
            {formatPhp(totalOut)}
          </p>
        </GroupCard>
        <div className="shop-navy-card p-4 sm:p-5">
          <p className="text-xs font-semibold text-white/75">Left over</p>
          <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#E0A32E]">
            {formatPhp(net)}
          </p>
        </div>
      </div>

      {entries.length === 0 ? (
        <GroupCard className="p-8 text-center">
          <p className="font-display text-lg font-bold text-foreground">No cash activity yet</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Completed sales and shop expenses appear here automatically.
          </p>
        </GroupCard>
      ) : (
        <GroupCard>
          {entries.map((entry) => (
            <ListRow
              key={entry.key}
              onClick={() => setSelected(entry.selection)}
              leading={
                <IconTile tone={entry.in ? "green" : "red"}>
                  {entry.in ? (
                    <ArrowDownLeft className="size-5" />
                  ) : (
                    <ArrowUpRight className="size-5" />
                  )}
                </IconTile>
              }
              title={entry.title}
              subtitle={entry.subtitle}
              trailing={
                <span
                  className={
                    entry.in
                      ? "font-display text-[15px] font-bold tabular-nums text-emerald-700 dark:text-emerald-400"
                      : "font-display text-[15px] font-bold tabular-nums text-destructive"
                  }
                >
                  {entry.in ? "+" : "-"}
                  {formatPhp(entry.amount)}
                </span>
              }
              showChevron
            />
          ))}
        </GroupCard>
      )}

      <Sheet open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
          {selected?.kind === "sale" && (
            <div className="space-y-5">
              <SheetHeader className="text-left">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusPill tone={selected.sale.status === "Pay later" ? "amber" : "green"}>
                    {selected.sale.status}
                  </StatusPill>
                  <span className="text-xs font-semibold text-muted-foreground">
                    {selected.sale.method}
                  </span>
                </div>
                <SheetTitle className="font-display text-xl font-bold">
                  Sale {selected.sale.receiptNo}
                </SheetTitle>
                <SheetDescription>
                  {selected.sale.customerName} · {selected.sale.timeLabel}
                </SheetDescription>
              </SheetHeader>

              <GroupCard className="p-4">
                <p className="text-xs font-semibold text-muted-foreground">Total received</p>
                <p className="mt-1 font-display text-3xl font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400">
                  +{formatPhp(selected.sale.total)}
                </p>
                {selected.sale.cashierName && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Cashier: {selected.sale.cashierName}
                  </p>
                )}
              </GroupCard>

              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  Items ({selected.sale.items.length})
                </h3>
                <GroupCard>
                  {selected.sale.items.length === 0 ? (
                    <div className="p-4 text-sm text-muted-foreground">No line items recorded.</div>
                  ) : (
                    selected.sale.items.map((item, idx) => (
                      <div
                        key={`${item.name}-${idx}`}
                        className="flex items-center justify-between gap-3 px-4 py-3"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-foreground">
                            {item.name}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {item.qty} × {formatPhp(item.price)}
                          </p>
                        </div>
                        <span className="shrink-0 font-display text-sm font-bold tabular-nums text-foreground">
                          {formatPhp(item.qty * item.price)}
                        </span>
                      </div>
                    ))
                  )}
                </GroupCard>
              </div>

              <PrimaryButton
                inline
                onClick={() => {
                  setSelected(null);
                  navigate({ to: "/sales" });
                }}
              >
                View in Sales history
              </PrimaryButton>
            </div>
          )}

          {selected?.kind === "expense" && (
            <div className="space-y-5">
              <SheetHeader className="text-left">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusPill tone="amber">{selected.expense.category}</StatusPill>
                  <span className="text-xs font-semibold text-muted-foreground">
                    {selected.expense.paidWith}
                  </span>
                </div>
                <SheetTitle className="font-display text-xl font-bold">
                  {selected.expense.title}
                </SheetTitle>
                <SheetDescription>{selected.expense.date}</SheetDescription>
              </SheetHeader>

              <GroupCard className="p-4">
                <p className="text-xs font-semibold text-muted-foreground">Amount spent</p>
                <p className="mt-1 font-display text-3xl font-extrabold tabular-nums text-destructive">
                  -{formatPhp(selected.expense.amount)}
                </p>
              </GroupCard>

              <GroupCard className="space-y-3 p-4">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="text-muted-foreground">Category</span>
                  <span className="font-semibold text-foreground">{selected.expense.category}</span>
                </div>
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="text-muted-foreground">Paid with</span>
                  <span className="font-semibold text-foreground">{selected.expense.paidWith}</span>
                </div>
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="text-muted-foreground">Date</span>
                  <span className="font-semibold text-foreground">{selected.expense.date}</span>
                </div>
                {selected.expense.note && (
                  <div className="border-t border-border pt-3">
                    <p className="text-xs font-semibold text-muted-foreground">Note</p>
                    <p className="mt-1 text-sm text-foreground">{selected.expense.note}</p>
                  </div>
                )}
              </GroupCard>

              <PrimaryButton
                inline
                onClick={() => {
                  setSelected(null);
                  navigate({ to: "/expenses" });
                }}
              >
                View in Expenses
              </PrimaryButton>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </PageStage>
  );
}

import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";

import { InlineStatus, KpiStrip, LedgerRow, LedgerSurface } from "@/components/financial-ui";
import { BackHeader, PageStage, ShopLoadingState } from "@/components/shop-ui";
import { Button } from "@/components/ui/button";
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

      <KpiStrip
        columns={3}
        items={[
          { id: "in", label: "Money in", value: formatPhp(totalIn), tone: "nominal" },
          { id: "out", label: "Money out", value: formatPhp(totalOut), tone: "danger" },
          {
            id: "net",
            label: "Net balance",
            value: formatPhp(net),
            tone: net >= 0 ? "nominal" : "danger",
          },
        ]}
      />

      {entries.length === 0 ? (
        <LedgerSurface className="p-8 text-center">
          <p className="text-base font-semibold text-foreground">No cash activity yet</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Completed sales and shop expenses appear here automatically.
          </p>
        </LedgerSurface>
      ) : (
        <LedgerSurface divided>
          {entries.map((entry) => (
            <LedgerRow
              key={entry.key}
              onClick={() => setSelected(entry.selection)}
              leading={
                entry.in ? (
                  <ArrowDownLeft className="size-4 text-emerald-700 dark:text-emerald-400" />
                ) : (
                  <ArrowUpRight className="size-4 text-destructive" />
                )
              }
              title={entry.title}
              subtitle={entry.subtitle}
              trailing={
                <span
                  className={
                    entry.in
                      ? "text-sm font-semibold tabular-nums text-emerald-700 dark:text-emerald-400"
                      : "text-sm font-semibold tabular-nums text-destructive"
                  }
                >
                  {entry.in ? "+" : "-"}
                  {formatPhp(entry.amount)}
                </span>
              }
              showChevron
            />
          ))}
        </LedgerSurface>
      )}

      <Sheet open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
          {selected?.kind === "sale" && (
            <div className="space-y-5">
              <SheetHeader className="text-left">
                <div className="flex flex-wrap items-center gap-2">
                  <InlineStatus tone={selected.sale.status === "Pay later" ? "warning" : "nominal"}>
                    {selected.sale.status}
                  </InlineStatus>
                  <span className="text-xs text-muted-foreground">· {selected.sale.method}</span>
                </div>
                <SheetTitle className="font-display text-xl font-semibold">
                  Sale {selected.sale.receiptNo}
                </SheetTitle>
                <SheetDescription>
                  {selected.sale.customerName} · {selected.sale.timeLabel}
                </SheetDescription>
              </SheetHeader>

              <LedgerSurface className="p-4">
                <p className="text-xs font-medium text-muted-foreground">Total received</p>
                <p className="mt-1 font-display text-2xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                  +{formatPhp(selected.sale.total)}
                </p>
                {selected.sale.cashierName && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Cashier: {selected.sale.cashierName}
                  </p>
                )}
              </LedgerSurface>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Items ({selected.sale.items.length})
                </h3>
                <LedgerSurface divided>
                  {selected.sale.items.length === 0 ? (
                    <div className="p-4 text-sm text-muted-foreground">No line items recorded.</div>
                  ) : (
                    selected.sale.items.map((item, idx) => (
                      <div
                        key={`${item.name}-${idx}`}
                        className="flex items-center justify-between gap-3 px-4 py-3"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground">
                            {item.name}
                          </p>
                          <p className="text-xs text-muted-foreground tabular-nums">
                            {item.qty} × {formatPhp(item.price)}
                          </p>
                        </div>
                        <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
                          {formatPhp(item.qty * item.price)}
                        </span>
                      </div>
                    ))
                  )}
                </LedgerSurface>
              </div>

              <Button
                type="button"
                onClick={() => {
                  setSelected(null);
                  navigate({ to: "/sales" });
                }}
                className="rounded-lg"
              >
                View in Sales history
              </Button>
            </div>
          )}

          {selected?.kind === "expense" && (
            <div className="space-y-5">
              <SheetHeader className="text-left">
                <div className="flex flex-wrap items-center gap-2">
                  <InlineStatus tone="warning">{selected.expense.category}</InlineStatus>
                  <span className="text-xs text-muted-foreground">
                    · {selected.expense.paidWith}
                  </span>
                </div>
                <SheetTitle className="font-display text-xl font-semibold">
                  {selected.expense.title}
                </SheetTitle>
                <SheetDescription>{selected.expense.date}</SheetDescription>
              </SheetHeader>

              <LedgerSurface className="p-4">
                <p className="text-xs font-medium text-muted-foreground">Amount spent</p>
                <p className="mt-1 font-display text-2xl font-semibold tabular-nums text-destructive">
                  -{formatPhp(selected.expense.amount)}
                </p>
              </LedgerSurface>

              <LedgerSurface divided>
                <div className="flex items-center justify-between gap-2 px-4 py-3 text-sm">
                  <span className="text-muted-foreground">Category</span>
                  <span className="font-medium text-foreground">{selected.expense.category}</span>
                </div>
                <div className="flex items-center justify-between gap-2 px-4 py-3 text-sm">
                  <span className="text-muted-foreground">Paid with</span>
                  <span className="font-medium text-foreground">{selected.expense.paidWith}</span>
                </div>
                <div className="flex items-center justify-between gap-2 px-4 py-3 text-sm">
                  <span className="text-muted-foreground">Date</span>
                  <span className="font-medium text-foreground">{selected.expense.date}</span>
                </div>
                {selected.expense.note && (
                  <div className="px-4 py-3">
                    <p className="text-xs font-medium text-muted-foreground">Note</p>
                    <p className="mt-1 text-sm text-foreground">{selected.expense.note}</p>
                  </div>
                )}
              </LedgerSurface>

              <Button
                type="button"
                onClick={() => {
                  setSelected(null);
                  navigate({ to: "/expenses" });
                }}
                className="rounded-lg"
              >
                View in Expenses
              </Button>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </PageStage>
  );
}

import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowDownLeft, ArrowUpRight, Receipt } from "lucide-react";

import {
  FlatNavLinks,
  InlineStatus,
  KpiStrip,
  LedgerRow,
  LedgerSurface,
} from "@/components/financial-ui";
import { ShopLoadingState } from "@/components/shop-ui";
import { Button } from "@/components/ui/button";
import { useShopStore } from "@/lib/shop-store";

export const Route = createFileRoute("/_authenticated/_shell/money")({
  component: MoneyPage,
});

function MoneyPage() {
  const navigate = useNavigate();
  const { state, loading, formatPhp } = useShopStore();

  if (loading) {
    return <ShopLoadingState label="Loading money totals..." />;
  }

  const todayStr = new Date().toISOString().slice(0, 10);
  const moneyInToday = state.sales
    .filter((s) => s.status !== "Refunded" && s.createdAt.slice(0, 10) === todayStr)
    .reduce((sum, s) => sum + s.total, 0);

  const moneyOutToday = state.expenses
    .filter((e) => (e.createdAt ? e.createdAt.slice(0, 10) === todayStr : e.date.includes("Today")))
    .reduce((sum, e) => sum + e.amount, 0);

  const owedToYou = state.customers.reduce((s, c) => s + c.balanceOwed, 0);
  const billsToPay = state.bills
    .filter((b) => b.status !== "Paid")
    .reduce((s, b) => s + b.amount, 0);

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="shop-title-fluid font-display font-semibold text-balance text-foreground">
              Money
            </h1>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Daily cash movement, open balances, and recent expenses.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate({ to: "/expenses" })}
              className="rounded-lg"
            >
              <Receipt className="size-4" />
              Add expense
            </Button>
            <Button
              type="button"
              onClick={() => navigate({ to: "/receivables" })}
              className="rounded-lg"
            >
              <ArrowDownLeft className="size-4" />
              Get paid
            </Button>
          </div>
        </div>

        <FlatNavLinks
          links={[
            { to: "/cash-drawer", label: "Cash drawer" },
            { to: "/cash-flow", label: "Cash flow" },
            { to: "/invoices", label: "Invoices" },
            { to: "/tax", label: "Receipts & tax" },
            { to: "/reports", label: "Reports" },
          ]}
        />
      </div>

      <KpiStrip
        columns={2}
        items={[
          {
            id: "in-today",
            label: "Money in today",
            value: formatPhp(moneyInToday),
            tone: "nominal",
          },
          {
            id: "out-today",
            label: "Money out today",
            value: formatPhp(moneyOutToday),
            tone: "danger",
          },
        ]}
      />

      <div className="grid gap-6 md:grid-cols-2 md:items-start">
        <div className="min-w-0 space-y-2.5">
          <h2 className="text-sm font-semibold text-foreground">Receivables &amp; payables</h2>
          <LedgerSurface divided>
            <LedgerRow
              onClick={() => navigate({ to: "/receivables" })}
              leading={<ArrowDownLeft className="size-4" />}
              title="Owed to you"
              subtitle={`${state.customers.filter((c) => c.balanceOwed > 0).length} customers with balances`}
              trailing={
                <InlineStatus tone={owedToYou > 0 ? "warning" : "muted"}>
                  {formatPhp(owedToYou)} · Collect
                </InlineStatus>
              }
              showChevron
            />
            <LedgerRow
              onClick={() => navigate({ to: "/payables" })}
              leading={<ArrowUpRight className="size-4" />}
              title="Bills to pay"
              subtitle={`${state.bills.filter((b) => b.status !== "Paid").length} bills waiting`}
              trailing={
                <InlineStatus tone={billsToPay > 0 ? "danger" : "muted"}>
                  {formatPhp(billsToPay)} · Pay
                </InlineStatus>
              }
              showChevron
            />
          </LedgerSurface>
        </div>

        <div className="min-w-0 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-foreground">Latest expenses</h2>
            <Link to="/cash-flow" className="text-xs font-semibold text-primary hover:underline">
              See all
            </Link>
          </div>
          <LedgerSurface divided>
            {state.expenses.length === 0 ? (
              <div className="p-6 text-center">
                <p className="text-sm font-semibold text-foreground">No expenses yet</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Recorded shop expenses will show up here.
                </p>
              </div>
            ) : (
              state.expenses
                .slice(0, 5)
                .map((exp) => (
                  <LedgerRow
                    key={exp.id}
                    onClick={() => navigate({ to: "/expenses" })}
                    leading={<Receipt className="size-4" />}
                    title={exp.title}
                    subtitle={`${exp.date} · ${exp.paidWith}`}
                    trailing={
                      <span className="text-sm font-semibold tabular-nums text-destructive">
                        -{formatPhp(exp.amount)}
                      </span>
                    }
                  />
                ))
            )}
          </LedgerSurface>
        </div>
      </div>
    </div>
  );
}

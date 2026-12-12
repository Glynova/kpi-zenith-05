import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Award, LineChart, Receipt, ScrollText, Wallet } from "lucide-react";

import {
  BackHeader,
  FilterPills,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { useShopStore } from "@/lib/shop-store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/reports")({
  component: ReportsPage,
});

function ReportsPage() {
  const { state, loading, formatPhp } = useShopStore();
  const [period, setPeriod] = useState<"today" | "week" | "month">("week");

  const { salesTotal, spentTotal, orderCount, bestSellers } = useMemo(() => {
    const now = new Date();
    const todayKey = now.toISOString().slice(0, 10);
    const monthKey = now.toISOString().slice(0, 7);
    const weekStart = new Date(now);
    weekStart.setDate(weekStart.getDate() - 6);
    const weekStartKey = weekStart.toISOString().slice(0, 10);

    const inPeriod = (iso?: string) => {
      if (!iso) return false;
      const d = iso.slice(0, 10);
      if (period === "today") return d === todayKey;
      if (period === "week") return d >= weekStartKey;
      return iso.slice(0, 7) === monthKey;
    };

    const filteredSales = state.sales.filter(
      (s) => s.status !== "Refunded" && inPeriod(s.createdAt),
    );
    const filteredExpenses = state.expenses.filter((e) => inPeriod(e.createdAt));

    const itemTotals = new Map<string, { name: string; qty: number; total: number }>();
    for (const s of filteredSales) {
      for (const line of s.items) {
        const cur = itemTotals.get(line.name) ?? { name: line.name, qty: 0, total: 0 };
        cur.qty += line.qty;
        cur.total += line.qty * line.price;
        itemTotals.set(line.name, cur);
      }
    }

    return {
      salesTotal: filteredSales.reduce((sum, s) => sum + s.total, 0),
      spentTotal: filteredExpenses.reduce((sum, e) => sum + e.amount, 0),
      orderCount: filteredSales.length,
      bestSellers: Array.from(itemTotals.values())
        .sort((a, b) => b.total - a.total)
        .slice(0, 6),
    };
  }, [state.sales, state.expenses, period]);

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Reports" backTo="/more" />
        <ShopLoadingState />
      </PageStage>
    );
  }

  const leftOver = salesTotal - spentTotal;
  const maxBar = Math.max(...state.weeklySales.map((d) => d.amount), 1);

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Reports"
        subtitle="See how much came in, what you spent, and what is left over."
        backTo="/more"
      />

      <div className="flex flex-wrap items-center gap-2">
        <Link
          to="/analytics"
          className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full bg-card px-3.5 text-xs font-semibold text-foreground ring-1 ring-border hover:bg-muted/60"
        >
          <LineChart className="size-3.5 text-primary dark:text-blue-400" />
          Insights
        </Link>
        <Link
          to="/cash-flow"
          className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full bg-card px-3.5 text-xs font-semibold text-foreground ring-1 ring-border hover:bg-muted/60"
        >
          <Wallet className="size-3.5 text-primary dark:text-blue-400" />
          Cash flow
        </Link>
        <Link
          to="/audit-logs"
          className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full bg-card px-3.5 text-xs font-semibold text-foreground ring-1 ring-border hover:bg-muted/60"
        >
          <ScrollText className="size-3.5 text-primary dark:text-blue-400" />
          Activity
        </Link>
        <Link
          to="/tax"
          className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full bg-card px-3.5 text-xs font-semibold text-foreground ring-1 ring-border hover:bg-muted/60"
        >
          <Receipt className="size-3.5 text-primary dark:text-blue-400" />
          Receipts & tax
        </Link>
      </div>

      <FilterPills
        value={period}
        onChange={setPeriod}
        options={[
          { id: "today", label: "Today" },
          { id: "week", label: "This week" },
          { id: "month", label: "This month" },
        ]}
      />

      <div className="grid gap-5 md:grid-cols-2 md:items-start">
        <div className="space-y-4">
          <div className="shop-navy-card p-6">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-xs text-white/75">Total sales</p>
                <p className="mt-1 font-display text-3xl font-extrabold tabular-nums">
                  {formatPhp(salesTotal)}
                </p>
              </div>
              <StatusPill tone="blue">
                {orderCount} {orderCount === 1 ? "sale" : "sales"}
              </StatusPill>
            </div>

            <div className="mt-6 grid grid-cols-7 items-end gap-2">
              {state.weeklySales.map((bar, idx) => {
                const pct =
                  bar.amount === 0 ? 8 : Math.max(16, Math.round((bar.amount / maxBar) * 100));
                const isToday = idx === state.weeklySales.length - 1;
                return (
                  <div key={`${bar.day}-${idx}`} className="flex flex-col items-center gap-1.5">
                    <div className="flex h-24 w-full items-end">
                      <div
                        className={cn(
                          "w-full rounded-t-lg",
                          bar.amount === 0
                            ? "bg-white/15"
                            : isToday
                              ? "bg-[#E0A32E]"
                              : "bg-[#1E40FF]",
                        )}
                        style={{ height: `${pct}%` }}
                      />
                    </div>
                    <span className="text-[11px] text-white/70">{bar.day}</span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <GroupCard className="p-5">
              <p className="text-xs font-semibold text-muted-foreground">Expenses recorded</p>
              <p className="mt-1 font-display text-2xl font-bold tabular-nums text-destructive">
                {formatPhp(spentTotal)}
              </p>
            </GroupCard>
            <GroupCard className="p-5">
              <p className="text-xs font-semibold text-muted-foreground">Left over</p>
              <p
                className={cn(
                  "mt-1 font-display text-2xl font-bold tabular-nums",
                  leftOver >= 0 ? "text-emerald-700 dark:text-emerald-400" : "text-destructive",
                )}
              >
                {formatPhp(leftOver)}
              </p>
            </GroupCard>
          </div>
        </div>

        <div className="space-y-2.5">
          <h2 className="font-display text-lg font-bold text-foreground">Best sellers</h2>
          {bestSellers.length === 0 ? (
            <GroupCard className="p-8 text-center">
              <p className="font-display text-base font-bold text-foreground">
                No sales in this period yet
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                Complete sales at the register to see top-selling items here.
              </p>
            </GroupCard>
          ) : (
            <GroupCard>
              {bestSellers.map((best, idx) => (
                <ListRow
                  key={best.name}
                  leading={
                    <IconTile tone={idx === 0 ? "amber" : "blue"}>
                      <Award className="size-5" />
                    </IconTile>
                  }
                  title={best.name}
                  subtitle={`${best.qty} sold`}
                  trailing={
                    <span className="font-display text-sm font-bold tabular-nums text-foreground">
                      {formatPhp(best.total)}
                    </span>
                  }
                />
              ))}
            </GroupCard>
          )}
        </div>
      </div>
    </PageStage>
  );
}

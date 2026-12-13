import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";

import {
  FlatNavLinks,
  KpiStrip,
  LedgerRow,
  LedgerSurface,
  SegmentedBar,
} from "@/components/financial-ui";
import { BackHeader, PageStage, ShopLoadingState } from "@/components/shop-ui";
import {
  addCalendarDays,
  dateInTimeZone,
  DEFAULT_BUSINESS_TIMEZONE,
  isoDateKey,
} from "@/lib/date-range";
import { useShopStore } from "@/lib/shop-store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/reports")({
  component: ReportsPage,
});

function ReportsPage() {
  const { state, loading, formatPhp } = useShopStore();
  const [period, setPeriod] = useState<"today" | "week" | "month">("week");

  const { salesTotal, spentTotal, orderCount, bestSellers } = useMemo(() => {
    const tz = state.timezone || DEFAULT_BUSINESS_TIMEZONE;
    const todayKey = dateInTimeZone(new Date(), tz);
    const monthKey = todayKey.slice(0, 7);
    const weekStartKey = addCalendarDays(todayKey, -6);

    const inPeriod = (iso?: string) => {
      const d = isoDateKey(iso, tz);
      if (!d) return false;
      if (period === "today") return d === todayKey;
      if (period === "week") return d >= weekStartKey;
      return d.slice(0, 7) === monthKey;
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
  }, [state.sales, state.expenses, state.timezone, period]);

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
        subtitle="Revenue, recorded expenses, and net balance for the selected window."
        backTo="/more"
      />

      <FlatNavLinks
        links={[
          { to: "/analytics", label: "Insights" },
          { to: "/money", search: { view: "ledger" }, label: "Cash flow" },
          { to: "/audit-logs", label: "Activity" },
          { to: "/tax", label: "Receipts & tax" },
        ]}
      />

      <SegmentedBar
        value={period}
        onChange={setPeriod}
        options={[
          { id: "today", label: "Today" },
          { id: "week", label: "This week" },
          { id: "month", label: "This month" },
        ]}
      />

      <KpiStrip
        columns={3}
        items={[
          {
            id: "sales",
            label: "Total sales",
            value: formatPhp(salesTotal),
            meta: `${orderCount} ${orderCount === 1 ? "sale" : "sales"}`,
          },
          {
            id: "expenses",
            label: "Expenses recorded",
            value: formatPhp(spentTotal),
            tone: "danger",
          },
          {
            id: "net",
            label: "Net left over",
            value: formatPhp(leftOver),
            tone: leftOver >= 0 ? "nominal" : "danger",
          },
        ]}
      />

      <div className="grid gap-6 md:grid-cols-2 md:items-start">
        <LedgerSurface className="p-5">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-foreground">7-day sales volume</h2>
            <span className="text-xs text-muted-foreground tabular-nums">
              Peak {formatPhp(maxBar)}
            </span>
          </div>

          <div className="mt-5 grid grid-cols-7 items-end gap-2.5 border-b border-border pb-3">
            {state.weeklySales.map((bar, idx) => {
              const pct =
                bar.amount === 0 ? 6 : Math.max(12, Math.round((bar.amount / maxBar) * 100));
              const isToday = idx === state.weeklySales.length - 1;
              return (
                <div key={`${bar.day}-${idx}`} className="flex flex-col items-center gap-2">
                  <div className="flex h-32 w-full items-end">
                    <div
                      className={cn(
                        "w-full rounded-t-sm transition-colors",
                        bar.amount === 0
                          ? "bg-muted"
                          : isToday
                            ? "bg-primary"
                            : "bg-foreground/20 dark:bg-foreground/25",
                      )}
                      style={{ height: `${pct}%` }}
                      title={`${bar.day}: ${formatPhp(bar.amount)}`}
                    />
                  </div>
                  <span
                    className={cn(
                      "text-[11px] tabular-nums",
                      isToday ? "font-semibold text-primary" : "text-muted-foreground",
                    )}
                  >
                    {bar.day}
                  </span>
                </div>
              );
            })}
          </div>
          <span className="mt-3 block text-xs text-muted-foreground">
            Today highlighted in cobalt; prior 6 days in neutral slate.
          </span>
        </LedgerSurface>

        <div className="space-y-2.5">
          <h2 className="text-sm font-semibold text-foreground">Best sellers</h2>
          {bestSellers.length === 0 ? (
            <LedgerSurface className="p-8 text-center">
              <h3 className="text-sm font-semibold text-foreground">No sales in this period yet</h3>
              <span className="mt-1 block text-xs text-muted-foreground">
                Complete register sales to see top-selling items.
              </span>
            </LedgerSurface>
          ) : (
            <LedgerSurface divided>
              {bestSellers.map((best, idx) => (
                <LedgerRow
                  key={best.name}
                  leading={
                    <span className="inline-block w-5 text-xs font-semibold tabular-nums text-muted-foreground">
                      {idx + 1}.
                    </span>
                  }
                  title={best.name}
                  subtitle={`${best.qty} sold`}
                  trailing={
                    <span className="text-sm font-semibold tabular-nums text-foreground">
                      {formatPhp(best.total)}
                    </span>
                  }
                />
              ))}
            </LedgerSurface>
          )}
        </div>
      </div>
    </PageStage>
  );
}

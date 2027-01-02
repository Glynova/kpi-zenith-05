import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { BarChart3, Download, FileSpreadsheet, TrendingUp } from "lucide-react";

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
import { csvCell } from "@/lib/csv";
import { useShopStore } from "@/lib/shop-store";

export const Route = createFileRoute("/_authenticated/_shell/reports")({
  component: ReportsPage,
});

type ReportRange = "today" | "7d" | "30d" | "all";

function ReportsPage() {
  const { state, loading, formatPhp } = useShopStore();
  const [range, setRange] = useState<ReportRange>("30d");

  const stats = useMemo(() => {
    const now = Date.now();
    const cutoff =
      range === "today"
        ? new Date(new Date().setHours(0, 0, 0, 0)).getTime()
        : range === "7d"
          ? now - 7 * 86_400_000
          : range === "30d"
            ? now - 30 * 86_400_000
            : 0;

    const validSales = state.sales.filter((s) => {
      if (s.status === "Refunded") return false;
      if (cutoff === 0) return true;
      const t = new Date(s.createdAt).getTime();
      return Number.isNaN(t) ? true : t >= cutoff;
    });

    const filteredExpenses = state.expenses.filter((e) => {
      if (cutoff === 0) return true;
      const t = new Date(e.expenseDate || e.createdAt || e.date).getTime();
      return Number.isNaN(t) ? true : t >= cutoff;
    });

    const grossSales = validSales.reduce((sum, s) => sum + s.total, 0);
    const totalDiscounts = validSales.reduce((sum, s) => sum + s.discountAmount, 0);
    const totalTax = validSales.reduce((sum, s) => sum + (s.tax ?? s.vatAmount ?? 0), 0);
    const totalExpenses = filteredExpenses.reduce((sum, e) => sum + e.amount, 0);
    const inventoryValue = state.items.reduce(
      (sum, item) => sum + Math.max(0, item.stock) * Math.max(0, item.cost),
      0,
    );

    const byMethod = new Map<string, { count: number; total: number }>();
    for (const s of validSales) {
      const prev = byMethod.get(s.method) ?? { count: 0, total: 0 };
      prev.count += 1;
      prev.total += s.total;
      byMethod.set(s.method, prev);
    }

    return {
      orderCount: validSales.length,
      grossSales,
      totalDiscounts,
      totalTax,
      totalExpenses,
      netCashflow: grossSales - totalExpenses,
      inventoryValue,
      receivables: state.customers.reduce((s, c) => s + Math.max(0, c.balanceOwed), 0),
      payables: state.bills.filter((b) => b.status !== "Paid").reduce((s, b) => s + b.amount, 0),
      methods: Array.from(byMethod.entries()).sort((a, b) => b[1].total - a[1].total),
      validSales,
    };
  }, [state.sales, state.expenses, state.items, state.customers, state.bills, range]);

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Reports" backTo="/money" />
        <ShopLoadingState label="Building financial reports..." />
      </PageStage>
    );
  }

  function exportSalesCsv() {
    const header = [
      "Receipt No",
      "Date",
      "Customer",
      "Method",
      "Status",
      "Discount",
      "Tax",
      "Total",
    ];
    const lines = [
      header.map(csvCell).join(","),
      ...stats.validSales.map((s) =>
        [
          s.receiptNo,
          s.createdAt,
          s.customerName,
          s.method,
          s.status,
          s.discountAmount.toFixed(2),
          (s.tax ?? s.vatAmount ?? 0).toFixed(2),
          s.total.toFixed(2),
        ]
          .map(csvCell)
          .join(","),
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `daraven-sales-${range}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Reports"
        backTo="/money"
        right={
          <button
            type="button"
            onClick={exportSalesCsv}
            className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-[10px] border border-border bg-card px-3 text-xs font-bold text-foreground transition hover:bg-muted"
          >
            <Download className="size-4 text-primary" />
            Export CSV
          </button>
        }
      />

      <FilterPills<ReportRange>
        singleRow
        value={range}
        onChange={setRange}
        options={[
          { id: "today", label: "Today" },
          { id: "7d", label: "Last 7 days" },
          { id: "30d", label: "Last 30 days" },
          { id: "all", label: "All time" },
        ]}
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <GroupCard className="p-4">
          <p className="text-xs font-semibold text-muted-foreground">Gross sales</p>
          <p className="mt-1 font-display text-2xl font-extrabold tabular-nums text-foreground">
            {formatPhp(stats.grossSales)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">{stats.orderCount} orders</p>
        </GroupCard>

        <GroupCard className="p-4">
          <p className="text-xs font-semibold text-muted-foreground">Expenses</p>
          <p className="mt-1 font-display text-2xl font-extrabold tabular-nums text-foreground">
            {formatPhp(stats.totalExpenses)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Operating spend</p>
        </GroupCard>

        <GroupCard className="col-span-2 p-4 sm:col-span-1">
          <p className="text-xs font-semibold text-muted-foreground">Net cashflow</p>
          <p className="mt-1 font-display text-2xl font-extrabold tabular-nums text-primary">
            {formatPhp(stats.netCashflow)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Sales minus expenses</p>
        </GroupCard>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <h2 className="font-display text-lg font-bold text-foreground">Payment methods</h2>
          <GroupCard>
            {stats.methods.length === 0 ? (
              <div className="p-6 text-center text-sm text-muted-foreground">
                No sales in selected period.
              </div>
            ) : (
              stats.methods.map(([method, data]) => (
                <ListRow
                  key={method}
                  leading={
                    <IconTile tone="blue">
                      <BarChart3 className="size-5" />
                    </IconTile>
                  }
                  title={method}
                  subtitle={`${data.count} transaction${data.count === 1 ? "" : "s"}`}
                  trailing={
                    <StatusPill tone="slate" className="tabular-nums">
                      {formatPhp(data.total)}
                    </StatusPill>
                  }
                />
              ))
            )}
          </GroupCard>
        </div>

        <div className="space-y-2">
          <h2 className="font-display text-lg font-bold text-foreground">Balance snapshot</h2>
          <GroupCard>
            <ListRow
              leading={
                <IconTile tone="green">
                  <TrendingUp className="size-5" />
                </IconTile>
              }
              title="Inventory value (at cost)"
              subtitle={`${state.items.length} items tracked`}
              trailing={<StatusPill tone="green">{formatPhp(stats.inventoryValue)}</StatusPill>}
            />
            <ListRow
              leading={
                <IconTile tone="amber">
                  <FileSpreadsheet className="size-5" />
                </IconTile>
              }
              title="Owed by customers"
              subtitle="Open receivables"
              trailing={<StatusPill tone="amber">{formatPhp(stats.receivables)}</StatusPill>}
            />
            <ListRow
              leading={
                <IconTile tone="red">
                  <FileSpreadsheet className="size-5" />
                </IconTile>
              }
              title="Owed to suppliers"
              subtitle="Unpaid bills"
              trailing={<StatusPill tone="red">{formatPhp(stats.payables)}</StatusPill>}
            />
          </GroupCard>
        </div>
      </div>

      <GroupCard className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <p className="text-sm font-bold text-foreground">Need tax journals or BIR/CAS reports?</p>
          <p className="text-xs text-muted-foreground">
            Open Tax & Compliance to generate SLSP, 2307, sales books, and eJournal audits.
          </p>
        </div>
        <Link
          to="/tax"
          className="inline-flex h-10 items-center rounded-[10px] bg-primary px-4 text-xs font-bold text-primary-foreground hover:bg-primary/90"
        >
          Open Tax Center
        </Link>
      </GroupCard>
    </PageStage>
  );
}

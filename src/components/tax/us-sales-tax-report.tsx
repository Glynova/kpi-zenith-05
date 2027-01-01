import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, RefreshCw } from "lucide-react";
import {
  aggregateUsSalesTaxSummary,
  formatUsRatePercent,
  US_COMPONENT_TYPE_LABELS,
} from "@/lib/tax/us-sales-tax";
import { loadUsInvoiceTaxLines } from "@/lib/tax/us-sales-tax.service";
import { formatTaxCurrency } from "@/lib/tax/reporting";
import { cn } from "@/lib/utils";

function csvCell(value: string | number): string {
  const raw = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function UsSalesTaxSummaryReport({
  businessId,
  currencyCode = "USD",
}: {
  businessId: string;
  currencyCode?: string;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const firstOfMonth = `${today.slice(0, 7)}-01`;
  const [startDate, setStartDate] = useState(firstOfMonth);
  const [endDate, setEndDate] = useState(today);

  const linesQuery = useQuery({
    queryKey: ["us-invoice-tax-lines", businessId, startDate, endDate],
    enabled: Boolean(businessId),
    queryFn: () => loadUsInvoiceTaxLines(businessId, startDate, endDate),
  });

  const summary = useMemo(
    () => aggregateUsSalesTaxSummary(linesQuery.data ?? [], startDate, endDate),
    [linesQuery.data, startDate, endDate],
  );

  const fmt = (amount: number) => formatTaxCurrency(amount, currencyCode || "USD");

  function exportCsv() {
    const header = [
      "Component Type",
      "Jurisdiction Label",
      "Rate (%)",
      "Transactions",
      "Taxable Sales",
      "Tax Collected",
    ];
    const rows = summary.byComponent.map((row) => [
      csvCell(US_COMPONENT_TYPE_LABELS[row.componentType]),
      csvCell(row.label),
      csvCell(formatUsRatePercent(row.ratePercent)),
      csvCell(row.transactionCount),
      csvCell(row.taxableSales.toFixed(2)),
      csvCell(row.taxCollected.toFixed(2)),
    ]);
    const content = [header.map(csvCell).join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `us-sales-tax-summary-${startDate}-to-${endDate}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-6">
      <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h3 className="text-base font-semibold text-foreground">U.S. Sales Tax Summary Report</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Gross, exempt, and taxable sales with tax collected grouped by jurisdiction component.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <label className="space-y-1">
            <span className="block text-[11px] font-medium text-muted-foreground">From</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="min-h-[40px] rounded-lg border border-border bg-[hsl(var(--input-bg))] px-2.5 text-xs text-foreground"
            />
          </label>
          <label className="space-y-1">
            <span className="block text-[11px] font-medium text-muted-foreground">To</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="min-h-[40px] rounded-lg border border-border bg-[hsl(var(--input-bg))] px-2.5 text-xs text-foreground"
            />
          </label>
          <button
            type="button"
            onClick={() => void linesQuery.refetch()}
            disabled={linesQuery.isFetching}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-60"
          >
            <RefreshCw className={cn("size-3.5", linesQuery.isFetching && "animate-spin")} />
            Refresh
          </button>
          <button
            type="button"
            onClick={exportCsv}
            disabled={summary.byComponent.length === 0}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            <Download className="size-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Top KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: "Gross Sales", value: fmt(summary.grossSales) },
          { label: "Exempt Sales", value: fmt(summary.exemptSales) },
          { label: "Taxable Sales", value: fmt(summary.taxableSales) },
          { label: "State Tax", value: fmt(summary.stateTaxCollected), accent: true },
          { label: "Local Tax", value: fmt(summary.localTaxCollected), accent: true },
          { label: "Total Collected", value: fmt(summary.totalTaxCollected), strong: true },
        ].map((card) => (
          <div
            key={card.label}
            className={cn(
              "rounded-xl border border-border p-3",
              card.strong ? "bg-primary/8" : "bg-muted/20",
            )}
          >
            <span className="block text-[11px] font-medium text-muted-foreground">
              {card.label}
            </span>
            <span
              className={cn(
                "mt-1 block font-mono text-sm font-bold tabular-nums",
                card.accent || card.strong ? "text-primary" : "text-foreground",
              )}
            >
              {card.value}
            </span>
          </div>
        ))}
      </div>

      {/* Component Breakdown Table */}
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full min-w-[560px] text-left text-xs">
          <thead className="border-b border-border bg-muted/40 text-muted-foreground">
            <tr>
              <th className="px-3.5 py-2.5 font-semibold">Jurisdiction Level</th>
              <th className="px-3.5 py-2.5 font-semibold">Component Label</th>
              <th className="px-3.5 py-2.5 text-right font-semibold">Rate</th>
              <th className="px-3.5 py-2.5 text-right font-semibold">Sales</th>
              <th className="px-3.5 py-2.5 text-right font-semibold">Taxable Amount</th>
              <th className="px-3.5 py-2.5 text-right font-semibold">Tax Collected</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {summary.byComponent.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3.5 py-6 text-center text-muted-foreground">
                  No U.S. sales tax component records found for this date range yet.
                </td>
              </tr>
            ) : (
              summary.byComponent.map((row) => (
                <tr key={`${row.componentType}-${row.label}-${row.ratePercent}`}>
                  <td className="px-3.5 py-2.5 font-semibold text-foreground">
                    {US_COMPONENT_TYPE_LABELS[row.componentType]}
                  </td>
                  <td className="px-3.5 py-2.5 text-foreground">{row.label}</td>
                  <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-muted-foreground">
                    {formatUsRatePercent(row.ratePercent)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-muted-foreground">
                    {row.transactionCount}
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-foreground">
                    {fmt(row.taxableSales)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right font-mono font-semibold tabular-nums text-primary">
                    {fmt(row.taxCollected)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

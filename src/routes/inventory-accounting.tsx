import { createFileRoute } from "@tanstack/react-router";
import { SolutionOverviewPage } from "@/components/landing/solution-page";

export const Route = createFileRoute("/inventory-accounting")({
  component: InventoryAccountingPage,
});

function InventoryAccountingPage() {
  return (
    <SolutionOverviewPage
      eyebrow="Inventory & Cloud ERP"
      title="Eliminate manual spreadsheets and double entry"
      summary="Real-time FIFO, moving average, and last-purchase valuation layers, made-from recipes and add-ons, purchase orders, AP/AR tracking, and balanced ledger entries on every sale."
      highlights={[
        "Item-level costing methods protected by stock/layer locks",
        "Bulk CSV & Excel catalog import with variant and unit conversion support",
        "Batch expiry tracking, serial numbers, wastage, and stock counts",
        "Live profit & loss, balance sheet, cash flow, and AR/AP aging",
      ]}
      statValue="96%"
      statLabel="average stock accuracy"
    />
  );
}

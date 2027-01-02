import { createFileRoute } from "@tanstack/react-router";

import { SolutionOverviewPage } from "@/components/landing/solution-page";

export const Route = createFileRoute("/inventory-accounting")({
  component: InventoryAccountingPage,
});

function InventoryAccountingPage() {
  return (
    <SolutionOverviewPage
      eyebrow="Inventory & ERP"
      title="Inventory & Cloud Accounting"
      summary="FIFO, AVCO, and last-purchase costing engines connected directly to recipes, production batches, payables, receivables, and live financial reporting."
      highlights={[
        "Item-level FIFO, AVCO, and last-purchase cost tracking",
        "Recipes, bundles, and made-from batch production",
        "Accounts payable, receivable aging, and cash flow",
        "Automatic COGS posting on every completed sale",
      ]}
      statValue="Real-time"
      statLabel="Margin & COGS visibility"
    />
  );
}

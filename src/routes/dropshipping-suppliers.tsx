import { createFileRoute } from "@tanstack/react-router";

import { SolutionOverviewPage } from "@/components/landing/solution-page";

export const Route = createFileRoute("/dropshipping-suppliers")({
  component: DropshippingSuppliersPage,
});

function DropshippingSuppliersPage() {
  return (
    <SolutionOverviewPage
      eyebrow="Supply Chain"
      title="Dropshipping & Supplier Hub"
      summary="Source verified suppliers, sync SKUs and landed cost across channels, automate purchase orders, and track receiving and supplier returns in one workspace."
      highlights={[
        "Unified supplier catalog and SKU mapping",
        "Landed cost calculation across shipping and duties",
        "Purchase orders, partial receiving, and supplier returns",
        "Shared inventory truth across retail and online channels",
      ]}
      statValue="1"
      statLabel="Unified stock ledger"
    />
  );
}

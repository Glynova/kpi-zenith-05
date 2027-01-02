import { createFileRoute } from "@tanstack/react-router";
import { SolutionOverviewPage } from "@/components/landing/solution-page";

export const Route = createFileRoute("/dropshipping-suppliers")({
  component: DropshippingSuppliersPage,
});

function DropshippingSuppliersPage() {
  return (
    <SolutionOverviewPage
      eyebrow="Suppliers & Commerce"
      title="Route orders and track landed margins cleanly"
      summary="Connect catalogs, trigger draft purchase orders from low-stock thresholds, calculate true landed unit cost, and keep supplier returns tied to stock balances."
      highlights={[
        "Sales channels, online storefront, and supplier catalog workflows",
        "Purchase order receiving with partial delivery and expiry inspection",
        "Supplier bills, EWT breakdown, and return-to-supplier adjustments",
        "Unified SKU allocations and cross-business stock transfers",
      ]}
      statValue="850+"
      statLabel="connected supply workflows"
    />
  );
}

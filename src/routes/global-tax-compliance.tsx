import { createFileRoute } from "@tanstack/react-router";
import { SolutionOverviewPage } from "@/components/landing/solution-page";

export const Route = createFileRoute("/global-tax-compliance")({
  component: GlobalTaxCompliancePage,
});

function GlobalTaxCompliancePage() {
  return (
    <SolutionOverviewPage
      eyebrow="Global Tax & Compliance"
      title="Country packs built into checkout and books"
      summary="Data-driven tax calculation across Philippines BIR CAS (X/Z-Readings, E-Journal, RELIEF .DAT, EWT/CWT Form 2307), Singapore GST, US Sales Tax, and custom VAT/GST regimes."
      highlights={[
        "Transaction, customer, item, business, and country tax resolution",
        "Frozen per-sale tax snapshots and compliant receipt disclosures",
        "Sales journal, purchase book, cash books, and formula-safe exports",
        "Withholding tax ATC master table, Form 2307, and SAWT alphalists",
      ]}
      statValue="35+"
      statLabel="jurisdiction packs & presets"
    />
  );
}

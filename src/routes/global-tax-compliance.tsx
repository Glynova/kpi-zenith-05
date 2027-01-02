import { createFileRoute } from "@tanstack/react-router";

import { SolutionOverviewPage } from "@/components/landing/solution-page";

export const Route = createFileRoute("/global-tax-compliance")({
  component: GlobalTaxCompliancePage,
});

function GlobalTaxCompliancePage() {
  return (
    <SolutionOverviewPage
      eyebrow="Tax & Compliance"
      title="Global Tax & BIR CAS Readiness"
      summary="Country-ready tax profiles, withholding tax tracking, VAT/GST summaries, immutable audit logs, and export-ready reports built for accountants."
      highlights={[
        "Multi-country VAT, GST, and sales tax code configuration",
        "BIR CAS-ready sales invoice series and tax exports",
        "Withholding tax tracking and 2307 certificate workflow",
        "Period closing locks and row-level audit trails",
      ]}
      statValue="24/7"
      statLabel="Audit-ready reporting"
    />
  );
}

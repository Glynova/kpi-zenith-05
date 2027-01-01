import { createFileRoute } from "@tanstack/react-router";

import { SolutionOverviewPage } from "@/components/landing/solution-page";
import { LANDING_MODULES } from "@/lib/landing-data";

export const Route = createFileRoute("/global-tax-compliance")({
  component: GlobalTaxCompliancePage,
});

function GlobalTaxCompliancePage() {
  const mod = LANDING_MODULES.find((m) => m.key === "Accounting") ?? LANDING_MODULES[0];
  return (
    <SolutionOverviewPage
      eyebrow="Global Tax & Compliance"
      title={mod.headline}
      summary={mod.summary}
      highlights={mod.bullets}
      statValue={mod.statValue}
      statLabel={mod.statLabel}
    />
  );
}

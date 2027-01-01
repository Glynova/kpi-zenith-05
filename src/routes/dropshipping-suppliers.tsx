import { createFileRoute } from "@tanstack/react-router";

import { SolutionOverviewPage } from "@/components/landing/solution-page";
import { LANDING_MODULES } from "@/lib/landing-data";

export const Route = createFileRoute("/dropshipping-suppliers")({
  component: DropshippingSuppliersPage,
});

function DropshippingSuppliersPage() {
  const mod = LANDING_MODULES.find((m) => m.key === "Dropshipping") ?? LANDING_MODULES[0];
  return (
    <SolutionOverviewPage
      eyebrow="Suppliers & Dropshipping"
      title={mod.headline}
      summary={mod.summary}
      highlights={mod.bullets}
      statValue={mod.statValue}
      statLabel={mod.statLabel}
    />
  );
}

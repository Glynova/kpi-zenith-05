import { createFileRoute } from "@tanstack/react-router";

import { SolutionOverviewPage } from "@/components/landing/solution-page";
import { LANDING_MODULES } from "@/lib/landing-data";

export const Route = createFileRoute("/inventory-accounting")({
  component: InventoryAccountingPage,
});

function InventoryAccountingPage() {
  const mod = LANDING_MODULES.find((m) => m.key === "Inventory") ?? LANDING_MODULES[0];
  return (
    <SolutionOverviewPage
      eyebrow="Inventory & Accounting"
      title={mod.headline}
      summary={mod.summary}
      highlights={mod.bullets}
      statValue={mod.statValue}
      statLabel={mod.statLabel}
    />
  );
}

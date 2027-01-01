import { createFileRoute } from "@tanstack/react-router";

import { SolutionOverviewPage } from "@/components/landing/solution-page";
import { LANDING_MODULES } from "@/lib/landing-data";

export const Route = createFileRoute("/solutions/pos")({
  component: PosSolutionPage,
});

function PosSolutionPage() {
  const mod = LANDING_MODULES.find((m) => m.key === "POS") ?? LANDING_MODULES[0];
  return (
    <SolutionOverviewPage
      eyebrow="Point of Sale"
      title={mod.headline}
      summary={mod.summary}
      highlights={mod.bullets}
      statValue={mod.statValue}
      statLabel={mod.statLabel}
    />
  );
}

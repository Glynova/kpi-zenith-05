import { createFileRoute } from "@tanstack/react-router";

import { DaravenLandingPage } from "@/components/landing/daraven-landing-page";
import { buildPublicPageHead } from "@/lib/seo";

export const Route = createFileRoute("/inventory-management-software-philippines")({
  head: () =>
    buildPublicPageHead({
      title: "Inventory Management Software Philippines — Daraven ERP & POS",
      description:
        "BIR-ready POS, FIFO/AVCO inventory management, accounting, and payroll built for Philippine retail, F&B, and wholesale teams.",
      path: "/inventory-management-software-philippines",
    }),
  component: PhilippinesLandingPage,
});

function PhilippinesLandingPage() {
  return <DaravenLandingPage region="philippines" />;
}

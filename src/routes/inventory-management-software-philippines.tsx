import { createFileRoute } from "@tanstack/react-router";

import { DaravenLandingPage } from "@/components/landing/daraven-landing-page";
import { buildPublicPageHead } from "@/lib/seo";

export const Route = createFileRoute("/inventory-management-software-philippines")({
  head: () =>
    buildPublicPageHead({
      title: "Inventory Management Software Philippines — Daraven ERP & POS",
      description:
        "Offline POS, FIFO/AVCO inventory, BIR CAS-ready receipts and X/Z-readings, QR Ph checkout, and payroll built for Philippine businesses.",
      path: "/inventory-management-software-philippines",
    }),
  component: PhilippinesLandingPage,
});

function PhilippinesLandingPage() {
  return <DaravenLandingPage region="philippines" />;
}

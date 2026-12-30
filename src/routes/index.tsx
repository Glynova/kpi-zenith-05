import { createFileRoute } from "@tanstack/react-router";

import { DaravenLandingPage } from "@/components/landing/daraven-landing-page";
import { buildHomeStructuredData, buildPublicPageHead } from "@/lib/seo";

export const Route = createFileRoute("/")({
  head: () => ({
    ...buildPublicPageHead({
      title: "Daraven ERP & POS — Offline POS, Inventory & Accounting",
      description:
        "Sell fast offline, track FIFO/AVCO inventory, automate accounting, stay BIR CAS & tax ready, and connect verified suppliers with Daraven.",
      path: "/",
      jsonLd: buildHomeStructuredData(),
    }),
  }),
  component: HomePage,
});

function HomePage() {
  return <DaravenLandingPage region="global" />;
}

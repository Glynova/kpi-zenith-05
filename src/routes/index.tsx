import { createFileRoute } from "@tanstack/react-router";
import { DaravenLandingPage } from "@/components/landing/daraven-landing-page";
import { buildHomeStructuredData, buildPublicPageHead } from "@/lib/seo";

export const Route = createFileRoute("/")({
  head: () =>
    buildPublicPageHead({
      title: "Daraven ERP & POS — Offline POS, Inventory & Suppliers",
      description:
        "Run offline-capable POS, FIFO/AVCO inventory, automated accounting, tax compliance, and verified suppliers in one connected ERP. Start a 14-day free trial.",
      path: "/",
      keywords:
        "offline POS, inventory management software, dropshipping ERP, retail accounting, FIFO inventory, supplier network, Daraven",
      structuredData: buildHomeStructuredData(),
    }),
  component: HomeLandingPage,
});

function HomeLandingPage() {
  return <DaravenLandingPage />;
}

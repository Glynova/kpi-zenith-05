import { createFileRoute } from "@tanstack/react-router";
import { DaravenLandingPage } from "@/components/landing/daraven-landing-page";
import { buildHomeStructuredData, buildPublicPageHead } from "@/lib/seo";

export const Route = createFileRoute("/website")({
  head: () =>
    buildPublicPageHead({
      title: "Daraven ERP & POS — Offline POS, Inventory & Suppliers",
      description:
        "Run offline-capable POS, FIFO/AVCO inventory, automated accounting, tax compliance, and verified suppliers in one connected ERP.",
      path: "/",
      noIndex: true,
      structuredData: buildHomeStructuredData(),
    }),
  component: WebsitePreviewPage,
});

export function WebsitePreviewPage() {
  return <DaravenLandingPage />;
}

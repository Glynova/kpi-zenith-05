import { createFileRoute } from "@tanstack/react-router";

import { DaravenLandingPage } from "@/components/landing/daraven-landing-page";
import { buildPublicPageHead, PHILIPPINES_SEO_FAQS, buildFaqPageSchema } from "@/lib/seo";

export const Route = createFileRoute("/inventory-management-software-philippines")({
  head: () => ({
    ...buildPublicPageHead({
      title: "Inventory Management & POS Software Philippines | Daraven",
      description:
        "Offline-first POS, FIFO/AVCO inventory tracking, payroll, and BIR CAS-ready sales journals built for Philippine retail and F&B businesses.",
      path: "/inventory-management-software-philippines",
      structuredData: [buildFaqPageSchema(PHILIPPINES_SEO_FAQS)],
    }),
  }),
  component: PhilippinesLandingPage,
});

function PhilippinesLandingPage() {
  return <DaravenLandingPage region="philippines" />;
}

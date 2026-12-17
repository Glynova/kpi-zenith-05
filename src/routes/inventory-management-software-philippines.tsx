import { createFileRoute } from "@tanstack/react-router";
import { DaravenLandingPage } from "@/components/landing/daraven-landing-page";
import {
  buildBreadcrumbSchema,
  buildFaqPageSchema,
  buildOrganizationSchema,
  buildPublicPageHead,
  buildSoftwareApplicationSchema,
  PHILIPPINES_SEO_FAQS,
} from "@/lib/seo";

export const Route = createFileRoute("/inventory-management-software-philippines")({
  head: () =>
    buildPublicPageHead({
      title: "Inventory & BIR CAS POS Software Philippines — Daraven",
      description:
        "Run offline POS with PayMongo QR Ph, FIFO/AVCO inventory, batch expiry, serial tracking, and BIR CAS sales journals, X/Z-Readings & Form 2307 in the Philippines.",
      path: "/inventory-management-software-philippines",
      keywords:
        "inventory management software Philippines, BIR CAS POS software, offline POS Philippines, X reading Z reading POS, EWT CWT Form 2307 accounting, Daraven",
      structuredData: [
        buildOrganizationSchema(),
        buildSoftwareApplicationSchema(undefined, {
          name: "Daraven Philippines POS & BIR CAS ERP",
          urlPath: "/inventory-management-software-philippines",
          areaServed: "Philippines",
          description:
            "Philippine retail and wholesale POS, inventory, and BIR CAS compliance platform with offline sales, X/Z-Readings, E-Journal, SC/PWD discounts, and Form 2307 EWT/CWT.",
        }),
        buildFaqPageSchema(PHILIPPINES_SEO_FAQS),
        buildBreadcrumbSchema([
          { name: "Home", path: "/" },
          {
            name: "Inventory & BIR CAS POS Software Philippines",
            path: "/inventory-management-software-philippines",
          },
        ]),
      ],
    }),
  component: PhilippinesInventoryLandingPage,
});

function PhilippinesInventoryLandingPage() {
  return <DaravenLandingPage region="philippines" />;
}

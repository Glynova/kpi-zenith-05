import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { PublicPricingHeader } from "@/components/public-pricing-header";
import { PlanAndBillingPage } from "@/routes/_authenticated/_shell/billing";
import { LANDING_FAQS } from "@/lib/landing-data";
import {
  AEO_DIRECT_ANSWERS,
  buildBreadcrumbSchema,
  buildFaqPageSchema,
  buildOrganizationSchema,
  buildPublicPageHead,
  buildSoftwareApplicationSchema,
} from "@/lib/seo";

export const Route = createFileRoute("/pricing")({
  head: () =>
    buildPublicPageHead({
      title: "Daraven Pricing — $20/mo All-Access POS, Inventory & ERP",
      description:
        "Start a 14-day free trial of Daraven All Access at $20/month. Includes unlimited users, stores, offline POS, inventory, accounting, and tax compliance.",
      path: "/pricing",
      keywords: "Daraven pricing, POS software price, ERP subscription, offline POS free trial",
      structuredData: [
        buildOrganizationSchema(),
        buildSoftwareApplicationSchema(undefined, { urlPath: "/pricing" }),
        buildFaqPageSchema([...AEO_DIRECT_ANSWERS, ...LANDING_FAQS]),
        buildBreadcrumbSchema([
          { name: "Home", path: "/" },
          { name: "Pricing", path: "/pricing" },
        ]),
      ],
    }),
  component: PublicPricingRoutePage,
});

function PublicPricingRoutePage() {
  const [promoRequest, setPromoRequest] = useState<{ code: string; seq: number } | null>(null);

  return (
    <div className="public-jakarta min-h-screen bg-background">
      <PublicPricingHeader
        onUsePromo={(code) => setPromoRequest((prev) => ({ code, seq: (prev?.seq ?? 0) + 1 }))}
      />
      <div className="px-5 py-7 sm:px-8 sm:py-9 md:px-10">
        <PlanAndBillingPage externalPromoRequest={promoRequest} />
      </div>
    </div>
  );
}

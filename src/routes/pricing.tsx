import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { PublicFooter } from "@/components/landing/public-chrome";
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
        "Start a 14-day free trial of Daraven All Access at $20/month (1 business per subscription). Includes unlimited team and products, offline POS, Commerce, payroll, and global tax.",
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
    <div className="public-jakarta daraven-landing min-h-dvh w-full overflow-x-clip bg-background">
      <PublicPricingHeader
        onUsePromo={(code) => setPromoRequest((prev) => ({ code, seq: (prev?.seq ?? 0) + 1 }))}
      />
      <div className="px-4 py-6 sm:px-7 sm:py-9 md:px-10">
        <PlanAndBillingPage externalPromoRequest={promoRequest} />
      </div>
      <PublicFooter />
    </div>
  );
}

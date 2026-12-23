import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  Route as RouteIcon,
  Truck,
} from "lucide-react";

import { ProductCostingCalculator } from "@/components/landing/product-costing-calculator";
import {
  PublicFooter,
  PublicNavbar,
  usePublicAuthSession,
} from "@/components/landing/public-chrome";
import { PaymentMethodBadges } from "@/components/landing/trust-assets";
import {
  buildBreadcrumbSchema,
  buildFaqPageSchema,
  buildOrganizationSchema,
  buildPublicPageHead,
  buildSoftwareApplicationSchema,
} from "@/lib/seo";

const DROPSHIP_FAQS = [
  {
    question: "How does order routing prevent overselling?",
    answer:
      "Every online order checks the shared inventory ledger and reserves quantities immediately before dispatching the fulfillment request to your supplier or warehouse.",
  },
  {
    question: "Can I calculate landed cost and profit before listing a SKU?",
    answer:
      "Yes. Use the built-in landed-cost calculator to factor supplier price, shipping, payment fees, and target profit margin so every product stays profitable after deductions.",
  },
  {
    question: "How are customer returns handled?",
    answer:
      "Returns tie directly back to the original sale and supplier order—letting you restock sellable items locally or route replacements and refunds back through the supplier.",
  },
] as const;

export const Route = createFileRoute("/dropshipping-suppliers")({
  head: () =>
    buildPublicPageHead({
      title: "Supplier & Dropshipping Network — Daraven",
      description:
        "Automate checkout-to-supplier order routing, live SKU stock sync, landed-cost margin planning, branded shipment tracking, and returns in one system.",
      path: "/dropshipping-suppliers",
      keywords:
        "dropshipping ERP, automated supplier order routing, landed cost calculator, SKU stock sync, wholesale supplier fulfillment, returns routing",
      structuredData: [
        buildOrganizationSchema(),
        buildSoftwareApplicationSchema(undefined, {
          name: "Daraven Supplier & Dropshipping Network",
          urlPath: "/dropshipping-suppliers",
          description:
            "Automated order routing from online checkout to supplier fulfillment with live SKU sync, landed-cost calculations, branded tracking, and returns workflows.",
        }),
        buildFaqPageSchema(DROPSHIP_FAQS),
        buildBreadcrumbSchema([
          { name: "Home", path: "/" },
          { name: "Dropshipping & Suppliers", path: "/dropshipping-suppliers" },
        ]),
      ],
    }),
  component: DropshippingSuppliersPage,
});

const WORKFLOW_CARDS = [
  {
    icon: RouteIcon,
    title: "Automated checkout-to-supplier routing",
    detail:
      "Route orders from your store checkout straight to the matching supplier or fulfillment hub with zero manual copy-pasting.",
  },
  {
    icon: RefreshCw,
    title: "Live SKU stock synchronization",
    detail:
      "Keep storefront, POS, warehouse, and supplier availability anchored to a single inventory ledger to prevent cancelled orders.",
  },
  {
    icon: Truck,
    title: "Branded shipment tracking",
    detail:
      "Store carrier details and tracking references per fulfillment so customers receive clear status updates under your store brand.",
  },
  {
    icon: PackageCheck,
    title: "Wholesale & hybrid fulfillment",
    detail:
      "Combine stocked warehouse items, retail shelf inventory, and supplier-shipped SKUs in one unified catalog.",
  },
  {
    icon: RotateCcw,
    title: "Automated returns routing",
    detail:
      "Track return authorizations back to the exact batch, warehouse, or supplier purchase order—keeping books and margins accurate.",
  },
] as const;

function DropshippingSuppliersPage() {
  const { signedInEmail, openingWorkspace, handleOpenWorkspace } = usePublicAuthSession();

  return (
    <div className="public-jakarta daraven-landing min-h-dvh w-full overflow-x-clip">
      <PublicNavbar
        signedInEmail={signedInEmail}
        openingWorkspace={openingWorkspace}
        onOpenWorkspace={() => void handleOpenWorkspace()}
        faqHref="#dropship-faq"
      />

      <main>
        <section className="dl-hero-bg border-b border-[var(--dl-line)] py-12 sm:py-20">
          <div className="mx-auto max-w-[1180px] px-4 sm:px-7">
            <div className="max-w-[46em]">
              <p className="m-0 mb-3 text-xs font-semibold text-[var(--dl-sky)]">
                Solutions · Connected Supplier &amp; Dropshipping Network
              </p>
              <h1 className="m-0 mb-4 text-[2rem] font-semibold leading-[1.12] tracking-[-0.025em] text-[var(--dl-text)] md:text-[3rem]">
                From online checkout straight to supplier fulfillment
              </h1>
              <p className="m-0 mb-7 text-base leading-relaxed text-[var(--dl-mute)]">
                Built for e-commerce sellers, online store owners, and wholesale suppliers. Sync SKU
                stock, route orders automatically, track shipments, and protect unit margins in one
                connected platform.
              </p>
              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                <Link
                  to="/auth"
                  search={{ mode: "signup" }}
                  className="dl-btn-pri inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg px-6 py-3 text-sm font-semibold transition-transform sm:w-auto"
                >
                  <span>Connect Your Store Free</span>
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
                <Link
                  to="/"
                  hash="tutorial"
                  className="inline-flex min-h-[46px] w-full items-center justify-center rounded-lg border border-[var(--dl-line-strong)] bg-[var(--dl-surface)] px-6 py-3 text-sm font-semibold text-[var(--dl-text)] transition-colors hover:border-[var(--dl-sky)] sm:w-auto"
                >
                  Watch Walkthrough
                </Link>
              </div>
              <p className="m-0 mt-3.5 text-xs font-medium text-[var(--dl-mute)]">
                14-day free trial · No credit card required · Unlimited SKUs &amp; suppliers
              </p>
            </div>
          </div>
        </section>

        <section className="bg-[var(--dl-bg)] py-12 sm:py-16">
          <div className="mx-auto max-w-[1180px] px-4 sm:px-7">
            <h2 className="m-0 mb-8 text-[1.5rem] font-semibold leading-[1.2] text-[var(--dl-text)] md:text-[2.25rem]">
              Fulfillment without spreadsheet handoffs
            </h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {WORKFLOW_CARDS.map((card) => {
                const Icon = card.icon;
                return (
                  <div
                    key={card.title}
                    className="rounded-xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-5 sm:p-6"
                  >
                    <span className="inline-flex size-10 items-center justify-center rounded-lg border border-[var(--dl-line)] bg-[var(--dl-bg-alt)] text-[var(--dl-sky)]">
                      <Icon className="size-4" aria-hidden="true" />
                    </span>
                    <h3 className="m-0 mt-3.5 text-xl font-semibold text-[var(--dl-text)] md:text-2xl">
                      {card.title}
                    </h3>
                    <p className="m-0 mt-2 text-base leading-relaxed text-[var(--dl-mute)]">
                      {card.detail}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section className="bg-[var(--dl-bg-alt)] py-12 sm:py-16 md:py-20">
          <div className="mx-auto max-w-[1180px] px-4 sm:px-7">
            <h2 className="m-0 mb-2.5 text-[1.5rem] font-semibold leading-[1.2] text-[var(--dl-text)] md:text-[2.25rem]">
              Landed-cost &amp; margin calculator
            </h2>
            <p className="m-0 mb-8 max-w-[44em] text-base text-[var(--dl-mute)]">
              Starts with Dropship sample numbers in any world currency. Check your selling price,
              shipping, ads, tax, monthly bills, and in-store vs online app profit in plain English.
            </p>
            <div className="rounded-2xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-5 sm:p-8">
              <ProductCostingCalculator
                idPrefix="dropship-roi"
                surface="public"
                defaultPreset="dropship"
              />
            </div>
          </div>
        </section>

        <section id="dropship-faq" className="bg-[var(--dl-bg)] py-12 sm:py-16">
          <div className="mx-auto max-w-[820px] px-4 sm:px-7">
            <h2 className="m-0 mb-4 text-[1.5rem] font-semibold leading-[1.2] text-[var(--dl-text)] md:text-[2.25rem]">
              Dropshipping &amp; Supplier FAQs
            </h2>
            {DROPSHIP_FAQS.map((item) => (
              <details key={item.question} className="border-b border-[var(--dl-line)] py-4">
                <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-4 text-base font-semibold text-[var(--dl-text)]">
                  <span>{item.question}</span>
                </summary>
                <p className="m-0 mt-2.5 text-base leading-relaxed text-[var(--dl-mute)]">
                  {item.answer}
                </p>
              </details>
            ))}
          </div>
        </section>

        <section className="bg-[var(--dl-bg)] pb-14 pt-4 sm:pb-16">
          <div className="mx-auto max-w-[1180px] px-4 sm:px-7">
            <div className="dl-end-bg rounded-2xl border border-[var(--dl-line)] px-5 py-10 text-center sm:px-6 sm:py-14">
              <h2 className="m-0 mb-3 text-[1.5rem] font-semibold leading-[1.2] text-[var(--dl-text)] md:text-[2.25rem]">
                Unify your sourcing, stock, and customer fulfillment
              </h2>
              <p className="mx-auto mb-6 max-w-[36em] text-base text-[var(--dl-mute)]">
                Start your 14-day free trial with unlimited suppliers, orders, and built-in
                accounting.
              </p>
              <Link
                to="/auth"
                search={{ mode: "signup" }}
                className="dl-btn-pri inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg px-7 py-3 text-sm font-semibold transition-transform sm:w-auto"
              >
                <span>Connect Your Store Free</span>
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
              <div className="mt-5">
                <PaymentMethodBadges compact />
              </div>
            </div>
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}

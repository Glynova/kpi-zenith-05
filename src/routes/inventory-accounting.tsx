import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  BookOpen,
  ClipboardList,
  Globe,
  Layers,
  Package,
  Scale,
  Wallet,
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

const ERP_FAQS = [
  {
    question: "Can I choose between FIFO and Average Costing (AVCO)?",
    answer:
      "Yes. Set a default costing method for your business and override it per item when needed. Cost layers stay locked while stock is on hand so historical COGS and valuations remain accurate.",
  },
  {
    question: "How does Daraven handle Bill of Materials (BOM) and product bundles?",
    answer:
      "Define made-from components and reusable add-on groups in stock units. Choose sale-time deduction for cafes and kits, or batch production runs for wholesale manufacturing.",
  },
  {
    question: "Do sales and bills automatically update the General Ledger?",
    answer:
      "Yes. Every posted sale, supplier bill, expense, receivable collection, and payable settlement writes balanced double-entry journal records automatically—no manual CSV imports required.",
  },
] as const;

export const Route = createFileRoute("/inventory-accounting")({
  head: () =>
    buildPublicPageHead({
      title: "Automated Inventory & Cloud ERP — Daraven",
      description:
        "Replace spreadsheets and disconnected bookkeeping. Real-time FIFO/AVCO valuation, BOM & bundles, purchase orders, AP/AR, and automated General Ledger entries.",
      path: "/inventory-accounting",
      keywords:
        "inventory management ERP, FIFO AVCO costing software, BOM bill of materials, automated general ledger, accounts payable receivable, multi-currency accounting",
      structuredData: [
        buildOrganizationSchema(),
        buildSoftwareApplicationSchema(undefined, {
          name: "Daraven Automated Inventory & Cloud ERP",
          urlPath: "/inventory-accounting",
          description:
            "Cloud ERP uniting FIFO/AVCO inventory valuation, BOM recipes and bundles, purchase orders, AP/AR aging, automated GL journals, and multi-currency financial reports.",
        }),
        buildFaqPageSchema(ERP_FAQS),
        buildBreadcrumbSchema([
          { name: "Home", path: "/" },
          { name: "Inventory & Cloud ERP", path: "/inventory-accounting" },
        ]),
      ],
    }),
  component: InventoryAccountingPage,
});

const ERP_FEATURES = [
  {
    icon: Layers,
    title: "Real-time FIFO & AVCO valuation",
    detail:
      "Every receipt creates cost layers and every sale deducts exact COGS automatically, with item-level costing overrides where needed.",
  },
  {
    icon: Package,
    title: "BOM, made-from recipes & bundles",
    detail:
      "Link raw materials or kit components to finished goods with automatic sale-time deduction or scheduled batch production runs.",
  },
  {
    icon: ClipboardList,
    title: "Purchase orders & goods receiving",
    detail:
      "Raise supplier POs from low-stock alerts, receive partial or full shipments, convert purchase units to stock units, and update AP automatically.",
  },
  {
    icon: Wallet,
    title: "Accounts payable & receivable",
    detail:
      "Track customer invoices, aging balances, partial collections, supplier bills, and vendor disbursements with full audit visibility.",
  },
  {
    icon: BookOpen,
    title: "Automated General Ledger posting",
    detail:
      "Eliminate double entry—revenue, tax payable, cash/receivables, COGS, and inventory adjustments post balanced debit/credit entries on every transaction.",
  },
  {
    icon: Globe,
    title: "Multi-currency financial reports",
    detail:
      "Generate profit & loss summaries, cash flow statements, inventory valuation snapshots, and tax exports across currencies worldwide.",
  },
] as const;

function InventoryAccountingPage() {
  const { signedInEmail, openingWorkspace, handleOpenWorkspace } = usePublicAuthSession();

  return (
    <div className="public-jakarta daraven-landing min-h-dvh w-full overflow-x-clip">
      <PublicNavbar
        signedInEmail={signedInEmail}
        openingWorkspace={openingWorkspace}
        onOpenWorkspace={() => void handleOpenWorkspace()}
        faqHref="#erp-faq"
      />

      <main>
        <section className="dl-hero-bg border-b border-[var(--dl-line)] py-12 sm:py-20">
          <div className="mx-auto max-w-[1180px] px-4 sm:px-7">
            <div className="max-w-[46em]">
              <p className="m-0 mb-3 text-xs font-semibold text-[var(--dl-sky)]">
                Solutions · Automated Inventory &amp; Cloud ERP
              </p>
              <h1 className="m-0 mb-4 text-[2rem] font-semibold leading-[1.12] tracking-[-0.025em] text-[var(--dl-text)] md:text-[3rem]">
                Stop typing the same numbers into inventory and accounting twice
              </h1>
              <p className="m-0 mb-7 text-base leading-relaxed text-[var(--dl-mute)]">
                Built for wholesalers, distributors, and growing SMEs replacing spreadsheets and
                disconnected bookkeeping apps. Keep stock valuation, purchasing, AP/AR, and your
                General Ledger locked in sync automatically.
              </p>
              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                <Link
                  to="/auth"
                  search={{ mode: "signup" }}
                  className="dl-btn-pri inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg px-6 py-3 text-sm font-semibold transition-transform sm:w-auto"
                >
                  <span>Explore ERP &amp; Accounting Free for 14 Days</span>
                  <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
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
                No credit card required · Unlimited warehouses &amp; staff · Cancel anytime
              </p>
            </div>
          </div>
        </section>

        <section className="bg-[var(--dl-bg)] py-12 sm:py-16 md:py-20">
          <div className="mx-auto max-w-[1180px] px-4 sm:px-7">
            <h2 className="m-0 mb-8 text-[1.5rem] font-semibold leading-[1.2] text-[var(--dl-text)] md:text-[2.25rem]">
              One operational ledger from receiving to close
            </h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {ERP_FEATURES.map((feature) => {
                const Icon = feature.icon;
                return (
                  <div
                    key={feature.title}
                    className="rounded-xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-5 sm:p-6"
                  >
                    <span className="inline-flex size-10 items-center justify-center rounded-lg border border-[var(--dl-line)] bg-[var(--dl-bg-alt)] text-[var(--dl-sky)]">
                      <Icon className="size-4" aria-hidden="true" />
                    </span>
                    <h3 className="m-0 mt-3.5 text-xl font-semibold text-[var(--dl-text)] md:text-2xl">
                      {feature.title}
                    </h3>
                    <p className="m-0 mt-2 text-base leading-relaxed text-[var(--dl-mute)]">
                      {feature.detail}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Costing Guard Callout */}
        <section className="bg-[var(--dl-bg-alt)] py-12 sm:py-16">
          <div className="mx-auto max-w-[1180px] px-4 sm:px-7">
            <div className="mb-8 flex items-start gap-3.5 rounded-2xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-5 sm:p-6">
              <Scale className="mt-0.5 size-5 shrink-0 text-[var(--dl-sky)]" aria-hidden="true" />
              <div>
                <h3 className="m-0 text-xl font-semibold text-[var(--dl-text)] md:text-2xl">
                  Database-enforced costing integrity
                </h3>
                <p className="m-0 mt-1 text-base leading-relaxed text-[var(--dl-mute)]">
                  Once FIFO layers or running averages hold open stock, costing methods cannot be
                  accidentally switched underneath live inventory—protecting audit accuracy and
                  month-end margin reports.
                </p>
              </div>
            </div>

            <h2 className="m-0 mb-2.5 text-[1.5rem] font-semibold leading-[1.2] text-[var(--dl-text)] md:text-[2.25rem]">
              Simple price &amp; profit calculator
            </h2>
            <p className="m-0 mb-8 max-w-[44em] text-base text-[var(--dl-mute)]">
              Works in any world currency. Enter what an item costs, pick your tax option, and
              optionally add monthly bills or online app fees before adding products to your
              catalog.
            </p>
            <div className="rounded-2xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-5 sm:p-8">
              <ProductCostingCalculator
                idPrefix="erp-roi"
                surface="public"
                defaultPreset="retail"
              />
            </div>
          </div>
        </section>

        <section id="erp-faq" className="bg-[var(--dl-bg)] py-12 sm:py-16">
          <div className="mx-auto max-w-[820px] px-4 sm:px-7">
            <h2 className="m-0 mb-4 text-[1.5rem] font-semibold leading-[1.2] text-[var(--dl-text)] md:text-[2.25rem]">
              Inventory &amp; ERP FAQs
            </h2>
            {ERP_FAQS.map((item) => (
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
                Replace spreadsheets with real-time valuation
              </h2>
              <p className="mx-auto mb-6 max-w-[36em] text-base text-[var(--dl-mute)]">
                Includes inventory costing, BOM recipes, purchasing, AP/AR, and automated GL
                reporting for $20/month flat.
              </p>
              <Link
                to="/auth"
                search={{ mode: "signup" }}
                className="dl-btn-pri inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg px-7 py-3 text-sm font-semibold transition-transform sm:w-auto"
              >
                <span>Explore ERP &amp; Accounting Free for 14 Days</span>
                <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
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

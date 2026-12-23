import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Barcode,
  CalendarClock,
  CheckCircle2,
  Printer,
  RefreshCw,
  Split,
  Store,
  WifiOff,
} from "lucide-react";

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

const POS_FAQS = [
  {
    question: "Can cashiers ring up sales if the internet goes down?",
    answer:
      "Yes. Daraven installs as a Progressive Web App backed by IndexedDB so cashiers can scan barcodes, apply discounts, record cash or digital sales, and print receipts completely offline. Queued receipts sync automatically when connection returns.",
  },
  {
    question: "Does it support batch expiry and serial number tracking?",
    answer:
      "Yes. Track lot/batch numbers with expiration alerts for pharmacies and groceries, and individual serial numbers for electronics, hardware, and appliances right from checkout and receiving.",
  },
  {
    question: "Can multiple branches share one catalog and stock ledger?",
    answer:
      "Yes. Manage unlimited registers, warehouses, and retail branches under one $20/month All-Access subscription with stock transfers and shift X/Z readings per register.",
  },
] as const;

export const Route = createFileRoute("/solutions/pos")({
  head: () =>
    buildPublicPageHead({
      title: "Offline Retail & F&B Point of Sale — Daraven POS",
      description:
        "Zero-downtime offline POS for retail, cafes, pharmacies, and multi-branch shops. Barcode scanning, split pay, shift X/Z readings, batch expiry, and live sync.",
      path: "/solutions/pos",
      keywords:
        "offline retail POS, cafe point of sale, pharmacy batch expiry POS, barcode POS PWA, shift X Z reading, multi-branch POS sync",
      structuredData: [
        buildOrganizationSchema(),
        buildSoftwareApplicationSchema(undefined, {
          name: "Daraven Offline Retail & F&B POS",
          urlPath: "/solutions/pos",
          description:
            "Offline-first Point of Sale with barcode scanning, split payments, batch expiry & serial tracking, receipt printing, X/Z readings, and multi-branch sync.",
        }),
        buildFaqPageSchema(POS_FAQS),
        buildBreadcrumbSchema([
          { name: "Home", path: "/" },
          { name: "Solutions", path: "/solutions/pos" },
          { name: "Offline Retail & F&B POS", path: "/solutions/pos" },
        ]),
      ],
    }),
  component: SolutionsPosPage,
});

const POS_CAPABILITIES = [
  {
    icon: WifiOff,
    title: "Zero-downtime offline checkout",
    detail:
      "Ring up orders seamlessly without WiFi or cellular data using local IndexedDB storage and automatic background sync once reconnected.",
  },
  {
    icon: Barcode,
    title: "Camera & USB barcode scanning",
    detail:
      "Scan SKUs directly with mobile WebRTC cameras on phones/tablets or plug in standard USB/Bluetooth HID scanners at the counter.",
  },
  {
    icon: Split,
    title: "Split & multi-tender payments",
    detail:
      "Accept cash, card, bank transfer, e-wallets, loyalty credits, and gift cards—combined cleanly in a single receipt.",
  },
  {
    icon: CheckCircle2,
    title: "Shift X & Z readings",
    detail:
      "Run interim X-Readings mid-shift and locked daily Z-Readings with expected vs counted cash reconciliation per register.",
  },
  {
    icon: CalendarClock,
    title: "Batch expiry & serial tracking",
    detail:
      "Monitor lot expiration dates for pharmacies and food service, plus individual serial numbers for warranties and high-value retail.",
  },
  {
    icon: Printer,
    title: "Receipt printing & digital copies",
    detail:
      "Print to thermal ESC/POS printers via browser, Bluetooth, or USB, or email frozen point-in-time receipts to customers.",
  },
  {
    icon: RefreshCw,
    title: "Real-time multi-branch stock sync",
    detail:
      "Every completed sale immediately updates on-hand counts, FIFO/AVCO cost layers, and low-stock transfer alerts across locations.",
  },
  {
    icon: Store,
    title: "Built for retail & food service",
    detail:
      "Handle dine-in tables, kitchen notes, modifiers/add-on groups, BOM recipe deductions, and quick-service takeaway from one register.",
  },
] as const;

function SolutionsPosPage() {
  const { signedInEmail, openingWorkspace, handleOpenWorkspace } = usePublicAuthSession();

  return (
    <div className="public-jakarta daraven-landing min-h-dvh w-full overflow-x-clip">
      <PublicNavbar
        signedInEmail={signedInEmail}
        openingWorkspace={openingWorkspace}
        onOpenWorkspace={() => void handleOpenWorkspace()}
        faqHref="#pos-faq"
      />

      <main>
        <section className="dl-hero-bg border-b border-[var(--dl-line)] py-14 sm:py-20">
          <div className="mx-auto max-w-[1180px] px-4 sm:px-7">
            <div className="max-w-[46em]">
              <p className="m-0 mb-3 text-xs font-semibold text-[var(--dl-sky)]">
                Solutions · Offline Retail &amp; F&amp;B Point of Sale
              </p>
              <h1 className="m-0 mb-4 text-[clamp(30px,5.5vw,52px)] font-semibold leading-[1.08] tracking-[-0.025em] text-[var(--dl-text)]">
                Checkout that keeps running even when the internet stops
              </h1>
              <p className="m-0 mb-7 text-[15px] leading-relaxed text-[var(--dl-mute)] sm:text-lg">
                Designed for retail stores, cafes, pharmacies, convenience stores, and multi-branch
                shops worldwide. Every sale updates inventory batches, shift totals, and your
                accounting ledger automatically—online or offline.
              </p>
              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                <Link
                  to="/auth"
                  search={{ mode: "signup" }}
                  className="dl-btn-pri inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg px-6 py-3 text-[15px] font-semibold transition-transform"
                >
                  <span>Start Free Retail POS Trial</span>
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
                <Link
                  to="/"
                  hash="tutorial"
                  className="inline-flex min-h-[46px] items-center justify-center rounded-lg border border-[var(--dl-line-strong)] bg-[var(--dl-surface)] px-6 py-3 text-[15px] font-semibold text-[var(--dl-text)] transition-colors hover:border-[var(--dl-sky)]"
                >
                  Watch Walkthrough
                </Link>
              </div>
              <p className="m-0 mt-3.5 text-xs font-medium text-[var(--dl-mute)]">
                No credit card required · Unlimited registers &amp; staff · $20/mo after 14 days
              </p>
            </div>
          </div>
        </section>

        {/* Offline Sync Flow */}
        <section className="bg-[var(--dl-bg)] py-12 sm:py-16">
          <div className="mx-auto max-w-[1180px] px-4 sm:px-7">
            <h2 className="m-0 mb-2.5 text-[clamp(24px,4vw,36px)] font-semibold text-[var(--dl-text)]">
              How zero-downtime offline sync works
            </h2>
            <p className="m-0 mb-8 max-w-[42em] text-[15px] text-[var(--dl-mute)]">
              No waiting for spinning loaders at the counter. Local queues protect every sale until
              connectivity returns.
            </p>
            <div className="grid gap-4 md:grid-cols-3">
              {[
                {
                  step: "01. Sell locally",
                  title: "Stored inside IndexedDB instantly",
                  body: "Cashiers scan items, calculate tax and discounts, and print receipts directly from the browser cache—zero round-trip required.",
                },
                {
                  step: "02. Track sync queue",
                  title: "Transparent per-register status",
                  body: "Inspect pending receipts, timestamps, and retry or resolve conflicts right from the built-in Offline Queue panel.",
                },
                {
                  step: "03. Reconcile automatically",
                  title: "Idempotent cloud posting",
                  body: "Each sale uses a unique receipt UUID so reconnecting never duplicates revenue, inventory deductions, or journal entries.",
                },
              ].map((card) => (
                <div
                  key={card.step}
                  className="rounded-2xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-5 sm:p-6"
                >
                  <p className="m-0 text-xs font-semibold text-[var(--dl-sky)]">{card.step}</p>
                  <h3 className="m-0 mt-2 text-lg font-semibold text-[var(--dl-text)]">
                    {card.title}
                  </h3>
                  <p className="m-0 mt-2 text-sm leading-relaxed text-[var(--dl-mute)]">
                    {card.body}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Capabilities Grid */}
        <section className="bg-[var(--dl-bg-alt)] py-12 sm:py-16 md:py-20">
          <div className="mx-auto max-w-[1180px] px-4 sm:px-7">
            <h2 className="m-0 mb-8 text-[clamp(24px,4vw,36px)] font-semibold text-[var(--dl-text)]">
              Everything your counter team needs
            </h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {POS_CAPABILITIES.map((cap) => {
                const Icon = cap.icon;
                return (
                  <div
                    key={cap.title}
                    className="rounded-xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-5"
                  >
                    <span className="inline-flex size-9 items-center justify-center rounded-lg border border-[var(--dl-line)] bg-[var(--dl-bg-alt)] text-[var(--dl-sky)]">
                      <Icon className="size-4" aria-hidden="true" />
                    </span>
                    <h3 className="m-0 mt-3 text-[15px] font-semibold text-[var(--dl-text)]">
                      {cap.title}
                    </h3>
                    <p className="m-0 mt-1.5 text-xs leading-relaxed text-[var(--dl-mute)] sm:text-[13px]">
                      {cap.detail}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="pos-faq" className="bg-[var(--dl-bg)] py-12 sm:py-16">
          <div className="mx-auto max-w-[820px] px-4 sm:px-7">
            <h2 className="m-0 mb-4 text-[clamp(24px,4vw,34px)] font-semibold text-[var(--dl-text)]">
              Point of Sale FAQs
            </h2>
            {POS_FAQS.map((item) => (
              <details key={item.question} className="border-b border-[var(--dl-line)] py-4">
                <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-4 text-base font-semibold text-[var(--dl-text)]">
                  <span>{item.question}</span>
                </summary>
                <p className="m-0 mt-2.5 text-sm leading-relaxed text-[var(--dl-mute)] sm:text-[15px]">
                  {item.answer}
                </p>
              </details>
            ))}
          </div>
        </section>

        {/* Final CTA */}
        <section className="bg-[var(--dl-bg)] pb-16 pt-4">
          <div className="mx-auto max-w-[1180px] px-4 sm:px-7">
            <div className="dl-end-bg rounded-2xl border border-[var(--dl-line)] px-6 py-10 text-center sm:py-14">
              <h2 className="m-0 mb-3 text-[clamp(24px,4vw,36px)] font-semibold text-[var(--dl-text)]">
                Ready for faster, uninterrupted checkout?
              </h2>
              <p className="mx-auto mb-6 max-w-[36em] text-sm text-[var(--dl-mute)] sm:text-base">
                Start your 14-day free trial with unlimited registers, unlimited staff, and all 24
                modules included.
              </p>
              <Link
                to="/auth"
                search={{ mode: "signup" }}
                className="dl-btn-pri inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg px-7 py-3 text-[15px] font-semibold transition-transform"
              >
                <span>Start Free Retail POS Trial</span>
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

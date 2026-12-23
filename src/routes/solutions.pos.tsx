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
    question: "How does pricing work if I operate more than one business?",
    answer:
      "Each $20/month All-Access subscription covers one business workspace with one primary location, unlimited team members, unlimited products, and shift X/Z readings. Additional businesses use their own subscription, and you can move inventory between them with Move Stock.",
  },
] as const;

export const Route = createFileRoute("/solutions/pos")({
  head: () =>
    buildPublicPageHead({
      title: "Offline Retail & F&B Point of Sale — Daraven POS",
      description:
        "Zero-downtime offline POS for retail, cafes, and pharmacies. Barcode scanning, split pay, shift X/Z readings, batch expiry, Commerce sync, and 1 business per subscription.",
      path: "/solutions/pos",
      keywords:
        "offline retail POS, cafe point of sale, pharmacy batch expiry POS, barcode POS PWA, shift X Z reading, BIR CAS POS",
      structuredData: [
        buildOrganizationSchema(),
        buildSoftwareApplicationSchema(undefined, {
          name: "Daraven Offline Retail & F&B POS",
          urlPath: "/solutions/pos",
          description:
            "Offline-first Point of Sale with barcode scanning, split payments, batch expiry & serial tracking, receipt printing, X/Z readings, Commerce, and tax compliance.",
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
    title: "Real-time stock & costing sync",
    detail:
      "Every completed sale immediately updates your business stock balance, FIFO/AVCO cost layers, and low-stock alerts—with Move Stock for transfers between separate businesses.",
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
        <section className="dl-hero-bg border-b border-[var(--dl-line)] py-12 sm:py-20">
          <div className="mx-auto max-w-[1180px] px-4 sm:px-7">
            <div className="max-w-[46em]">
              <p className="m-0 mb-3 text-xs font-semibold text-[var(--dl-sky)]">
                Solutions · Offline Retail &amp; F&amp;B Point of Sale
              </p>
              <h1 className="m-0 mb-4 text-[2rem] font-semibold leading-[1.12] tracking-[-0.025em] text-[var(--dl-text)] md:text-[3rem]">
                Checkout that keeps running even when the internet stops
              </h1>
              <p className="m-0 mb-7 text-base leading-relaxed text-[var(--dl-mute)]">
                Designed for retail stores, cafes, pharmacies, and convenience shops worldwide.
                Every sale updates inventory batches, shift totals, and your accounting ledger
                automatically—online or offline.
              </p>
              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                <Link
                  to="/auth"
                  search={{ mode: "signup" }}
                  className="dl-btn-pri inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg px-6 py-3 text-sm font-semibold transition-transform sm:w-auto"
                >
                  <span>Start Free Retail POS Trial</span>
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
                No credit card required · Unlimited registers &amp; staff · $20/mo after 14 days
              </p>
            </div>
          </div>
        </section>

        {/* Offline Sync Flow */}
        <section className="bg-[var(--dl-bg)] py-12 sm:py-16">
          <div className="mx-auto max-w-[1180px] px-4 sm:px-7">
            <h2 className="m-0 mb-2.5 text-[1.5rem] font-semibold leading-[1.2] text-[var(--dl-text)] md:text-[2.25rem]">
              How zero-downtime offline sync works
            </h2>
            <p className="m-0 mb-8 max-w-[42em] text-base text-[var(--dl-mute)]">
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
                  <h3 className="m-0 mt-2 text-xl font-semibold text-[var(--dl-text)] md:text-2xl">
                    {card.title}
                  </h3>
                  <p className="m-0 mt-2 text-base leading-relaxed text-[var(--dl-mute)]">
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
            <h2 className="m-0 mb-8 text-[1.5rem] font-semibold leading-[1.2] text-[var(--dl-text)] md:text-[2.25rem]">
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
                    <span className="inline-flex size-10 items-center justify-center rounded-lg border border-[var(--dl-line)] bg-[var(--dl-bg-alt)] text-[var(--dl-sky)]">
                      <Icon className="size-4" aria-hidden="true" />
                    </span>
                    <h3 className="m-0 mt-3 text-xl font-semibold text-[var(--dl-text)] md:text-2xl">
                      {cap.title}
                    </h3>
                    <p className="m-0 mt-1.5 text-sm leading-relaxed text-[var(--dl-mute)]">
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
            <h2 className="m-0 mb-4 text-[1.5rem] font-semibold leading-[1.2] text-[var(--dl-text)] md:text-[2.25rem]">
              Point of Sale FAQs
            </h2>
            {POS_FAQS.map((item) => (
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

        {/* Final CTA */}
        <section className="bg-[var(--dl-bg)] pb-14 pt-4 sm:pb-16">
          <div className="mx-auto max-w-[1180px] px-4 sm:px-7">
            <div className="dl-end-bg rounded-2xl border border-[var(--dl-line)] px-5 py-10 text-center sm:px-6 sm:py-14">
              <h2 className="m-0 mb-3 text-[1.5rem] font-semibold leading-[1.2] text-[var(--dl-text)] md:text-[2.25rem]">
                Ready for faster, uninterrupted checkout?
              </h2>
              <p className="mx-auto mb-6 max-w-[36em] text-base text-[var(--dl-mute)]">
                Start your 14-day free trial with unlimited team members and products, offline POS,
                Commerce, payroll, and global tax — 1 business per subscription.
              </p>
              <Link
                to="/auth"
                search={{ mode: "signup" }}
                className="dl-btn-pri inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg px-7 py-3 text-sm font-semibold transition-transform sm:w-auto"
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

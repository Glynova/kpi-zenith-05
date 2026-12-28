import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, Check } from "lucide-react";

import { BrandIdentity } from "@/components/brand-logo";
import { HeroTutorialShowcase } from "@/components/landing/hero-tutorial-showcase";
import { PayrollTutorialSection } from "@/components/landing/payroll-tutorial-section";
import { ProductCostingCalculator } from "@/components/landing/product-costing-calculator";
import { PublicFooter, PublicNavbar } from "@/components/landing/public-chrome";
import {
  CapabilityTrustBar,
  OfficialRegistrationSeals,
  PaymentMethodBadges,
} from "@/components/landing/trust-assets";
import { supabase } from "@/integrations/supabase/client";
import { ALL_ACCESS_TERMS, DEFAULT_ALL_ACCESS_SLUG, type AllAccessSlug } from "@/lib/billing";
import { appendPreviewDemoRequest } from "@/lib/demo-requests";
import { submitDemoRequest } from "@/lib/demo-requests.functions";
import {
  isValidWorkEmail,
  LANDING_FAQS,
  LANDING_PLAN_HIGHLIGHTS,
  resolveLandingPricingDisplay,
} from "@/lib/landing-data";
import { SUPPORT_EMAIL } from "@/lib/legal";
import { loadOfflineAuthUser } from "@/lib/offline-store";
import { postAuthDestination } from "@/lib/post-auth";
import { detectIsStandalone, useOnlineStatus } from "@/lib/pwa";
import { PHILIPPINES_SEO_FAQS } from "@/lib/seo";
import { extractErrorMessage } from "@/lib/setup-helpers";
import { isSupabaseConfigured } from "@/lib/shop-store";
import {
  getExplicitPreviewSignedInEmail,
  PREVIEW_AUTH_CHANGED_EVENT,
  PREVIEW_AUTH_STORAGE_KEY,
} from "@/lib/tax/local-fallback";

type SolutionCardItem = {
  index: string;
  to:
    | "/solutions/pos"
    | "/inventory-accounting"
    | "/dropshipping-suppliers"
    | "/global-tax-compliance";
  title: string;
  outcome: string;
  summary: string;
  featured?: boolean;
};

const OUTCOME_SOLUTIONS: readonly SolutionCardItem[] = [
  {
    index: "01",
    to: "/solutions/pos",
    title: "Offline Retail & F&B Point of Sale",
    outcome: "Keep selling even when WiFi drops",
    summary:
      "Fast barcode checkout, split payments, batch expiry & serial tracking, receipt printing, shift X/Z readings, and automatic branch sync when you reconnect.",
    featured: true,
  },
  {
    index: "02",
    to: "/inventory-accounting",
    title: "Automated Inventory & Cloud ERP",
    outcome: "Eliminate manual spreadsheets and double entry",
    summary:
      "Real-time FIFO and AVCO valuation layers, BOM/made-from recipes, purchase orders, AP/AR tracking, and balanced double-entry ledger entries on every sale.",
    featured: true,
  },
  {
    index: "03",
    to: "/dropshipping-suppliers",
    title: "Supplier & Dropshipping Workflows",
    outcome: "Route orders and track landed margins cleanly",
    summary:
      "Connect catalogs, trigger draft purchase orders from low-stock thresholds, calculate true landed unit cost, and keep returns tied to stock balances.",
  },
  {
    index: "04",
    to: "/global-tax-compliance",
    title: "Global Tax, VAT & Compliance Engine",
    outcome: "Stay audit-ready across local tax regimes",
    summary:
      "Configurable presets for US Sales Tax, EU/UK VAT, SG/AU/NZ GST, Philippine BIR CAS-ready journals and X/Z-Readings, immutable audit trails, and exportable reports.",
  },
];

export function DaravenLandingPage({
  region = "global",
}: { region?: "global" | "philippines" } = {}) {
  const isPhilippines = region === "philippines";
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isOnline = useOnlineStatus();
  const configured = isSupabaseConfigured();

  // Signed-in session awareness
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);
  const [openingWorkspace, setOpeningWorkspace] = useState(false);

  // Synced All-Access pricing term selector
  const [selectedSlug, setSelectedSlug] = useState<AllAccessSlug>(DEFAULT_ALL_ACCESS_SLUG);

  // Guided walkthrough lead form
  const [demoEmail, setDemoEmail] = useState("");
  const [submittingDemo, setSubmittingDemo] = useState(false);
  const [demoFeedback, setDemoFeedback] = useState<{
    tone: "error" | "success";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!configured) {
      const syncPreview = () => {
        setSignedInEmail(getExplicitPreviewSignedInEmail());
      };
      syncPreview();
      const handleStorage = (event: StorageEvent) => {
        if (event.key === PREVIEW_AUTH_STORAGE_KEY) syncPreview();
      };
      window.addEventListener(PREVIEW_AUTH_CHANGED_EVENT, syncPreview);
      window.addEventListener("storage", handleStorage);
      return () => {
        window.removeEventListener(PREVIEW_AUTH_CHANGED_EVENT, syncPreview);
        window.removeEventListener("storage", handleStorage);
      };
    }

    let active = true;
    const syncAuthAndOfflineResume = async () => {
      try {
        if (isOnline) {
          const { data } = await supabase.auth.getUser();
          if (!active) return;
          if (data.user?.email) {
            setSignedInEmail(data.user.email);
            return;
          }
        }
      } catch {
        // Ignore network errors and inspect local offline session
      }
      const cached = await loadOfflineAuthUser().catch(() => null);
      if (!active) return;
      setSignedInEmail(cached?.email ?? null);
      if (cached?.id && !isOnline && detectIsStandalone()) {
        const dest = await postAuthDestination();
        if (active) {
          void navigate({ to: dest, replace: true });
        }
      }
    };
    void syncAuthAndOfflineResume();

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) {
        setSignedInEmail(session?.user?.email ?? null);
      }
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [configured, isOnline, navigate]);

  async function handleOpenWorkspace() {
    setOpeningWorkspace(true);
    try {
      const destination = await postAuthDestination();
      void navigate({ to: destination });
    } finally {
      setOpeningWorkspace(false);
    }
  }

  const selectedTerm = useMemo(
    () => ALL_ACCESS_TERMS.find((item) => item.slug === selectedSlug) ?? ALL_ACCESS_TERMS[0],
    [selectedSlug],
  );
  const pricingDisplay = useMemo(() => resolveLandingPricingDisplay(selectedTerm), [selectedTerm]);
  const faqs = isPhilippines ? PHILIPPINES_SEO_FAQS : LANDING_FAQS;

  async function handleDemoSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (submittingDemo) return;
    if (!isValidWorkEmail(demoEmail)) {
      setDemoFeedback({
        tone: "error",
        text: "Enter a valid work email, like you@company.com.",
      });
      return;
    }

    const emailToSubmit = demoEmail.trim();
    const sourcePage = typeof window !== "undefined" ? window.location.pathname || "/" : "/";

    setSubmittingDemo(true);
    setDemoFeedback(null);
    try {
      if (!configured) {
        appendPreviewDemoRequest({
          email: emailToSubmit,
          sourcePage,
          selectedPlanSlug: selectedSlug,
        });
      } else {
        const result = await submitDemoRequest({
          data: {
            email: emailToSubmit,
            sourcePage,
            selectedPlanSlug: selectedSlug,
          },
        });
        if (result.mode === "preview") {
          appendPreviewDemoRequest({
            email: emailToSubmit,
            sourcePage: result.sourcePage,
            selectedPlanSlug: result.selectedPlanSlug,
          });
        }
      }

      void queryClient.invalidateQueries({ queryKey: ["admin", "demo-requests"] });
      void queryClient.invalidateQueries({ queryKey: ["admin", "overview"] });
      setDemoFeedback({
        tone: "success",
        text: "Request received. We will follow up by email within one business day.",
      });
      setDemoEmail("");
    } catch (error) {
      setDemoFeedback({
        tone: "error",
        text: extractErrorMessage(error, "Could not submit your request. Please try again."),
      });
    } finally {
      setSubmittingDemo(false);
    }
  }

  return (
    <div className="public-jakarta daraven-landing min-h-dvh w-full overflow-x-clip bg-[var(--dl-bg)] text-[var(--dl-text)]">
      <a
        href="#top"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-[var(--dl-blue)] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        Skip to main content
      </a>

      <PublicNavbar
        signedInEmail={signedInEmail}
        openingWorkspace={openingWorkspace}
        onOpenWorkspace={handleOpenWorkspace}
        promoMode="landing"
        faqHref="#faq"
      />

      <main id="top">
        {/* 1. Centered Proposition Hero */}
        <section className="dl-hero-bg border-b border-[var(--dl-line)]">
          <div className="mx-auto max-w-[1180px] px-4 pb-12 pt-12 sm:px-7 sm:pb-16 sm:pt-16 lg:pb-24 lg:pt-20">
            <div className="mx-auto max-w-[48rem] text-center">
              <h1 className="m-0 mb-5 text-3xl font-semibold leading-[1.12] tracking-[-0.025em] text-[var(--dl-text)] [text-wrap:balance] sm:mb-6 sm:text-4xl md:text-5xl">
                {isPhilippines ? (
                  <>
                    Offline POS, BIR CAS, and inventory{" "}
                    <span className="bg-gradient-to-r from-[var(--dl-sky-bright)] to-[var(--dl-blue)] bg-clip-text text-transparent">
                      built for Philippine retail.
                    </span>
                  </>
                ) : (
                  <>
                    Run POS, inventory, accounting, and suppliers from{" "}
                    <span className="bg-gradient-to-r from-[var(--dl-sky-bright)] to-[var(--dl-blue)] bg-clip-text text-transparent">
                      one connected system.
                    </span>
                  </>
                )}
              </h1>

              <p className="mx-auto mb-8 max-w-[38em] text-base leading-relaxed text-[var(--dl-mute)]">
                {isPhilippines
                  ? "Keep selling through brownouts and slow internet with PayMongo QR Ph, FIFO/AVCO costing, batch expiry and serial tracking, X/Z-Readings, BIR CAS sales journals, and Form 2307 EWT/CWT."
                  : "Sell online or completely offline. Every checkout updates stock levels, FIFO/AVCO costing, supplier orders, and double-entry books automatically—so your team never enters data twice."}
              </p>

              <div className="flex flex-col items-center justify-center gap-3 sm:flex-row sm:flex-wrap sm:gap-3.5">
                <Link
                  to="/auth"
                  search={{ mode: "signup", plan: selectedSlug }}
                  className="dl-btn-pri inline-flex min-h-[46px] w-full items-center justify-center whitespace-nowrap rounded-lg px-6 py-3 text-sm font-semibold transition-transform sm:w-auto"
                >
                  Start 14-day free trial
                </Link>
                <a
                  href="#tutorial"
                  className="inline-flex min-h-[46px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--dl-line-strong)] bg-[var(--dl-surface)] px-6 py-3 text-sm font-semibold text-[var(--dl-text)] transition-colors hover:border-[var(--dl-sky)] sm:w-auto"
                >
                  <span>Watch walkthrough</span>
                  <ArrowRight className="size-4" aria-hidden="true" />
                </a>
              </div>

              <p className="m-0 mt-5 text-sm leading-relaxed text-[var(--dl-mute)]">
                No credit card required
                <span aria-hidden="true" className="mx-2">
                  ·
                </span>
                Unlimited users &amp; stores
                <span aria-hidden="true" className="mx-2">
                  ·
                </span>
                Cancel anytime
              </p>
            </div>
          </div>
        </section>

        {/* 2. Factual Product Capability Strip (No unverified vanity numbers) */}
        <section aria-label="Core platform capabilities" className="bg-[var(--dl-bg)]">
          <CapabilityTrustBar />
        </section>

        {/* 3. Demo Video + Official Business Registration & Compliance Seals */}
        <section
          id="tutorial"
          className="scroll-mt-20 bg-[var(--dl-bg)] py-12 sm:scroll-mt-24 sm:py-16 md:py-20"
        >
          <div className="mx-auto max-w-[1180px] px-4 sm:px-7">
            <div className="mx-auto mb-8 max-w-[42em] text-center sm:mb-10">
              <h2 className="m-0 mb-3 text-2xl font-semibold leading-[1.2] tracking-[-0.02em] text-[var(--dl-text)] [text-wrap:balance] md:text-4xl">
                See Daraven in action
              </h2>
              <p className="m-0 text-base leading-relaxed text-[var(--dl-mute)]">
                Walk through shop setup, barcode time-clocking, offline POS checkout, daily close,
                and tax reporting in one narrated tour.
              </p>
            </div>

            <div className="mx-auto max-w-[880px]">
              <HeroTutorialShowcase />

              {/* Logo compliance placed directly inside the main proof & demo showcase */}
              <div className="mt-10 border-t border-[var(--dl-line)] pt-8 sm:mt-12 sm:pt-10">
                <OfficialRegistrationSeals heading="Registered operating entity & business permits" />
                <p className="m-0 mt-4 text-sm leading-relaxed text-[var(--dl-mute)]">
                  Encrypted in transit and at rest
                  <span aria-hidden="true" className="mx-2">
                    ·
                  </span>
                  Role-based staff permissions
                  <span aria-hidden="true" className="mx-2">
                    ·
                  </span>
                  Immutable audit trail
                  <span aria-hidden="true" className="mx-2">
                    ·
                  </span>
                  Direct support at{" "}
                  <a
                    href={`mailto:${SUPPORT_EMAIL}`}
                    className="font-medium text-[var(--dl-sky)] hover:underline"
                  >
                    {SUPPORT_EMAIL}
                  </a>
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 4. Outcome-Focused Solutions (Direct routes, zero fake metrics) */}
        <section
          id="solutions"
          className="scroll-mt-20 border-y border-[var(--dl-line)] bg-[var(--dl-bg-alt)] py-12 sm:scroll-mt-24 sm:py-16 md:py-20"
        >
          <div className="mx-auto max-w-[1180px] px-4 sm:px-7">
            <div className="mb-8 flex flex-wrap items-end justify-between gap-4 sm:mb-10">
              <div className="max-w-[38em]">
                <h2 className="m-0 mb-2.5 text-2xl font-semibold leading-[1.2] tracking-[-0.02em] text-[var(--dl-text)] [text-wrap:balance] md:text-4xl">
                  Built around the workflows that protect margin
                </h2>
                <p className="m-0 text-base leading-relaxed text-[var(--dl-mute)]">
                  Every workflow runs on the same database. Choose the area that matches your
                  operation to see full capabilities.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {OUTCOME_SOLUTIONS.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  className="group flex min-w-0 flex-col justify-between gap-5 rounded-2xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-6 transition-colors duration-200 hover:border-[var(--dl-sky)] sm:p-7"
                >
                  <div className="space-y-2.5">
                    <p className="tabular-nums m-0 text-sm font-semibold text-[var(--dl-sky)]">
                      {item.index}. {item.outcome}
                    </p>
                    <h3 className="m-0 text-xl font-semibold leading-snug text-[var(--dl-text)] md:text-2xl">
                      {item.title}
                    </h3>
                    <p className="m-0 text-base leading-relaxed text-[var(--dl-mute)]">
                      {item.summary}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--dl-sky)]">
                    <span>Explore {item.title.split(" ")[0]} workflow</span>
                    <ArrowRight
                      className="size-4 transition-transform duration-150 group-hover:translate-x-0.5"
                      aria-hidden="true"
                    />
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </section>

        {/* 5. Dedicated PH Payroll Tutorial (Inline multi-device walkthrough) */}
        <PayrollTutorialSection />

        {/* 6. Business Costing & Margin Calculator */}
        <section
          id="try"
          className="scroll-mt-20 bg-[var(--dl-bg)] py-12 sm:scroll-mt-24 sm:py-16 md:py-20"
        >
          <div className="mx-auto max-w-[1180px] px-4 sm:px-7">
            <div className="mb-8 max-w-[44em]">
              <h2 className="m-0 mb-2.5 text-2xl font-semibold leading-[1.2] tracking-[-0.02em] text-[var(--dl-text)] [text-wrap:balance] md:text-4xl">
                Find the right price in seconds
              </h2>
              <p className="m-0 text-base leading-relaxed text-[var(--dl-mute)]">
                Works with every world currency. Start with your item cost and profit goal, then tap
                More details anytime for extra costs, monthly bills, and in-store vs online app
                profits.
              </p>
            </div>

            <div className="rounded-2xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-5 sm:p-8">
              <ProductCostingCalculator
                idPrefix="home-roi"
                surface="public"
                defaultPreset="retail"
              />
            </div>
          </div>
        </section>

        {/* 6. Transparent All-Access Pricing + Payment Trust Badges */}
        <section
          id="pricing"
          className="scroll-mt-20 border-y border-[var(--dl-line)] bg-[var(--dl-bg-alt)] py-12 sm:scroll-mt-24 sm:py-16 md:py-20"
        >
          <div className="mx-auto max-w-[1180px] px-4 sm:px-7">
            <div className="mx-auto mb-8 max-w-[38em] text-center sm:mb-10">
              <h2 className="m-0 mb-2.5 text-2xl font-semibold leading-[1.2] tracking-[-0.02em] text-[var(--dl-text)] [text-wrap:balance] md:text-4xl">
                One flat price. Everything included.
              </h2>
              <p className="m-0 text-base leading-relaxed text-[var(--dl-mute)]">
                Start with a full 14-day free trial. 1 business per subscription, unlimited team
                members and products, and zero module add-on fees.
              </p>
            </div>

            <div className="mx-auto max-w-[660px]">
              <div className="rounded-2xl border border-[var(--dl-blue)] bg-[var(--dl-surface)] px-5 py-8 text-center sm:px-10 sm:py-10">
                <h3 className="m-0 text-xl font-semibold text-[var(--dl-text)] md:text-2xl">
                  Daraven All Access
                </h3>
                <p className="m-0 mt-1 text-sm text-[var(--dl-mute)]">
                  1 business per subscription · Billed in USD or PHP equivalent
                </p>

                <div className="tabular-nums mb-1.5 mt-5 text-4xl font-semibold leading-[1.05] text-[var(--dl-text)] sm:text-5xl">
                  {pricingDisplay.monthlyLabel}
                  <span className="text-base font-medium text-[var(--dl-mute)]">
                    {" "}
                    / month per business
                  </span>
                </div>

                <p aria-live="polite" className="m-0 min-h-[1.6em] text-sm text-[var(--dl-mute)]">
                  {pricingDisplay.cadenceNote}
                </p>

                <div
                  role="group"
                  aria-label="Billing term"
                  className="mb-2 mt-6 flex flex-wrap justify-center gap-2 sm:grid sm:grid-cols-7"
                >
                  {ALL_ACCESS_TERMS.map((term) => {
                    const active = term.slug === selectedSlug;
                    return (
                      <button
                        key={term.slug}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setSelectedSlug(term.slug)}
                        className={`grid min-h-[46px] min-w-[68px] flex-1 basis-[calc(25%-0.5rem)] cursor-pointer place-content-center whitespace-nowrap rounded-lg border px-1.5 py-2 text-center text-sm font-medium transition-colors sm:min-w-0 sm:basis-auto sm:px-1 sm:py-2.5 ${
                          active
                            ? "border-[var(--dl-blue)] bg-[var(--dl-blue)] text-white"
                            : "border-[var(--dl-line)] bg-[var(--dl-bg)] text-[var(--dl-mute)] hover:border-[var(--dl-sky)] hover:text-[var(--dl-text)]"
                        }`}
                      >
                        <span>{term.shortLabel}</span>
                        {term.discountPct > 0 && (
                          <small
                            className={`text-sm font-semibold ${
                              active ? "text-white" : "text-[var(--dl-sky)]"
                            }`}
                          >
                            -{term.discountPct}%
                          </small>
                        )}
                      </button>
                    );
                  })}
                </div>

                <ul className="mb-7 mt-7 grid list-none gap-x-6 gap-y-3 border-t border-[var(--dl-line)] p-0 pt-6 text-left text-sm text-[var(--dl-mute)] sm:grid-cols-2">
                  {LANDING_PLAN_HIGHLIGHTS.map((bullet) => (
                    <li key={bullet} className="flex items-start gap-2.5">
                      <Check
                        className="mt-0.5 size-4 shrink-0 text-[var(--dl-sky)]"
                        aria-hidden="true"
                      />
                      <span>{bullet}</span>
                    </li>
                  ))}
                </ul>

                {signedInEmail ? (
                  <Link
                    to="/pricing"
                    className="dl-btn-pri inline-flex min-h-[46px] w-full items-center justify-center rounded-lg px-6 py-3.5 text-sm font-semibold transition-transform"
                  >
                    Manage All Access
                  </Link>
                ) : (
                  <Link
                    to="/auth"
                    search={{ mode: "signup", plan: selectedSlug }}
                    className="dl-btn-pri inline-flex min-h-[46px] w-full items-center justify-center rounded-lg px-6 py-3.5 text-sm font-semibold transition-transform"
                  >
                    Start 14-day free trial
                  </Link>
                )}

                <div className="mt-5 space-y-2">
                  <p className="m-0 text-sm text-[var(--dl-mute)]">
                    No credit card required to start trial · Accepted checkout methods:
                  </p>
                  <PaymentMethodBadges compact />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 7. Focused FAQ */}
        <section
          id="faq"
          className="scroll-mt-20 bg-[var(--dl-bg)] py-12 sm:scroll-mt-24 sm:py-16 md:py-20"
        >
          <div className="mx-auto max-w-[820px] px-4 sm:px-7">
            <h2 className="m-0 mb-4 text-2xl font-semibold leading-[1.2] tracking-[-0.02em] text-[var(--dl-text)] md:text-4xl">
              Common questions
            </h2>
            <div>
              {faqs.map((item) => (
                <details
                  key={item.question}
                  className="border-b border-[var(--dl-line)] py-4 sm:py-5"
                >
                  <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-4 text-base font-semibold text-[var(--dl-text)]">
                    <span>{item.question}</span>
                  </summary>
                  <p className="m-0 mt-2.5 max-w-[46em] text-base leading-relaxed text-[var(--dl-mute)]">
                    {item.answer}
                  </p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* 8. Final Conversion Block */}
        <section
          id="demo"
          className="scroll-mt-20 bg-[var(--dl-bg)] pb-14 pt-2 sm:scroll-mt-24 sm:pb-20"
        >
          <div className="mx-auto max-w-[1180px] px-4 sm:px-7">
            <div className="dl-end-bg rounded-2xl border border-[var(--dl-line)] px-5 py-10 text-center sm:px-8 sm:py-14">
              <div className="mb-5 flex justify-center">
                <BrandIdentity />
              </div>
              <h2 className="m-0 mb-3 text-2xl font-semibold leading-[1.2] tracking-[-0.02em] text-[var(--dl-text)] [text-wrap:balance] md:text-4xl">
                Ready to simplify your store operations?
              </h2>
              <p className="mx-auto max-w-[36em] text-base leading-relaxed text-[var(--dl-mute)]">
                Leave your work email for a guided walkthrough, or jump straight into your own
                14-day free trial.
              </p>

              <form
                onSubmit={handleDemoSubmit}
                noValidate
                className="mx-auto mt-6 flex max-w-lg flex-col items-stretch justify-center gap-3 sm:mt-7 sm:max-w-none sm:flex-row sm:items-center"
              >
                <input
                  type="email"
                  value={demoEmail}
                  onChange={(e) => setDemoEmail(e.target.value)}
                  placeholder="you@company.com"
                  aria-label="Work email"
                  className="min-h-[46px] w-full rounded-lg border border-[var(--dl-line-strong)] bg-[var(--dl-bg)] px-4 py-3 text-base font-medium text-[var(--dl-text)] placeholder:text-[var(--dl-mute)]/75 focus:border-[var(--dl-sky)] focus:outline-none sm:w-[320px]"
                />
                <button
                  type="submit"
                  disabled={submittingDemo}
                  className="dl-btn-pri min-h-[46px] w-full cursor-pointer whitespace-nowrap rounded-lg px-6 py-3 text-sm font-semibold transition-transform disabled:cursor-not-allowed disabled:opacity-65 sm:w-auto"
                >
                  {submittingDemo ? "Booking..." : "Book walkthrough"}
                </button>
              </form>

              {demoFeedback && (
                <div
                  role="status"
                  className={`mt-4 text-sm font-medium ${
                    demoFeedback.tone === "error" ? "text-[#d93025]" : "text-[var(--dl-sky)]"
                  }`}
                >
                  {demoFeedback.text}
                </div>
              )}

              <p className="m-0 mt-5 text-sm text-[var(--dl-mute)]">
                Prefer to explore right now?{" "}
                <Link
                  to="/auth"
                  search={{ mode: "signup", plan: selectedSlug }}
                  className="font-semibold text-[var(--dl-sky)] hover:underline"
                >
                  Start 14-day free trial
                </Link>
              </p>
            </div>
          </div>
        </section>
      </main>

      {/* Compliance seals already featured prominently inside the #tutorial demo showcase */}
      <PublicFooter showSeals={false} />
    </div>
  );
}

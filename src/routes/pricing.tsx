import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Check } from "lucide-react";

import {
  PublicFooter,
  PublicNavbar,
  usePublicAuthSession,
} from "@/components/landing/public-chrome";
import { ALL_ACCESS_TERMS, DEFAULT_ALL_ACCESS_SLUG, type AllAccessSlug } from "@/lib/billing";
import { LANDING_PLAN_HIGHLIGHTS, resolveLandingPricingDisplay } from "@/lib/landing-data";

export const Route = createFileRoute("/pricing")({
  component: PricingPage,
});

function PricingPage() {
  const { signedInEmail, openingWorkspace, handleOpenWorkspace } = usePublicAuthSession();
  const [selectedSlug, setSelectedSlug] = useState<AllAccessSlug>(DEFAULT_ALL_ACCESS_SLUG);
  const selectedTerm =
    ALL_ACCESS_TERMS.find((term) => term.slug === selectedSlug) ?? ALL_ACCESS_TERMS[0];
  const pricing = resolveLandingPricingDisplay(selectedTerm);

  return (
    <div className="public-jakarta daraven-landing flex min-h-dvh w-full flex-col overflow-x-clip bg-[var(--dl-bg)] text-[var(--dl-text)]">
      <PublicNavbar
        signedInEmail={signedInEmail}
        openingWorkspace={openingWorkspace}
        onOpenWorkspace={() => void handleOpenWorkspace()}
        showPromo={false}
      />

      <main className="flex-1 py-12 sm:py-16">
        <div className="mx-auto max-w-[960px] px-4 sm:px-7">
          <div className="text-center">
            <p className="text-sm font-semibold text-[var(--dl-sky)]">Simple All-Access Pricing</p>
            <h1 className="mt-2 text-3xl font-bold tracking-[-0.025em] sm:text-4xl">
              One plan with every ERP &amp; POS module
            </h1>
            <p className="mx-auto mt-3 max-w-xl text-sm text-[var(--dl-mute)] sm:text-base">
              Start with a 14-day free trial. Pick a longer term anytime to save up to 20%.
            </p>
          </div>

          <div className="mt-8 flex flex-wrap justify-center gap-2">
            {ALL_ACCESS_TERMS.map((term) => {
              const active = term.slug === selectedSlug;
              return (
                <button
                  key={term.slug}
                  type="button"
                  onClick={() => setSelectedSlug(term.slug)}
                  className={`rounded-full border px-4 py-2 text-sm font-semibold transition ${
                    active
                      ? "border-[var(--dl-blue)] bg-[var(--dl-blue)] text-white"
                      : "border-[var(--dl-line)] bg-[var(--dl-surface)] text-[var(--dl-text)] hover:border-[var(--dl-sky)]"
                  }`}
                >
                  {term.label}
                  {term.discountPct > 0 ? ` (-${term.discountPct}%)` : ""}
                </button>
              );
            })}
          </div>

          <div className="mt-8 rounded-2xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-6 shadow-[var(--dl-panel-shadow)] sm:p-8">
            <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="text-sm font-semibold text-[var(--dl-mute)]">
                  All-Access · {selectedTerm.label}
                </p>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="tabular-nums text-4xl font-extrabold text-[var(--dl-text)] sm:text-5xl">
                    {pricing.monthlyLabel}
                  </span>
                  <span className="text-sm text-[var(--dl-mute)]">/ month</span>
                </div>
                <p className="mt-2 text-sm text-[var(--dl-mute)]">{pricing.cadenceNote}</p>
              </div>
              <Link
                to="/auth"
                className="dl-btn-pri inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg px-6 text-sm font-semibold"
              >
                <span>Start 14-day free trial</span>
                <ArrowRight className="size-4" />
              </Link>
            </div>

            <ul className="mt-8 grid gap-3 border-t border-[var(--dl-line)] pt-6 text-sm sm:grid-cols-2">
              {LANDING_PLAN_HIGHLIGHTS.map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <Check className="mt-0.5 size-4 shrink-0 text-[var(--dl-blue)]" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </main>

      <PublicFooter />
    </div>
  );
}

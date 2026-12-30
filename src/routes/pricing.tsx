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
import { buildPublicPageHead } from "@/lib/seo";

export const Route = createFileRoute("/pricing")({
  head: () => ({
    ...buildPublicPageHead({
      title: "Pricing — Daraven All-Access ERP & POS",
      description:
        "Simple All-Access pricing with a 14-day free trial. POS, FIFO/AVCO inventory, payroll, accounting, and tax compliance in one subscription.",
      path: "/pricing",
    }),
  }),
  component: PricingPage,
});

function PricingPage() {
  const { signedInEmail, openingWorkspace, handleOpenWorkspace } = usePublicAuthSession();
  const [selectedSlug, setSelectedSlug] = useState<AllAccessSlug>(DEFAULT_ALL_ACCESS_SLUG);

  const selectedTerm = ALL_ACCESS_TERMS.find((t) => t.slug === selectedSlug) ?? ALL_ACCESS_TERMS[0];
  const pricing = resolveLandingPricingDisplay(selectedTerm);

  return (
    <div className="public-jakarta daraven-landing min-h-dvh w-full overflow-x-clip">
      <PublicNavbar
        signedInEmail={signedInEmail}
        openingWorkspace={openingWorkspace}
        onOpenWorkspace={() => void handleOpenWorkspace()}
        activeNav="pricing"
      />

      <main className="mx-auto max-w-[1120px] px-4 py-12 sm:px-7 sm:py-16">
        <div className="mx-auto max-w-2xl text-center">
          <h1 className="text-3xl font-semibold leading-tight tracking-[-0.025em] text-[var(--dl-text)] sm:text-5xl">
            One All-Access plan for your entire business
          </h1>
          <p className="mt-4 text-base text-[var(--dl-mute)]">
            Every plan includes a 14-day free trial on your first business, unlimited team members,
            and all active POS, inventory, payroll, and tax modules.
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
                className={`rounded-[10px] border px-3.5 py-2 text-sm font-semibold transition ${
                  active
                    ? "border-[var(--dl-sky)] bg-[var(--dl-blue)] text-white"
                    : "border-[var(--dl-line)] bg-[var(--dl-surface)] text-[var(--dl-text)] hover:border-[var(--dl-line-strong)]"
                }`}
              >
                {term.label}
                {term.discountPct > 0 ? ` (-${term.discountPct}%)` : ""}
              </button>
            );
          })}
        </div>

        <div className="mx-auto mt-8 max-w-xl rounded-2xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-6 shadow-[var(--dl-panel-shadow)] sm:p-8">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold text-[var(--dl-text)]">{selectedTerm.name}</h2>
              <p className="mt-1 text-sm text-[var(--dl-mute)]">{selectedTerm.description}</p>
            </div>
            <div className="text-left sm:text-right">
              <div className="text-3xl font-bold tabular-nums text-[var(--dl-text)]">
                {pricing.monthlyLabel}
                <span className="text-sm font-medium text-[var(--dl-mute)]">/mo</span>
              </div>
              <div className="mt-1 max-w-[240px] text-xs text-[var(--dl-mute)]">
                {pricing.cadenceNote}
              </div>
            </div>
          </div>

          <ul className="mt-6 space-y-2.5 border-t border-[var(--dl-line)] pt-6 text-sm text-[var(--dl-text)]">
            {LANDING_PLAN_HIGHLIGHTS.map((item) => (
              <li key={item} className="flex items-start gap-2.5">
                <Check className="mt-0.5 size-4 shrink-0 text-[var(--dl-sky)]" />
                <span>{item}</span>
              </li>
            ))}
          </ul>

          <Link
            to="/auth"
            search={{ mode: "signup", plan: selectedTerm.slug }}
            className="dl-btn-pri mt-7 h-12 w-full px-5 text-sm"
          >
            <span>Start 14-day free trial</span>
            <ArrowRight className="size-4" />
          </Link>
        </div>
      </main>

      <PublicFooter />
    </div>
  );
}

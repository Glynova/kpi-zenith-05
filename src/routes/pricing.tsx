import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Check } from "lucide-react";

import { PublicFooter } from "@/components/landing/public-chrome";
import { PublicPricingHeader } from "@/components/public-pricing-header";
import { ALL_ACCESS_TERMS, DEFAULT_ALL_ACCESS_SLUG, type AllAccessSlug } from "@/lib/billing";
import {
  LANDING_FAQS,
  LANDING_PLAN_HIGHLIGHTS,
  resolveLandingPricingDisplay,
} from "@/lib/landing-data";

export const Route = createFileRoute("/pricing")({
  component: PricingPage,
});

function PricingPage() {
  const [selectedSlug, setSelectedSlug] = useState<AllAccessSlug>(DEFAULT_ALL_ACCESS_SLUG);
  const selectedTerm = ALL_ACCESS_TERMS.find((t) => t.slug === selectedSlug) ?? ALL_ACCESS_TERMS[0];
  const display = resolveLandingPricingDisplay(selectedTerm);

  return (
    <div className="public-jakarta daraven-landing flex min-h-dvh w-full flex-col overflow-x-clip bg-[var(--dl-bg)] text-[var(--dl-text)]">
      <PublicPricingHeader />

      <main className="flex-1">
        <section className="dl-hero-bg border-b border-[var(--dl-line)] py-12 sm:py-16 md:py-20">
          <div className="mx-auto max-w-[960px] px-4 text-center sm:px-7">
            <h1 className="text-3xl font-semibold leading-[1.12] tracking-[-0.025em] text-[var(--dl-text)] sm:text-4xl md:text-5xl">
              Simple, All-Access pricing
            </h1>
            <p className="mx-auto mt-4 max-w-[42em] text-base leading-relaxed text-[var(--dl-mute)]">
              One plan covering offline POS, FIFO/AVCO inventory, Commerce, Payroll, Global Tax, and
              accounting — with unlimited team members and products.
            </p>

            <div className="mx-auto mt-10 max-w-2xl rounded-2xl border border-[var(--dl-blue)] bg-[var(--dl-surface)] p-6 text-center sm:p-10">
              <h2 className="text-xl font-semibold text-[var(--dl-text)] md:text-2xl">
                Daraven All Access
              </h2>
              <p className="mt-1 text-sm text-[var(--dl-mute)]">
                1 business per subscription · 14-day free trial
              </p>

              <div className="tabular-nums mt-5 text-4xl font-semibold leading-[1.05] text-[var(--dl-text)] sm:text-5xl">
                {display.monthlyLabel}
                <span className="ml-1 text-base font-medium text-[var(--dl-mute)]">/ month</span>
              </div>
              <p aria-live="polite" className="mt-2 min-h-[1.6em] text-sm text-[var(--dl-mute)]">
                {display.cadenceNote}
              </p>

              <div className="mt-6 flex flex-wrap justify-center gap-2">
                {ALL_ACCESS_TERMS.map((term) => {
                  const active = term.slug === selectedTerm.slug;
                  return (
                    <button
                      key={term.slug}
                      type="button"
                      onClick={() => setSelectedSlug(term.slug)}
                      className={`min-h-10 rounded-lg border px-3.5 text-sm font-semibold transition-colors ${
                        active
                          ? "border-[var(--dl-blue)] bg-[var(--dl-blue)] text-white"
                          : "border-[var(--dl-line)] bg-[var(--dl-bg)] text-[var(--dl-mute)] hover:border-[var(--dl-sky)] hover:text-[var(--dl-text)]"
                      }`}
                    >
                      {term.label}
                      {term.discountPct > 0 ? ` · -${term.discountPct}%` : ""}
                    </button>
                  );
                })}
              </div>

              <ul className="mx-auto mt-8 grid max-w-lg gap-2.5 text-left text-sm text-[var(--dl-text)]">
                {LANDING_PLAN_HIGHLIGHTS.map((item) => (
                  <li key={item} className="flex items-start gap-2.5">
                    <Check className="mt-0.5 size-4 shrink-0 text-[var(--dl-blue)]" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>

              <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
                <Link
                  to="/auth"
                  className="dl-btn-pri inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-lg px-6 text-sm font-semibold"
                >
                  <span>Start 14-day free trial</span>
                  <ArrowRight className="size-4" />
                </Link>
              </div>
            </div>
          </div>
        </section>

        <section className="py-12 sm:py-16">
          <div className="mx-auto max-w-[780px] px-4 sm:px-7">
            <h2 className="text-center text-2xl font-semibold text-[var(--dl-text)] md:text-3xl">
              Frequently asked questions
            </h2>
            <div className="mt-8 space-y-4">
              {LANDING_FAQS.map((faq) => (
                <div
                  key={faq.question}
                  className="rounded-2xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-5 sm:p-6"
                >
                  <h3 className="text-base font-semibold text-[var(--dl-text)]">{faq.question}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[var(--dl-mute)]">{faq.answer}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}

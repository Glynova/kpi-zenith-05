import { createFileRoute, Link } from "@tanstack/react-router";
import { Check } from "lucide-react";

import { PublicFooter } from "@/components/landing/public-chrome";
import { PublicPricingHeader } from "@/components/public-pricing-header";
import { ALL_ACCESS_TERMS, ALL_ACCESS_TRIAL_DAYS, formatUSD } from "@/lib/billing";
import { LANDING_PLAN_HIGHLIGHTS } from "@/lib/landing-data";
import { buildPublicPageHead } from "@/lib/seo";

export const Route = createFileRoute("/pricing")({
  head: () =>
    buildPublicPageHead({
      title: "Pricing — Daraven ERP & POS",
      description:
        "Simple All-Access pricing at $20/month per business with a 14-day free trial, unlimited team members, and all POS, inventory, accounting, and tax modules.",
      path: "/pricing",
    }),
  component: PricingPage,
});

function PricingPage() {
  return (
    <div className="public-jakarta daraven-landing min-h-dvh w-full bg-[var(--dl-bg)] text-[var(--dl-text)]">
      <PublicPricingHeader />
      <main className="mx-auto max-w-6xl px-5 py-12 sm:px-8 sm:py-16">
        <div className="mx-auto max-w-2xl text-center">
          <h1 className="text-3xl font-semibold tracking-tight text-[var(--dl-text)] sm:text-5xl">
            Simple All-Access pricing
          </h1>
          <p className="mt-3 text-base text-[var(--dl-mute)]">
            Every business starts with a {ALL_ACCESS_TRIAL_DAYS}-day free trial. Unlimited team
            members and products included.
          </p>
        </div>

        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {ALL_ACCESS_TERMS.map((term) => (
            <div
              key={term.slug}
              className="flex flex-col rounded-2xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-5 shadow-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-[var(--dl-text)]">{term.label}</h2>
                {term.discountPct > 0 ? (
                  <span className="rounded-md bg-[var(--dl-track)] px-2 py-0.5 text-xs font-semibold text-[var(--dl-blue)]">
                    Save {term.discountPct}%
                  </span>
                ) : null}
              </div>
              <div className="mt-4 flex items-baseline gap-1">
                <span className="tabular-nums text-3xl font-bold text-[var(--dl-text)]">
                  {formatUSD(term.monthlyUsd)}
                </span>
                <span className="text-sm text-[var(--dl-mute)]">/mo</span>
              </div>
              <p className="mt-1 text-xs text-[var(--dl-mute)]">
                {formatUSD(term.totalUsd)} billed per {term.label.toLowerCase()}
              </p>
              <Link
                to="/auth"
                search={{ mode: "signup", plan: term.slug }}
                className="dl-btn-pri mt-5 inline-flex h-10 items-center justify-center rounded-lg px-4 text-sm font-semibold"
              >
                Start free trial
              </Link>
            </div>
          ))}
        </div>

        <div className="mt-12 rounded-2xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-6 sm:p-8">
          <h2 className="text-lg font-semibold text-[var(--dl-text)]">Included in every plan</h2>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {LANDING_PLAN_HIGHLIGHTS.map((item) => (
              <li key={item} className="flex items-start gap-2.5 text-sm text-[var(--dl-mute)]">
                <Check className="mt-0.5 size-4 shrink-0 text-[var(--dl-blue)]" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}

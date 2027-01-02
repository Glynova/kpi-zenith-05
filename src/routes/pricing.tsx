import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Check } from "lucide-react";

import { PublicFooter } from "@/components/landing/public-chrome";
import { PublicPricingHeader } from "@/components/public-pricing-header";
import {
  ALL_ACCESS_TERMS,
  DEFAULT_ALL_ACCESS_SLUG,
  formatUSD,
  type AllAccessSlug,
} from "@/lib/billing";
import { LANDING_FAQS, LANDING_PLAN_HIGHLIGHTS } from "@/lib/landing-data";

export const Route = createFileRoute("/pricing")({
  component: PricingPage,
});

function PricingPage() {
  const [selectedSlug, setSelectedSlug] = useState<AllAccessSlug>(DEFAULT_ALL_ACCESS_SLUG);
  const [promoCode, setPromoCode] = useState<string>("");
  const term = ALL_ACCESS_TERMS.find((t) => t.slug === selectedSlug) ?? ALL_ACCESS_TERMS[0];

  return (
    <div className="public-jakarta daraven-landing flex min-h-dvh w-full flex-col overflow-x-clip bg-[var(--dl-bg)] text-[var(--dl-text)]">
      <PublicPricingHeader onUsePromo={(code) => setPromoCode(code)} />

      <main className="flex-1">
        <section className="dl-hero-bg border-b border-[var(--dl-line)] py-12 sm:py-16 md:py-20">
          <div className="mx-auto max-w-[1040px] px-4 sm:px-7">
            <div className="mx-auto max-w-[680px] text-center">
              <p className="text-sm font-semibold text-[var(--dl-sky)]">
                Simple All-Access pricing
              </p>
              <h1 className="mt-2 text-3xl font-semibold leading-[1.12] tracking-[-0.025em] sm:text-4xl md:text-5xl">
                Every ERP, POS & tax tool for $20/month
              </h1>
              <p className="mt-4 text-base text-[var(--dl-mute)]">
                1 business per subscription · Unlimited products & team members · 14-day free trial
              </p>
              {promoCode && (
                <p className="mt-3 inline-block rounded-lg border border-[var(--dl-line-strong)] bg-[var(--dl-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--dl-blue)]">
                  Promo code selected: {promoCode}
                </p>
              )}
            </div>

            <div className="mx-auto mt-10 max-w-[780px] rounded-2xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-6 shadow-[var(--dl-panel-shadow)] sm:p-8">
              <div className="flex flex-col gap-4 border-b border-[var(--dl-line)] pb-6 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-xl font-semibold">Daraven All-Access</h2>
                  <p className="mt-1 text-sm text-[var(--dl-mute)]">{term.description}</p>
                </div>
                <div className="shrink-0 text-left sm:text-right">
                  <div className="tabular-nums text-4xl font-bold">
                    {formatUSD(term.monthlyUsd, { decimals: false })}
                    <span className="text-base font-medium text-[var(--dl-mute)]">/mo</span>
                  </div>
                  <p className="mt-1 text-xs text-[var(--dl-mute)]">
                    {term.months === 1
                      ? "Billed monthly after 14-day trial"
                      : `${formatUSD(term.totalUsd, { decimals: false })} per ${term.label.toLowerCase()}${term.discountPct > 0 ? ` (${term.discountPct}% off)` : ""}`}
                  </p>
                </div>
              </div>

              <div className="mt-5 flex flex-wrap gap-2">
                {ALL_ACCESS_TERMS.map((item) => {
                  const active = item.slug === term.slug;
                  return (
                    <button
                      key={item.slug}
                      type="button"
                      onClick={() => setSelectedSlug(item.slug)}
                      className={
                        active
                          ? "rounded-lg bg-[var(--dl-blue)] px-3 py-2 text-xs font-semibold text-white"
                          : "rounded-lg border border-[var(--dl-line-strong)] bg-[var(--dl-bg)] px-3 py-2 text-xs font-semibold text-[var(--dl-text)] hover:border-[var(--dl-sky)]"
                      }
                    >
                      {item.shortLabel}
                      {item.discountPct > 0 ? ` · -${item.discountPct}%` : ""}
                    </button>
                  );
                })}
              </div>

              <ul className="mt-6 grid gap-3 text-sm sm:grid-cols-2">
                {LANDING_PLAN_HIGHLIGHTS.map((highlight) => (
                  <li key={highlight} className="flex items-start gap-2.5">
                    <Check className="mt-0.5 size-4 shrink-0 text-[var(--dl-blue)]" />
                    <span>{highlight}</span>
                  </li>
                ))}
              </ul>

              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <Link
                  to="/auth"
                  search={{ mode: "signup", plan: term.slug }}
                  className="dl-btn-pri inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-lg px-6 text-sm font-semibold"
                >
                  <span>Start 14-day free trial</span>
                  <ArrowRight className="size-4" />
                </Link>
              </div>
            </div>

            <div className="mx-auto mt-14 max-w-[780px] space-y-4">
              <h2 className="text-xl font-semibold">Frequently asked questions</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                {LANDING_FAQS.map((faq) => (
                  <div
                    key={faq.question}
                    className="rounded-xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-5"
                  >
                    <h3 className="text-sm font-semibold">{faq.question}</h3>
                    <p className="mt-2 text-xs leading-relaxed text-[var(--dl-mute)]">
                      {faq.answer}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}

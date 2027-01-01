import { Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";

import {
  PublicFooter,
  PublicNavbar,
  usePublicAuthSession,
} from "@/components/landing/public-chrome";

export function SolutionOverviewPage({
  eyebrow,
  title,
  summary,
  highlights,
  statValue,
  statLabel,
}: {
  eyebrow: string;
  title: string;
  summary: string;
  highlights: readonly string[];
  statValue: string;
  statLabel: string;
}) {
  const { signedInEmail, openingWorkspace, handleOpenWorkspace } = usePublicAuthSession();

  return (
    <div className="public-jakarta daraven-landing flex min-h-dvh w-full flex-col overflow-x-clip bg-[var(--dl-bg)] text-[var(--dl-text)]">
      <PublicNavbar
        signedInEmail={signedInEmail}
        openingWorkspace={openingWorkspace}
        onOpenWorkspace={() => void handleOpenWorkspace()}
        showPromo={false}
      />

      <main className="flex-1">
        <section className="dl-hero-bg border-b border-[var(--dl-line)] py-12 sm:py-16 md:py-20">
          <div className="mx-auto max-w-[960px] px-4 sm:px-7">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--dl-mute)] hover:text-[var(--dl-text)]"
            >
              <ArrowLeft className="size-4" />
              <span>Back to overview</span>
            </Link>

            <p className="mt-6 text-sm font-semibold text-[var(--dl-sky)]">{eyebrow}</p>
            <h1 className="mt-2 text-3xl font-semibold leading-[1.12] tracking-[-0.025em] text-[var(--dl-text)] sm:text-4xl md:text-5xl">
              {title}
            </h1>
            <p className="mt-4 max-w-[44em] text-base leading-relaxed text-[var(--dl-mute)]">
              {summary}
            </p>

            <div className="mt-8 grid gap-6 rounded-2xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-6 sm:grid-cols-[1fr_auto] sm:items-center sm:p-8">
              <ul className="space-y-3 text-sm text-[var(--dl-text)]">
                {highlights.map((item) => (
                  <li key={item} className="flex items-start gap-2.5">
                    <Check className="mt-0.5 size-4 shrink-0 text-[var(--dl-blue)]" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
              <div className="rounded-xl border border-[var(--dl-line)] bg-[var(--dl-bg)] px-6 py-5 text-center sm:min-w-[180px]">
                <div className="tabular-nums text-3xl font-semibold text-[var(--dl-text)]">
                  {statValue}
                </div>
                <div className="mt-1 text-xs font-medium text-[var(--dl-mute)]">{statLabel}</div>
              </div>
            </div>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link
                to="/auth"
                className="dl-btn-pri inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-lg px-6 text-sm font-semibold"
              >
                <span>Start free trial</span>
                <ArrowRight className="size-4" />
              </Link>
              <Link
                to="/pricing"
                className="inline-flex min-h-[46px] items-center justify-center rounded-lg border border-[var(--dl-line-strong)] bg-[var(--dl-surface)] px-6 text-sm font-semibold text-[var(--dl-text)] transition-colors hover:border-[var(--dl-sky)]"
              >
                View pricing
              </Link>
            </div>
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}

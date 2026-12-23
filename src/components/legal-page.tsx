import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, ChevronDown } from "lucide-react";

import {
  PublicFooter,
  PublicNavbar,
  usePublicAuthSession,
} from "@/components/landing/public-chrome";

export interface LegalSection {
  id: string;
  title: string;
  body: ReactNode;
}

/**
 * Shared full-page layout for dedicated public legal routes (/terms, /privacy).
 * Uses the unified public navbar/footer with a collapsible mobile table of contents.
 */
export function LegalPage({
  docKey,
  title,
  subtitle,
  effectiveDate,
  version,
  summaryTitle,
  summaryBody,
  sections,
}: {
  docKey: "terms" | "privacy";
  title: string;
  subtitle: string;
  effectiveDate: string;
  version: string;
  summaryTitle: string;
  summaryBody: ReactNode;
  sections: LegalSection[];
}) {
  const { signedInEmail, openingWorkspace, handleOpenWorkspace } = usePublicAuthSession();
  const [tocOpen, setTocOpen] = useState(false);

  return (
    <div className="public-jakarta daraven-landing min-h-dvh w-full overflow-x-clip">
      <PublicNavbar
        signedInEmail={signedInEmail}
        openingWorkspace={openingWorkspace}
        onOpenWorkspace={() => void handleOpenWorkspace()}
        showPromo={false}
        activeNav={docKey}
      />

      <main>
        {/* Legal Hero */}
        <section className="dl-hero-bg border-b border-[var(--dl-line)] py-10 sm:py-16">
          <div className="mx-auto max-w-[1180px] px-4 sm:px-7">
            <div className="max-w-[74ch]">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium text-[var(--dl-mute)]">
                <span>Legal documentation</span>
                <span aria-hidden="true">·</span>
                <span>Version {version}</span>
                <span aria-hidden="true">·</span>
                <span>Effective {effectiveDate}</span>
              </div>

              <h1 className="mt-3.5 text-[2rem] font-semibold leading-[1.12] tracking-[-0.025em] text-[var(--dl-text)] md:text-[3rem]">
                {title}
              </h1>
              <p className="mt-4 text-base leading-relaxed text-[var(--dl-mute)]">{subtitle}</p>

              <div className="mt-6 rounded-2xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-5 sm:mt-7 sm:p-6">
                <h2 className="text-sm font-semibold text-[var(--dl-sky)]">{summaryTitle}</h2>
                <div className="mt-2 text-base leading-relaxed text-[var(--dl-mute)]">
                  {summaryBody}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Body with Collapsible Mobile Index + Sticky Desktop Index */}
        <section className="py-10 sm:py-16">
          <div className="mx-auto grid max-w-[1180px] gap-8 px-4 sm:px-7 lg:grid-cols-[270px_1fr] lg:items-start lg:gap-12">
            <aside className="space-y-4 lg:sticky lg:top-[96px]">
              {/* Mobile collapsible TOC */}
              <div className="rounded-2xl border border-[var(--dl-line)] bg-[var(--dl-surface)] lg:hidden">
                <button
                  type="button"
                  aria-expanded={tocOpen}
                  aria-controls="legal-toc-list"
                  onClick={() => setTocOpen((open) => !open)}
                  className="flex min-h-[48px] w-full cursor-pointer items-center justify-between gap-2 px-4 py-3 text-left text-sm font-semibold text-[var(--dl-text)]"
                >
                  <span>On this page ({sections.length} sections)</span>
                  <ChevronDown
                    className={`size-4 shrink-0 text-[var(--dl-mute)] transition-transform duration-150 ${
                      tocOpen ? "rotate-180" : ""
                    }`}
                    aria-hidden="true"
                  />
                </button>
                {tocOpen && (
                  <nav
                    id="legal-toc-list"
                    aria-label="On this page"
                    className="border-t border-[var(--dl-line)] px-3 py-2"
                  >
                    <ol className="m-0 list-none space-y-0.5 p-0 text-sm">
                      {sections.map((section, index) => (
                        <li key={section.id}>
                          <a
                            href={`#${section.id}`}
                            onClick={() => setTocOpen(false)}
                            className="flex min-h-[44px] items-center gap-2 rounded-lg px-2 py-2 text-[var(--dl-mute)] transition-colors hover:bg-[var(--dl-bg-alt)] hover:text-[var(--dl-text)]"
                          >
                            <span className="w-5 shrink-0 font-semibold tabular-nums text-[var(--dl-sky)]">
                              {index + 1}.
                            </span>
                            <span>{section.title}</span>
                          </a>
                        </li>
                      ))}
                    </ol>
                  </nav>
                )}
              </div>

              {/* Desktop sticky TOC */}
              <nav
                aria-label="On this page"
                className="hidden rounded-2xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-5 lg:block"
              >
                <h2 className="text-sm font-semibold text-[var(--dl-text)]">On this page</h2>
                <ol className="mt-3 space-y-1.5 text-sm">
                  {sections.map((section, index) => (
                    <li key={section.id}>
                      <a
                        href={`#${section.id}`}
                        className="flex items-baseline gap-2 rounded-lg px-2 py-1.5 text-[var(--dl-mute)] transition-colors hover:bg-[var(--dl-bg-alt)] hover:text-[var(--dl-text)]"
                      >
                        <span className="w-5 shrink-0 font-semibold tabular-nums text-[var(--dl-sky)]">
                          {index + 1}.
                        </span>
                        <span>{section.title}</span>
                      </a>
                    </li>
                  ))}
                </ol>
              </nav>

              <div className="rounded-2xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-4 text-sm sm:p-5">
                <div className="font-semibold text-[var(--dl-text)]">Related document</div>
                <p className="mt-1 text-xs leading-relaxed text-[var(--dl-mute)]">
                  {docKey === "terms"
                    ? "Review how merchant, employee, and customer records are handled under Republic Act No. 10173."
                    : "Review account duties, All-Access billing terms, tax notices, and limitation of liability."}
                </p>
                <Link
                  to={docKey === "terms" ? "/privacy" : "/terms"}
                  className="mt-2 inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-[var(--dl-sky)] hover:underline sm:min-h-0 sm:pt-1"
                >
                  <span>
                    {docKey === "terms" ? "Read Privacy Policy" : "Read Terms and Conditions"}
                  </span>
                  <ArrowUpRight className="size-4" />
                </Link>
              </div>
            </aside>

            <article className="min-w-0 max-w-[72ch] space-y-10">
              {sections.map((section, index) => (
                <section
                  key={section.id}
                  id={section.id}
                  className="scroll-mt-24 border-b border-[var(--dl-line)] pb-10 last:border-b-0 last:pb-0"
                >
                  <h2 className="text-[1.5rem] font-semibold leading-[1.2] tracking-[-0.015em] text-[var(--dl-text)] md:text-[2.25rem]">
                    {index + 1}. {section.title}
                  </h2>
                  <div className="mt-4 space-y-3.5 text-base leading-[1.7] text-[var(--dl-mute)]">
                    {section.body}
                  </div>
                </section>
              ))}
            </article>
          </div>
        </section>
      </main>

      <PublicFooter showSeals={false} />
    </div>
  );
}

import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowUpRight, Moon, Sun } from "lucide-react";

import { BrandIdentity } from "@/components/brand-logo";
import { PublicSupportLinks } from "@/components/support-channels";
import { supabase } from "@/integrations/supabase/client";
import { LEGAL_ENTITY_NAME, LEGAL_PARENT_ENTITY } from "@/lib/legal";
import { postAuthDestination } from "@/lib/post-auth";
import { isSupabaseConfigured } from "@/lib/shop-store";
import {
  getExplicitPreviewSignedInEmail,
  PREVIEW_AUTH_CHANGED_EVENT,
  PREVIEW_AUTH_STORAGE_KEY,
} from "@/lib/tax/local-fallback";
import { useTheme } from "@/lib/theme";

export interface LegalSection {
  id: string;
  title: string;
  body: ReactNode;
}

/**
 * Shared full-page layout for dedicated public legal routes (/terms, /privacy).
 * Matches the Daraven landing light-blue & midnight-navy theme with Plus Jakarta Sans.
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
  const navigate = useNavigate();
  const { theme, toggle: toggleTheme } = useTheme();
  const configured = isSupabaseConfigured();

  const [scrolled, setScrolled] = useState(false);
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);
  const [openingWorkspace, setOpeningWorkspace] = useState(false);

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 10);
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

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
    void supabase.auth
      .getUser()
      .then(({ data }) => {
        if (active) {
          setSignedInEmail(data.user?.email ?? null);
        }
      })
      .catch(() => {});

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) {
        setSignedInEmail(session?.user?.email ?? null);
      }
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [configured]);

  async function handleOpenWorkspace() {
    setOpeningWorkspace(true);
    try {
      const destination = await postAuthDestination();
      navigate({ to: destination });
    } finally {
      setOpeningWorkspace(false);
    }
  }

  return (
    <div className="public-jakarta daraven-landing min-h-dvh w-full overflow-x-clip">
      <header
        id="tb"
        className={`sticky top-0 z-30 border-b backdrop-blur-md transition-colors duration-200 ${
          scrolled
            ? "border-[var(--dl-line)] bg-[var(--dl-header-bg)]"
            : "border-transparent bg-[var(--dl-header-bg)]"
        }`}
      >
        <div className="mx-auto flex h-[74px] max-w-[1180px] items-center justify-between gap-4 px-5 sm:px-7 md:gap-8">
          <Link
            to="/"
            aria-label="Daraven ERP home"
            className="shrink-0 whitespace-nowrap focus-visible:outline-none"
          >
            <BrandIdentity />
          </Link>

          <nav
            aria-label="Public navigation"
            className="hidden items-center gap-7 text-sm font-medium text-[var(--dl-mute)] md:flex"
          >
            <Link
              to="/"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-[var(--dl-text)]"
            >
              Home
            </Link>
            <Link
              to="/pricing"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-[var(--dl-text)]"
            >
              Pricing
            </Link>
            <Link
              to="/terms"
              className={`shrink-0 whitespace-nowrap transition-colors ${
                docKey === "terms"
                  ? "font-semibold text-[var(--dl-text)]"
                  : "hover:text-[var(--dl-text)]"
              }`}
            >
              Terms
            </Link>
            <Link
              to="/privacy"
              className={`shrink-0 whitespace-nowrap transition-colors ${
                docKey === "privacy"
                  ? "font-semibold text-[var(--dl-text)]"
                  : "hover:text-[var(--dl-text)]"
              }`}
            >
              Privacy
            </Link>
          </nav>

          <div className="flex shrink-0 items-center gap-2.5">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              className="inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--dl-line)] bg-[var(--dl-surface)] text-[var(--dl-text)] transition-colors hover:border-[var(--dl-sky)]"
            >
              {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </button>

            {signedInEmail ? (
              <button
                type="button"
                disabled={openingWorkspace}
                onClick={handleOpenWorkspace}
                className="dl-btn-pri inline-flex h-10 shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg px-5 text-sm font-semibold transition-transform disabled:opacity-60"
              >
                {openingWorkspace ? "Opening..." : "Open shop"}
              </button>
            ) : (
              <Link
                to="/auth"
                search={{ mode: "signin" }}
                className="dl-btn-pri inline-flex h-10 shrink-0 items-center justify-center whitespace-nowrap rounded-lg px-5 text-sm font-semibold transition-transform"
              >
                Login
              </Link>
            )}
          </div>
        </div>
      </header>

      <main>
        {/* Legal Hero */}
        <section className="dl-hero-bg border-b border-[var(--dl-line)] py-12 sm:py-16">
          <div className="mx-auto max-w-[1180px] px-5 sm:px-7">
            <div className="max-w-[74ch]">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium text-[var(--dl-mute)]">
                <span>Legal documentation</span>
                <span aria-hidden="true">·</span>
                <span>Version {version}</span>
                <span aria-hidden="true">·</span>
                <span>Effective {effectiveDate}</span>
              </div>

              <h1 className="mt-3.5 text-[clamp(30px,4.2vw,48px)] font-semibold leading-[1.12] tracking-[-0.025em] text-[var(--dl-text)]">
                {title}
              </h1>
              <p className="mt-4 text-base leading-relaxed text-[var(--dl-mute)] sm:text-[17px]">
                {subtitle}
              </p>

              <div className="mt-7 rounded-2xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-5 sm:p-6">
                <h2 className="text-sm font-semibold text-[var(--dl-sky)]">{summaryTitle}</h2>
                <div className="mt-2 text-sm leading-relaxed text-[var(--dl-mute)]">
                  {summaryBody}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Body with Sticky Section Index + Numbered Clauses */}
        <section className="py-12 sm:py-16">
          <div className="mx-auto grid max-w-[1180px] gap-10 px-5 sm:px-7 lg:grid-cols-[270px_1fr] lg:items-start lg:gap-12">
            <aside className="space-y-4 lg:sticky lg:top-[96px]">
              <nav
                aria-label="On this page"
                className="rounded-2xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-5"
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

              <div className="rounded-2xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-5 text-sm">
                <div className="font-semibold text-[var(--dl-text)]">Related document</div>
                <p className="mt-1 text-xs leading-relaxed text-[var(--dl-mute)]">
                  {docKey === "terms"
                    ? "Review how merchant, employee, and customer records are handled under Republic Act No. 10173."
                    : "Review account duties, All-Access billing terms, tax notices, and limitation of liability."}
                </p>
                <Link
                  to={docKey === "terms" ? "/privacy" : "/terms"}
                  className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--dl-sky)] hover:underline"
                >
                  <span>
                    {docKey === "terms" ? "Read Privacy Policy" : "Read Terms and Conditions"}
                  </span>
                  <ArrowUpRight className="size-4" />
                </Link>
              </div>
            </aside>

            <article className="max-w-[72ch] space-y-10">
              {sections.map((section, index) => (
                <section
                  key={section.id}
                  id={section.id}
                  className="scroll-mt-24 border-b border-[var(--dl-line)] pb-10 last:border-b-0 last:pb-0"
                >
                  <h2 className="text-xl font-semibold tracking-[-0.015em] text-[var(--dl-text)] sm:text-2xl">
                    {index + 1}. {section.title}
                  </h2>
                  <div className="mt-4 space-y-3.5 text-[15px] leading-[1.7] text-[var(--dl-mute)] sm:text-base">
                    {section.body}
                  </div>
                </section>
              ))}
            </article>
          </div>
        </section>
      </main>

      <div className="mx-auto max-w-[1180px] px-5 sm:px-7">
        <footer className="flex flex-col gap-5 border-t border-[var(--dl-line)] py-7 text-[13px] text-[var(--dl-mute)]">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4">
              <BrandIdentity />
              <span>
                © 2026 {LEGAL_ENTITY_NAME} · Operated by {LEGAL_PARENT_ENTITY}.
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-5 font-medium">
              <Link to="/" className="hover:text-[var(--dl-text)] hover:underline">
                Home
              </Link>
              <Link to="/pricing" className="hover:text-[var(--dl-text)] hover:underline">
                Pricing
              </Link>
              <Link to="/terms" className="hover:text-[var(--dl-text)] hover:underline">
                Terms
              </Link>
              <Link to="/privacy" className="hover:text-[var(--dl-text)] hover:underline">
                Privacy
              </Link>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--dl-line)]/70 pt-4">
            <PublicSupportLinks />
          </div>
        </footer>
      </div>
    </div>
  );
}

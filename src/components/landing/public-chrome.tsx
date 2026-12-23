import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { ChevronDown, Globe, Layers, Menu, Moon, Store, Truck, WifiOff, X } from "lucide-react";

import { BrandIdentity } from "@/components/brand-logo";
import { OfficialRegistrationSeals } from "@/components/landing/trust-assets";
import { PublicPromoBanner } from "@/components/public-promo-banner";
import { PWAInstallButton } from "@/components/pwa-controls";
import { PublicSupportLinks } from "@/components/support-channels";
import { supabase } from "@/integrations/supabase/client";
import { loadOfflineAuthUser } from "@/lib/offline-store";
import { postAuthDestination } from "@/lib/post-auth";
import { detectIsStandalone, useOnlineStatus } from "@/lib/pwa";
import { isSupabaseConfigured } from "@/lib/shop-store";
import {
  getExplicitPreviewSignedInEmail,
  PREVIEW_AUTH_CHANGED_EVENT,
  PREVIEW_AUTH_STORAGE_KEY,
} from "@/lib/tax/local-fallback";
import { useTheme } from "@/lib/theme";

export type SolutionNavLink = {
  to:
    | "/solutions/pos"
    | "/inventory-accounting"
    | "/dropshipping-suppliers"
    | "/global-tax-compliance";
  title: string;
  description: string;
  icon: typeof Store;
};

export const SOLUTION_LINKS: readonly SolutionNavLink[] = [
  {
    to: "/solutions/pos",
    title: "Offline Retail & F&B POS",
    description: "Zero-downtime checkout, barcodes, split pay, and branch sync",
    icon: Store,
  },
  {
    to: "/inventory-accounting",
    title: "Inventory & Cloud ERP",
    description: "FIFO/AVCO costing, BOM recipes, POs, AP/AR, and live ledger",
    icon: Layers,
  },
  {
    to: "/dropshipping-suppliers",
    title: "Dropshipping & Suppliers",
    description: "Automated order routing, SKU sync, landed cost, and returns",
    icon: Truck,
  },
  {
    to: "/global-tax-compliance",
    title: "Global Tax & Compliance",
    description: "US Sales Tax, EU/UK VAT, SG/AU/NZ GST, and PH BIR CAS",
    icon: Globe,
  },
];

export function usePublicAuthSession(options?: { allowOfflineRedirect?: boolean }) {
  const navigate = useNavigate();
  const isOnline = useOnlineStatus();
  const configured = isSupabaseConfigured();
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);
  const [openingWorkspace, setOpeningWorkspace] = useState(false);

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
      if (options?.allowOfflineRedirect && cached?.id && !isOnline && detectIsStandalone()) {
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
  }, [configured, isOnline, navigate, options?.allowOfflineRedirect]);

  async function handleOpenWorkspace() {
    setOpeningWorkspace(true);
    try {
      const destination = await postAuthDestination();
      void navigate({ to: destination });
    } finally {
      setOpeningWorkspace(false);
    }
  }

  return { signedInEmail, openingWorkspace, handleOpenWorkspace, isOnline };
}

export function PublicNavbar({
  signedInEmail,
  openingWorkspace,
  onOpenWorkspace,
  promoMode = "landing",
  onUsePromo,
  showPromo = true,
  faqHref = "/#faq",
}: {
  signedInEmail: string | null;
  openingWorkspace: boolean;
  onOpenWorkspace: () => void;
  promoMode?: "landing" | "pricing";
  onUsePromo?: (code: string) => void;
  showPromo?: boolean;
  faqHref?: string;
}) {
  const { theme, toggle: toggleTheme } = useTheme();
  const isOnline = useOnlineStatus();
  const [scrolled, setScrolled] = useState(false);
  const [solutionsOpen, setSolutionsOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 10);
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    if (!solutionsOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setSolutionsOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSolutionsOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [solutionsOpen]);

  return (
    <header
      id="tb"
      className={`sticky top-0 z-30 border-b backdrop-blur-md transition-colors duration-200 ${
        scrolled
          ? "border-[var(--dl-line)] bg-[var(--dl-header-bg)]"
          : "border-transparent bg-[var(--dl-header-bg)]"
      }`}
    >
      {showPromo && <PublicPromoBanner mode={promoMode} onUsePromo={onUsePromo} />}

      <div className="mx-auto flex h-16 max-w-[1180px] items-center justify-between gap-3 px-4 sm:h-[72px] sm:gap-5 sm:px-7">
        {/* Zone 1: Brand artwork */}
        <Link
          to="/"
          aria-label="Daraven ERP home"
          className="min-w-0 shrink-0 whitespace-nowrap focus-visible:outline-none [&_.brand-artwork]:h-7 sm:[&_.brand-artwork]:h-8"
        >
          <BrandIdentity />
        </Link>

        {/* Zone 2: Desktop primary navigation */}
        <nav
          aria-label="Primary navigation"
          className="hidden items-center gap-6 text-sm font-medium text-[var(--dl-mute)] lg:flex"
        >
          <div ref={dropdownRef} className="relative">
            <button
              type="button"
              aria-expanded={solutionsOpen}
              aria-haspopup="menu"
              onClick={() => setSolutionsOpen((open) => !open)}
              className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap py-2 transition-colors hover:text-[var(--dl-text)]"
            >
              <span>Solutions</span>
              <ChevronDown
                className={`size-3.5 transition-transform duration-150 ${
                  solutionsOpen ? "rotate-180" : ""
                }`}
                aria-hidden="true"
              />
            </button>

            {solutionsOpen && (
              <div
                role="menu"
                className="absolute left-0 top-full z-40 mt-2 w-[360px] rounded-2xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-2 shadow-[0_20px_50px_-20px_rgba(10,30,80,0.28)]"
              >
                {SOLUTION_LINKS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      role="menuitem"
                      onClick={() => setSolutionsOpen(false)}
                      className="flex items-start gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-[var(--dl-bg-alt)]"
                    >
                      <span className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-[var(--dl-line)] bg-[var(--dl-bg)] text-[var(--dl-sky)]">
                        <Icon className="size-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-[var(--dl-text)]">
                          {item.title}
                        </span>
                        <span className="mt-0.5 block text-xs leading-snug text-[var(--dl-mute)]">
                          {item.description}
                        </span>
                      </span>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>

          <Link
            to="/"
            hash="tutorial"
            className="shrink-0 whitespace-nowrap transition-colors hover:text-[var(--dl-text)]"
          >
            Walkthrough
          </Link>
          <Link
            to="/pricing"
            className="shrink-0 whitespace-nowrap transition-colors hover:text-[var(--dl-text)]"
          >
            Pricing
          </Link>
          <a
            href={faqHref}
            className="shrink-0 whitespace-nowrap transition-colors hover:text-[var(--dl-text)]"
          >
            FAQ
          </a>
        </nav>

        {/* Zone 3: Actions */}
        <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
          {!isOnline && (
            <span
              role="status"
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 text-xs font-semibold text-amber-700 dark:text-amber-300"
            >
              <WifiOff className="size-3.5 shrink-0" />
              <span className="hidden sm:inline">Offline</span>
            </span>
          )}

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
              onClick={onOpenWorkspace}
              className="dl-btn-pri inline-flex h-10 shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg px-4 text-sm font-semibold transition-transform disabled:opacity-60"
            >
              {openingWorkspace ? "Opening..." : "Open shop"}
            </button>
          ) : (
            <>
              <Link
                to="/auth"
                search={{ mode: "signin" }}
                className="hidden h-10 shrink-0 items-center justify-center whitespace-nowrap px-2.5 text-sm font-medium text-[var(--dl-mute)] transition-colors hover:text-[var(--dl-text)] sm:inline-flex"
              >
                Login
              </Link>
              <Link
                to="/auth"
                search={{ mode: "signup" }}
                className="dl-btn-pri hidden h-10 shrink-0 items-center justify-center whitespace-nowrap rounded-lg px-4 text-sm font-semibold transition-transform sm:inline-flex"
              >
                Start Free Trial
              </Link>
            </>
          )}

          <button
            type="button"
            aria-expanded={mobileMenuOpen}
            aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
            onClick={() => setMobileMenuOpen((open) => !open)}
            className="inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[var(--dl-line)] bg-[var(--dl-surface)] text-[var(--dl-text)] lg:hidden"
          >
            {mobileMenuOpen ? <X className="size-4.5" /> : <Menu className="size-4.5" />}
          </button>
        </div>
      </div>

      {/* Mobile navigation drawer */}
      {mobileMenuOpen && (
        <div className="border-t border-[var(--dl-line)] bg-[var(--dl-surface)] px-4 pb-5 pt-3 lg:hidden">
          <p className="m-0 mb-2 px-2 text-xs font-semibold text-[var(--dl-mute)]">Solutions</p>
          <div className="grid gap-1">
            {SOLUTION_LINKS.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-[44px] items-center gap-3 rounded-lg px-2 py-2 text-sm font-medium text-[var(--dl-text)] hover:bg-[var(--dl-bg-alt)]"
                >
                  <Icon className="size-4 shrink-0 text-[var(--dl-sky)]" aria-hidden="true" />
                  <span>{item.title}</span>
                </Link>
              );
            })}
          </div>
          <div className="my-3 border-t border-[var(--dl-line)]" />
          <div className="grid gap-1">
            <Link
              to="/"
              hash="tutorial"
              onClick={() => setMobileMenuOpen(false)}
              className="flex min-h-[44px] items-center rounded-lg px-2 text-sm font-medium text-[var(--dl-text)] hover:bg-[var(--dl-bg-alt)]"
            >
              Walkthrough
            </Link>
            <Link
              to="/pricing"
              onClick={() => setMobileMenuOpen(false)}
              className="flex min-h-[44px] items-center rounded-lg px-2 text-sm font-medium text-[var(--dl-text)] hover:bg-[var(--dl-bg-alt)]"
            >
              Pricing
            </Link>
            <a
              href={faqHref}
              onClick={() => setMobileMenuOpen(false)}
              className="flex min-h-[44px] items-center rounded-lg px-2 text-sm font-medium text-[var(--dl-text)] hover:bg-[var(--dl-bg-alt)]"
            >
              FAQ
            </a>
          </div>
          {!signedInEmail && (
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <Link
                to="/auth"
                search={{ mode: "signin" }}
                onClick={() => setMobileMenuOpen(false)}
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[var(--dl-line-strong)] bg-[var(--dl-bg)] px-4 text-sm font-semibold text-[var(--dl-text)]"
              >
                Login
              </Link>
              <Link
                to="/auth"
                search={{ mode: "signup" }}
                onClick={() => setMobileMenuOpen(false)}
                className="dl-btn-pri inline-flex min-h-[44px] items-center justify-center rounded-lg px-4 text-sm font-semibold"
              >
                Start Free Trial
              </Link>
            </div>
          )}
        </div>
      )}
    </header>
  );
}

export function PublicFooter({ showSeals = true }: { showSeals?: boolean } = {}) {
  return (
    <div className="mx-auto max-w-[1180px] px-4 sm:px-7">
      <footer className="flex flex-col gap-6 border-t border-[var(--dl-line)] py-8 text-[13px] text-[var(--dl-mute)]">
        <div className="grid gap-6 md:grid-cols-[1.25fr_repeat(3,minmax(0,1fr))]">
          <div className="space-y-3">
            <Link to="/" aria-label="Daraven ERP home" className="inline-flex">
              <BrandIdentity />
            </Link>
            <p className="m-0 max-w-[30ch] text-xs leading-relaxed text-[var(--dl-mute)]">
              One connected, offline-first system for POS, inventory costing, accounting, and global
              supply.
            </p>
          </div>

          <div className="space-y-2">
            <p className="m-0 text-xs font-semibold text-[var(--dl-text)]">Solutions</p>
            <ul className="m-0 grid list-none gap-1.5 p-0">
              {SOLUTION_LINKS.map((item) => (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    className="transition-colors hover:text-[var(--dl-text)] hover:underline"
                  >
                    {item.title}
                  </Link>
                </li>
              ))}
              <li>
                <Link
                  to="/inventory-management-software-philippines"
                  className="transition-colors hover:text-[var(--dl-text)] hover:underline"
                >
                  Philippines BIR CAS POS
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-2">
            <p className="m-0 text-xs font-semibold text-[var(--dl-text)]">Product</p>
            <ul className="m-0 grid list-none gap-1.5 p-0">
              <li>
                <Link
                  to="/"
                  hash="tutorial"
                  className="transition-colors hover:text-[var(--dl-text)] hover:underline"
                >
                  Walkthrough Video
                </Link>
              </li>
              <li>
                <Link
                  to="/pricing"
                  className="transition-colors hover:text-[var(--dl-text)] hover:underline"
                >
                  Pricing
                </Link>
              </li>
              <li>
                <Link
                  to="/auth"
                  search={{ mode: "signup" }}
                  className="transition-colors hover:text-[var(--dl-text)] hover:underline"
                >
                  Start 14-Day Trial
                </Link>
              </li>
              <li>
                <Link
                  to="/auth"
                  search={{ mode: "signin" }}
                  className="transition-colors hover:text-[var(--dl-text)] hover:underline"
                >
                  Login
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-2">
            <p className="m-0 text-xs font-semibold text-[var(--dl-text)]">Company & Legal</p>
            <ul className="m-0 grid list-none gap-1.5 p-0">
              <li>
                <Link
                  to="/affiliate/signup"
                  className="transition-colors hover:text-[var(--dl-text)] hover:underline"
                >
                  Partners & Affiliates
                </Link>
              </li>
              <li>
                <Link
                  to="/terms"
                  className="transition-colors hover:text-[var(--dl-text)] hover:underline"
                >
                  Terms of Service
                </Link>
              </li>
              <li>
                <Link
                  to="/privacy"
                  className="transition-colors hover:text-[var(--dl-text)] hover:underline"
                >
                  Privacy Policy
                </Link>
              </li>
              <li>
                <a
                  href="/llms.txt"
                  className="transition-colors hover:text-[var(--dl-text)] hover:underline"
                >
                  Product Index (llms.txt)
                </a>
              </li>
            </ul>
          </div>
        </div>

        {/* Official Philippine registration seals strip */}
        {showSeals && (
          <div className="border-t border-[var(--dl-line)]/70 pt-5">
            <OfficialRegistrationSeals compact />
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--dl-line)]/70 pt-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="text-xs">© 2026 Daraven ERP. All rights reserved.</span>
            <PublicSupportLinks />
          </div>
          <PWAInstallButton
            variant="topbar"
            className="h-9 rounded-lg border-[var(--dl-line)] bg-[var(--dl-surface)] px-3 text-xs text-[var(--dl-text)] hover:border-[var(--dl-sky)]"
          />
        </div>
      </footer>
    </div>
  );
}

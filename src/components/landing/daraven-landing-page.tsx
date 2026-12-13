import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Check, Moon, Sun } from "lucide-react";

import { BrandIdentity } from "@/components/brand-logo";
import { LiveNetworkPanel } from "@/components/landing/live-network-panel";
import { NetworkCanvas } from "@/components/landing/network-canvas";
import { PublicSupportLinks } from "@/components/support-channels";
import { supabase } from "@/integrations/supabase/client";
import { ALL_ACCESS_TERMS, DEFAULT_ALL_ACCESS_SLUG, type AllAccessSlug } from "@/lib/billing";
import { appendPreviewDemoRequest } from "@/lib/demo-requests";
import { submitDemoRequest } from "@/lib/demo-requests.functions";
import {
  calculateProductCosting,
  isValidWorkEmail,
  LANDING_FAQS,
  LANDING_MODULES,
  LANDING_PLAN_HIGHLIGHTS,
  LANDING_STATS,
  POS_DEMO_PRODUCTS,
  resolveLandingPricingDisplay,
  type LandingModuleKey,
} from "@/lib/landing-data";
import { postAuthDestination } from "@/lib/post-auth";
import { extractErrorMessage } from "@/lib/setup-helpers";
import { isSupabaseConfigured } from "@/lib/shop-store";
import { useTheme } from "@/lib/theme";

const formatUsdRounded = (value: number) => `$${Math.round(value).toLocaleString("en-US")}`;
const formatUsdDecimals = (value: number) =>
  `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function DaravenLandingPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { theme, toggle: toggleTheme } = useTheme();
  const configured = isSupabaseConfigured();

  // Header scroll border & signed-in session awareness
  const [scrolled, setScrolled] = useState(false);
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);
  const [openingWorkspace, setOpeningWorkspace] = useState(false);

  // Proof strip count-up animation
  const statsContainerRef = useRef<HTMLDivElement | null>(null);
  const [animatedStats, setAnimatedStats] = useState<number[]>(() =>
    LANDING_STATS.map((item) => item.value),
  );

  // Module tabs
  const [activeModule, setActiveModule] = useState<LandingModuleKey>("Suppliers");

  // Interactive POS & Accounting till state
  const [posStock, setPosStock] = useState<number[]>(() =>
    POS_DEMO_PRODUCTS.map((p) => p.initialStock),
  );
  const [posCart, setPosCart] = useState<Record<number, number>>({});
  const [saleNumber, setSaleNumber] = useState(1042);
  const [posSalesToday, setPosSalesToday] = useState(0);
  const [posError, setPosError] = useState("");
  const [posLogs, setPosLogs] = useState<string[]>([
    "Ready. Every charge updates stock and the ledger.",
  ]);

  // Costing calculator sliders
  const [supplierCost, setSupplierCost] = useState(18);
  const [shippingCost, setShippingCost] = useState(4);
  const [feePct, setFeePct] = useState(3);
  const [targetMarginPct, setTargetMarginPct] = useState(35);
  const [ordersPerMonth, setOrdersPerMonth] = useState(500);

  // Synced All-Access pricing term selector
  const [selectedSlug, setSelectedSlug] = useState<AllAccessSlug>(DEFAULT_ALL_ACCESS_SLUG);

  // Demo booking lead form
  const [demoEmail, setDemoEmail] = useState("");
  const [submittingDemo, setSubmittingDemo] = useState(false);
  const [demoFeedback, setDemoFeedback] = useState<{
    tone: "error" | "success";
    text: string;
  } | null>(null);

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 10);
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    if (!configured) {
      setSignedInEmail(null);
      return;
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

  useEffect(() => {
    const el = statsContainerRef.current;
    if (!el) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion || typeof window.IntersectionObserver !== "function") {
      setAnimatedStats(LANDING_STATS.map((item) => item.value));
      return;
    }

    let rafId: number | null = null;
    let started = false;

    const observer = new window.IntersectionObserver(
      (entries) => {
        const visible = entries.some((entry) => entry.isIntersecting);
        if (!visible || started) return;
        started = true;
        observer.disconnect();

        const start = performance.now();
        const duration = 1400;
        const step = (now: number) => {
          const progress = Math.min(1, (now - start) / duration);
          const eased = 1 - Math.pow(1 - progress, 3);
          setAnimatedStats(LANDING_STATS.map((item) => item.value * eased));
          if (progress < 1) {
            rafId = window.requestAnimationFrame(step);
          }
        };
        rafId = window.requestAnimationFrame(step);
      },
      { threshold: 0.4 },
    );

    observer.observe(el);
    return () => {
      observer.disconnect();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, []);

  async function handleOpenWorkspace() {
    setOpeningWorkspace(true);
    try {
      const destination = await postAuthDestination();
      navigate({ to: destination });
    } finally {
      setOpeningWorkspace(false);
    }
  }

  const currentModule =
    LANDING_MODULES.find((item) => item.key === activeModule) ?? LANDING_MODULES[0];

  const cartEntries = useMemo(
    () =>
      Object.entries(posCart)
        .map(([idxStr, qty]) => ({ index: Number(idxStr), qty }))
        .filter((entry) => entry.qty > 0),
    [posCart],
  );

  const posTotalUsd = useMemo(
    () =>
      cartEntries.reduce(
        (sum, entry) => sum + POS_DEMO_PRODUCTS[entry.index].priceUsd * entry.qty,
        0,
      ),
    [cartEntries],
  );

  function addPosItem(index: number) {
    const remaining = posStock[index] - (posCart[index] ?? 0);
    if (remaining < 1) return;
    setPosError("");
    setPosCart((prev) => ({ ...prev, [index]: (prev[index] ?? 0) + 1 }));
  }

  function removeOnePosItem(index: number) {
    setPosCart((prev) => {
      const nextQty = (prev[index] ?? 0) - 1;
      const copy = { ...prev };
      if (nextQty <= 0) {
        delete copy[index];
      } else {
        copy[index] = nextQty;
      }
      return copy;
    });
  }

  function handleChargePos() {
    if (posTotalUsd <= 0) {
      setPosError("Add an item before charging.");
      return;
    }

    setPosError("");
    const newLogs: string[] = [];
    const nextStock = [...posStock];

    for (const entry of cartEntries) {
      nextStock[entry.index] = Math.max(0, nextStock[entry.index] - entry.qty);
      if (nextStock[entry.index] <= 5) {
        newLogs.push(
          `Low stock: ${POS_DEMO_PRODUCTS[entry.index].name} (${nextStock[entry.index]} left). Reorder sent to supplier.`,
        );
      }
    }

    const totalFormatted = formatUsdRounded(posTotalUsd);
    newLogs.unshift(
      `Sale #${saleNumber} paid. Ledger: Dr Cash ${totalFormatted}, Cr Sales ${totalFormatted}. Stock updated.`,
    );

    setPosStock(nextStock);
    setPosSalesToday((prev) => prev + posTotalUsd);
    setSaleNumber((prev) => prev + 1);
    setPosCart({});
    setPosLogs((prev) => [...newLogs, ...prev].slice(0, 4));
  }

  const costing = useMemo(
    () =>
      calculateProductCosting({
        supplierCost,
        shippingCost,
        feePct,
        targetMarginPct,
        ordersPerMonth,
      }),
    [supplierCost, shippingCost, feePct, targetMarginPct, ordersPerMonth],
  );

  const selectedTerm = useMemo(
    () => ALL_ACCESS_TERMS.find((item) => item.slug === selectedSlug) ?? ALL_ACCESS_TERMS[0],
    [selectedSlug],
  );
  const pricingDisplay = useMemo(() => resolveLandingPricingDisplay(selectedTerm), [selectedTerm]);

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
        text: "Thanks. We will reach out within one business day to schedule your demo.",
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
    <div className="public-jakarta daraven-landing min-h-dvh w-full overflow-x-clip">
      {/* Sticky Header */}
      <header
        id="tb"
        className={`sticky top-0 z-30 border-b backdrop-blur-md transition-colors duration-200 ${
          scrolled
            ? "border-[var(--dl-line)] bg-[var(--dl-header-bg)]"
            : "border-transparent bg-[var(--dl-header-bg)]"
        }`}
      >
        <div className="mx-auto flex h-[74px] max-w-[1180px] items-center justify-between gap-4 px-5 sm:px-7 md:gap-8">
          <a
            href="#top"
            aria-label="Daraven ERP home"
            className="shrink-0 whitespace-nowrap focus-visible:outline-none"
          >
            <BrandIdentity />
          </a>

          <nav
            aria-label="Landing sections"
            className="hidden items-center gap-7 text-sm font-medium text-[var(--dl-mute)] md:flex"
          >
            <a
              href="#modules"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-[var(--dl-text)]"
            >
              Modules
            </a>
            <a
              href="#roi"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-[var(--dl-text)]"
            >
              Costing
            </a>
            <a
              href="#pricing"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-[var(--dl-text)]"
            >
              Pricing
            </a>
            <a
              href="#faq"
              className="shrink-0 whitespace-nowrap transition-colors hover:text-[var(--dl-text)]"
            >
              FAQ
            </a>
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

      <main id="top">
        {/* Hero + Canvas Network */}
        <div className="dl-hero-bg relative overflow-hidden">
          <NetworkCanvas />

          <div className="relative mx-auto grid max-w-[1180px] items-center gap-10 px-5 pb-20 pt-10 sm:px-7 md:grid-cols-[1.05fr_1fr] md:gap-14 md:pb-[100px] md:pt-[80px]">
            <div>
              <h1 className="m-0 mb-5 text-[clamp(36px,5.1vw,62px)] font-semibold leading-[1.08] tracking-[-0.025em] text-[var(--dl-text)] [text-wrap:balance]">
                Source, sell and ship through{" "}
                <span className="bg-gradient-to-r from-[var(--dl-sky-bright)] to-[var(--dl-blue)] bg-clip-text text-transparent">
                  one connected network.
                </span>
              </h1>
              <p className="mb-8 max-w-[30em] text-base leading-relaxed text-[var(--dl-mute)] sm:text-lg">
                Daraven connects verified suppliers, dropshipping sellers and logistics partners in
                one ecosystem, with built-in POS, inventory management and accounting that keep
                stock, orders and money in sync.
              </p>
              <div className="flex flex-wrap gap-3.5">
                <a
                  href="#demo"
                  className="dl-btn-pri inline-flex items-center justify-center whitespace-nowrap rounded-lg px-6 py-3.5 text-[15px] font-semibold transition-transform"
                >
                  Book a demo
                </a>
                <a
                  href="#roi"
                  className="inline-flex items-center justify-center whitespace-nowrap rounded-lg border border-[var(--dl-line-strong)] bg-[var(--dl-surface)] px-6 py-3.5 text-[15px] font-semibold text-[var(--dl-text)] transition-colors hover:border-[var(--dl-sky)]"
                >
                  Price a product
                </a>
              </div>
            </div>

            <LiveNetworkPanel />
          </div>
        </div>

        {/* 4 Proof Stats */}
        <div className="mx-auto max-w-[1180px] px-5 sm:px-7">
          <div
            ref={statsContainerRef}
            className="grid grid-cols-2 gap-5 border-y border-[var(--dl-line)] py-9 md:grid-cols-4"
          >
            {LANDING_STATS.map((stat, index) => (
              <div key={stat.label}>
                <b className="tabular-nums block text-[32px] font-semibold text-[var(--dl-sky)] sm:text-[38px]">
                  {(animatedStats[index] ?? stat.value).toLocaleString("en-US", {
                    minimumFractionDigits: stat.decimals,
                    maximumFractionDigits: stat.decimals,
                  })}
                  {stat.suffix}
                </b>
                <span className="text-sm text-[var(--dl-mute)]">{stat.label}</span>
              </div>
            ))}
          </div>
        </div>

        {/* #modules Tabbed Interactive Explorer */}
        <section id="modules" className="bg-[var(--dl-bg-alt)] py-14 md:py-20">
          <div className="mx-auto max-w-[1180px] px-5 sm:px-7">
            <h2 className="m-0 mb-3.5 text-[clamp(28px,3.6vw,42px)] font-semibold leading-[1.15] tracking-[-0.02em] text-[var(--dl-text)]">
              Everything between supplier and doorstep
            </h2>
            <p className="mb-9 max-w-[36em] text-base text-[var(--dl-mute)]">
              Pick a part of the network to see how it works. It all runs on one ERP core, so
              nothing is typed twice.
            </p>

            <div role="tablist" aria-label="Daraven modules" className="mb-6 flex flex-wrap gap-2">
              {LANDING_MODULES.map((mod) => {
                const selected = mod.key === activeModule;
                return (
                  <button
                    key={mod.key}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setActiveModule(mod.key)}
                    className={`cursor-pointer rounded-full border px-5 py-2.5 text-[15px] font-medium transition-all ${
                      selected
                        ? "border-[var(--dl-blue)] bg-[var(--dl-blue)] text-white"
                        : "border-[var(--dl-line)] bg-[var(--dl-surface)] text-[var(--dl-mute)] hover:border-[var(--dl-sky)] hover:text-[var(--dl-text)]"
                    }`}
                  >
                    {mod.key}
                  </button>
                );
              })}
            </div>

            <div
              role="tabpanel"
              aria-live="polite"
              className="dl-card-bg grid min-h-[290px] items-center gap-8 rounded-2xl border border-[var(--dl-line)] p-7 sm:p-10 md:grid-cols-[1.2fr_1fr]"
            >
              <div>
                <h3 className="m-0 mb-3 text-[24px] font-semibold text-[var(--dl-text)] sm:text-[26px]">
                  {currentModule.headline}
                </h3>
                <p className="m-0 mb-4 text-[var(--dl-mute)]">{currentModule.summary}</p>
                <ul className="m-0 grid list-none gap-2.5 p-0">
                  {currentModule.bullets.map((bullet) => (
                    <li
                      key={bullet}
                      className="relative pl-6 text-[var(--dl-text)] before:absolute before:left-0 before:top-[0.65em] before:h-[2px] before:w-3 before:bg-[var(--dl-sky)] before:content-['']"
                    >
                      {bullet}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="text-center">
                <b className="tabular-nums block text-[52px] font-semibold leading-none text-[var(--dl-sky)] sm:text-[64px]">
                  {currentModule.statValue}
                </b>
                <span className="mt-2 block text-sm text-[var(--dl-mute)]">
                  {currentModule.statLabel}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* #suite Interactive POS & Accounting Till */}
        <section id="suite" className="bg-[var(--dl-bg)] py-14 md:py-20">
          <div className="mx-auto max-w-[1180px] px-5 sm:px-7">
            <h2 className="m-0 mb-3.5 text-[clamp(28px,3.6vw,42px)] font-semibold leading-[1.15] tracking-[-0.02em] text-[var(--dl-text)]">
              POS, inventory and accounting, built in
            </h2>
            <p className="mb-9 max-w-[36em] text-base text-[var(--dl-mute)]">
              Every sale updates your stock and your books at the same moment. Try the till: tap
              products, then charge.
            </p>

            <div className="grid gap-6 md:grid-cols-[1.3fr_1fr]">
              <div className="grid grid-cols-2 content-start gap-3 sm:grid-cols-3">
                {POS_DEMO_PRODUCTS.map((product, index) => {
                  const remaining = posStock[index] - (posCart[index] ?? 0);
                  const outOfStock = remaining < 1;
                  return (
                    <button
                      key={product.id}
                      type="button"
                      disabled={outOfStock}
                      onClick={() => addPosItem(index)}
                      className="grid cursor-pointer gap-1 rounded-xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-[18px] text-left transition-all hover:-translate-y-[3px] hover:border-[var(--dl-sky)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:translate-y-0"
                    >
                      <b className="font-semibold text-[var(--dl-text)]">{product.name}</b>
                      <span className="tabular-nums font-semibold text-[var(--dl-sky)]">
                        {formatUsdRounded(product.priceUsd)}
                      </span>
                      <small className="tabular-nums text-xs text-[var(--dl-mute)]">
                        {remaining} in stock
                      </small>
                    </button>
                  );
                })}
              </div>

              <div className="dl-card-bg rounded-2xl border border-[var(--dl-line)] p-6">
                <h3 className="m-0 mb-2.5 text-lg font-semibold text-[var(--dl-text)]">
                  Current sale
                </h3>

                <div>
                  {cartEntries.length > 0 ? (
                    cartEntries.map(({ index, qty }) => {
                      const product = POS_DEMO_PRODUCTS[index];
                      return (
                        <button
                          key={product.id}
                          type="button"
                          onClick={() => removeOnePosItem(index)}
                          className="flex w-full cursor-pointer items-center justify-between border-b border-[var(--dl-line)] py-[9px] text-left text-sm text-[var(--dl-text)] transition-colors hover:text-[var(--dl-sky)]"
                        >
                          <span>
                            {qty} × {product.name}
                          </span>
                          <span className="tabular-nums font-medium">
                            {formatUsdRounded(product.priceUsd * qty)}
                          </span>
                        </button>
                      );
                    })
                  ) : (
                    <div className="py-2 text-sm text-[var(--dl-mute)]">
                      Tap a product to start a sale. Tap a line to remove one.
                    </div>
                  )}
                </div>

                <div className="my-3.5 flex items-center justify-between text-[22px] font-semibold text-[var(--dl-text)]">
                  <span>Total</span>
                  <span className="tabular-nums">{formatUsdRounded(posTotalUsd)}</span>
                </div>

                <button
                  type="button"
                  onClick={handleChargePos}
                  className="dl-btn-pri w-full cursor-pointer rounded-lg px-6 py-3.5 text-[15px] font-semibold transition-transform"
                >
                  Charge
                </button>

                <div
                  role="status"
                  className="mt-2 min-h-[1.3em] text-[13px] font-medium text-[#d93025]"
                >
                  {posError}
                </div>

                <div className="mt-2.5 flex items-center justify-between text-[15px] font-semibold text-[var(--dl-mute)]">
                  <span>Sales today</span>
                  <span className="tabular-nums">{formatUsdRounded(posSalesToday)}</span>
                </div>

                <div
                  aria-live="polite"
                  className="mt-4 grid min-h-[130px] content-start gap-2 text-[12.5px] text-[var(--dl-mute)]"
                >
                  {posLogs.map((entry, idx) => (
                    <div
                      key={`${entry}-${idx}`}
                      className="dl-feed-item rounded-lg border border-[var(--dl-line)] bg-[var(--dl-bg-alt)] px-3 py-[9px]"
                    >
                      {entry}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* #roi Product Costing Calculator */}
        <section id="roi" className="bg-[var(--dl-bg-alt)] py-14 md:py-20">
          <div className="mx-auto max-w-[1180px] px-5 sm:px-7">
            <h2 className="m-0 mb-3.5 text-[clamp(28px,3.6vw,42px)] font-semibold leading-[1.15] tracking-[-0.02em] text-[var(--dl-text)]">
              Work out your product costing
            </h2>
            <p className="mb-9 max-w-[36em] text-base text-[var(--dl-mute)]">
              Set the supplier cost, shipping, fees and your target margin. Daraven works out the
              selling price and your profit.
            </p>

            <div className="grid items-center gap-10 md:grid-cols-2">
              <div>
                <div className="mb-6">
                  <label
                    htmlFor="roi-supplier"
                    className="mb-2.5 flex justify-between font-medium text-[var(--dl-text)]"
                  >
                    <span>Supplier cost per unit</span>
                    <output className="tabular-nums font-semibold text-[var(--dl-sky)]">
                      {formatUsdDecimals(supplierCost)}
                    </output>
                  </label>
                  <input
                    id="roi-supplier"
                    type="range"
                    min={1}
                    max={200}
                    step={1}
                    value={supplierCost}
                    onChange={(e) => setSupplierCost(Number(e.target.value))}
                    className="h-1.5 w-full cursor-pointer"
                  />
                </div>

                <div className="mb-6">
                  <label
                    htmlFor="roi-shipping"
                    className="mb-2.5 flex justify-between font-medium text-[var(--dl-text)]"
                  >
                    <span>Shipping per order</span>
                    <output className="tabular-nums font-semibold text-[var(--dl-sky)]">
                      {formatUsdDecimals(shippingCost)}
                    </output>
                  </label>
                  <input
                    id="roi-shipping"
                    type="range"
                    min={0}
                    max={30}
                    step={0.5}
                    value={shippingCost}
                    onChange={(e) => setShippingCost(Number(e.target.value))}
                    className="h-1.5 w-full cursor-pointer"
                  />
                </div>

                <div className="mb-6">
                  <label
                    htmlFor="roi-fees"
                    className="mb-2.5 flex justify-between font-medium text-[var(--dl-text)]"
                  >
                    <span>Payment and platform fees</span>
                    <output className="tabular-nums font-semibold text-[var(--dl-sky)]">
                      {feePct}%
                    </output>
                  </label>
                  <input
                    id="roi-fees"
                    type="range"
                    min={0}
                    max={10}
                    step={0.5}
                    value={feePct}
                    onChange={(e) => setFeePct(Number(e.target.value))}
                    className="h-1.5 w-full cursor-pointer"
                  />
                </div>

                <div className="mb-6">
                  <label
                    htmlFor="roi-margin"
                    className="mb-2.5 flex justify-between font-medium text-[var(--dl-text)]"
                  >
                    <span>Target profit margin</span>
                    <output className="tabular-nums font-semibold text-[var(--dl-sky)]">
                      {targetMarginPct}%
                    </output>
                  </label>
                  <input
                    id="roi-margin"
                    type="range"
                    min={5}
                    max={70}
                    step={1}
                    value={targetMarginPct}
                    onChange={(e) => setTargetMarginPct(Number(e.target.value))}
                    className="h-1.5 w-full cursor-pointer"
                  />
                </div>

                <div>
                  <label
                    htmlFor="roi-orders"
                    className="mb-2.5 flex justify-between font-medium text-[var(--dl-text)]"
                  >
                    <span>Orders per month</span>
                    <output className="tabular-nums font-semibold text-[var(--dl-sky)]">
                      {ordersPerMonth.toLocaleString("en-US")}
                    </output>
                  </label>
                  <input
                    id="roi-orders"
                    type="range"
                    min={50}
                    max={10000}
                    step={50}
                    value={ordersPerMonth}
                    onChange={(e) => setOrdersPerMonth(Number(e.target.value))}
                    className="h-1.5 w-full cursor-pointer"
                  />
                </div>
              </div>

              <div className="dl-res-bg rounded-2xl border border-[var(--dl-line)] p-8 text-center sm:p-9">
                <span className="text-sm text-[var(--dl-mute)]">Recommended selling price</span>
                <b className="tabular-nums mt-1 block text-[clamp(36px,5vw,56px)] font-semibold text-[var(--dl-text)]">
                  {formatUsdDecimals(costing.sellingPrice)}
                </b>
                <span className="block text-sm text-[var(--dl-mute)]">
                  per unit, with {targetMarginPct}% margin after fees
                </span>

                <div className="my-5 overflow-hidden rounded-full bg-[var(--dl-track)]">
                  <svg
                    viewBox="0 0 100 4"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                    className="block h-3 w-full"
                  >
                    <rect
                      x="0"
                      y="0"
                      width={costing.segments.supplierPct}
                      height="4"
                      fill="#2a4fb8"
                    />
                    <rect
                      x={costing.segments.supplierPct}
                      y="0"
                      width={costing.segments.shippingPct}
                      height="4"
                      fill="#3d73e6"
                    />
                    <rect
                      x={costing.segments.supplierPct + costing.segments.shippingPct}
                      y="0"
                      width={costing.segments.feePct}
                      height="4"
                      fill="#7aa5ff"
                    />
                    <rect
                      x={
                        costing.segments.supplierPct +
                        costing.segments.shippingPct +
                        costing.segments.feePct
                      }
                      y="0"
                      width={costing.segments.profitPct}
                      height="4"
                      fill="#12a8ff"
                    />
                  </svg>
                </div>

                <div className="flex flex-wrap justify-center gap-4 text-xs text-[var(--dl-mute)]">
                  <span className="inline-flex items-center gap-1.5">
                    <i className="inline-block size-2 rounded-full bg-[#2a4fb8]" />
                    Supplier
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <i className="inline-block size-2 rounded-full bg-[#3d73e6]" />
                    Shipping
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <i className="inline-block size-2 rounded-full bg-[#7aa5ff]" />
                    Fees
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <i className="inline-block size-2 rounded-full bg-[#12a8ff]" />
                    Profit
                  </span>
                </div>

                <div className="mt-5 grid grid-cols-3 gap-2.5">
                  <div className="rounded-[10px] border border-[var(--dl-line)] bg-[var(--dl-bg-alt)] px-2 py-3">
                    <span className="block text-xs text-[var(--dl-mute)]">Landed cost</span>
                    <b className="tabular-nums text-[15px] font-semibold text-[var(--dl-text)] sm:text-[17px]">
                      {formatUsdDecimals(costing.landedCost)}
                    </b>
                  </div>
                  <div className="rounded-[10px] border border-[var(--dl-line)] bg-[var(--dl-bg-alt)] px-2 py-3">
                    <span className="block text-xs text-[var(--dl-mute)]">Profit per order</span>
                    <b className="tabular-nums text-[15px] font-semibold text-[var(--dl-text)] sm:text-[17px]">
                      {formatUsdDecimals(costing.profitPerOrder)}
                    </b>
                  </div>
                  <div className="rounded-[10px] border border-[var(--dl-line)] bg-[var(--dl-bg-alt)] px-2 py-3">
                    <span className="block text-xs text-[var(--dl-mute)]">Profit per month</span>
                    <b className="tabular-nums text-[15px] font-semibold text-[var(--dl-text)] sm:text-[17px]">
                      {formatUsdDecimals(costing.profitPerMonth)}
                    </b>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* #pricing Single Live All-Access Card */}
        <section id="pricing" className="bg-[var(--dl-bg)] py-14 md:py-20">
          <div className="mx-auto max-w-[1180px] px-5 sm:px-7">
            <h2 className="m-0 mb-3.5 text-[clamp(28px,3.6vw,42px)] font-semibold leading-[1.15] tracking-[-0.02em] text-[var(--dl-text)]">
              One price. Everything included.
            </h2>
            <p className="mb-9 max-w-[36em] text-base text-[var(--dl-mute)]">
              $20 a month for all access. Commit for longer and save up to 20%, starting with a
              14-day free trial.
            </p>

            <div className="mx-auto max-w-[640px]">
              <div className="rounded-2xl border border-[var(--dl-blue)] bg-[var(--dl-surface)] px-5 py-8 text-center shadow-[0_0_50px_-15px_rgba(10,108,255,0.45)] sm:px-10 sm:py-11">
                <h3 className="m-0 mb-1.5 text-xl font-semibold text-[var(--dl-text)]">
                  Daraven All Access
                </h3>
                <small className="block text-sm text-[var(--dl-mute)]">
                  POS, inventory, accounting, supplier network and dropshipping
                </small>

                <div className="tabular-nums mb-1.5 mt-4 text-[46px] font-semibold leading-[1.1] text-[var(--dl-text)] sm:text-[60px]">
                  {pricingDisplay.monthlyLabel}
                  <span className="text-base font-medium text-[var(--dl-mute)]"> / month</span>
                </div>

                <small
                  aria-live="polite"
                  className="block min-h-[1.6em] text-sm text-[var(--dl-mute)]"
                >
                  {pricingDisplay.cadenceNote}
                </small>

                <div
                  role="group"
                  aria-label="Billing term"
                  className="mb-2 mt-6 grid grid-cols-4 gap-2 sm:grid-cols-7"
                >
                  {ALL_ACCESS_TERMS.map((term) => {
                    const active = term.slug === selectedSlug;
                    return (
                      <button
                        key={term.slug}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setSelectedSlug(term.slug)}
                        className={`grid cursor-pointer whitespace-nowrap rounded-[10px] border px-1 py-2.5 text-center text-[12.5px] font-medium transition-all ${
                          active
                            ? "border-[var(--dl-blue)] bg-[var(--dl-blue)] text-white"
                            : "border-[var(--dl-line)] bg-[var(--dl-surface)] text-[var(--dl-mute)] hover:border-[var(--dl-sky)] hover:text-[var(--dl-text)]"
                        }`}
                      >
                        <span>{term.shortLabel}</span>
                        {term.discountPct > 0 && (
                          <small
                            className={`text-[11px] font-semibold ${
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
                      <Check className="mt-0.5 size-4 shrink-0 text-[var(--dl-sky)]" />
                      <span>{bullet}</span>
                    </li>
                  ))}
                </ul>

                {signedInEmail ? (
                  <Link
                    to="/pricing"
                    className="dl-btn-pri inline-flex w-full items-center justify-center rounded-lg px-6 py-3.5 text-[15px] font-semibold transition-transform"
                  >
                    Manage All Access
                  </Link>
                ) : (
                  <Link
                    to="/auth"
                    search={{ mode: "signup", plan: selectedSlug }}
                    className="dl-btn-pri inline-flex w-full items-center justify-center rounded-lg px-6 py-3.5 text-[15px] font-semibold transition-transform"
                  >
                    Start 14-day free trial
                  </Link>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* #faq Accordion */}
        <section id="faq" className="bg-[var(--dl-bg-alt)] py-14 md:py-20">
          <div className="mx-auto max-w-[820px] px-5 sm:px-7">
            <h2 className="m-0 mb-4 text-[clamp(28px,3.6vw,42px)] font-semibold leading-[1.15] tracking-[-0.02em] text-[var(--dl-text)]">
              Questions, answered
            </h2>
            <div>
              {LANDING_FAQS.map((item) => (
                <details key={item.question} className="border-b border-[var(--dl-line)] py-5">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-5 text-[17px] font-semibold text-[var(--dl-text)]">
                    <span>{item.question}</span>
                  </summary>
                  <p className="m-0 mt-3 max-w-[46em] text-[var(--dl-mute)]">{item.answer}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* #demo Walkthrough Lead Card */}
        <section id="demo" className="bg-[var(--dl-bg)] py-14 md:py-20">
          <div className="mx-auto max-w-[1180px] px-5 sm:px-7">
            <div className="dl-end-bg rounded-[20px] border border-[var(--dl-line)] px-6 py-14 text-center sm:px-7 sm:py-[72px]">
              <div className="mb-6 flex justify-center">
                <BrandIdentity />
              </div>
              <h2 className="m-0 mb-3.5 text-[clamp(28px,3.6vw,42px)] font-semibold leading-[1.15] tracking-[-0.02em] text-[var(--dl-text)]">
                Ready to plug into the network?
              </h2>
              <p className="mx-auto max-w-[36em] text-base text-[var(--dl-mute)]">
                Leave your work email and we will set up a 30-minute walkthrough built around your
                business.
              </p>

              <form
                onSubmit={handleDemoSubmit}
                noValidate
                className="mt-7 flex flex-wrap justify-center gap-3"
              >
                <input
                  type="email"
                  value={demoEmail}
                  onChange={(e) => setDemoEmail(e.target.value)}
                  placeholder="you@company.com"
                  aria-label="Work email"
                  className="min-w-[min(320px,100%)] rounded-lg border border-[var(--dl-line-strong)] bg-[var(--dl-bg)] px-[18px] py-3.5 text-[15px] font-medium text-[var(--dl-text)] placeholder:text-[var(--dl-mute)]/75 focus:border-[var(--dl-sky)] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={submittingDemo}
                  className="dl-btn-pri cursor-pointer whitespace-nowrap rounded-lg px-6 py-3.5 text-[15px] font-semibold transition-transform disabled:cursor-not-allowed disabled:opacity-65"
                >
                  {submittingDemo ? "Booking..." : "Book my demo"}
                </button>
              </form>

              <div
                role="status"
                className={`mt-4 min-h-[1.5em] font-medium ${
                  demoFeedback?.tone === "error" ? "text-[#d93025]" : "text-[var(--dl-sky)]"
                }`}
              >
                {demoFeedback?.text ?? ""}
              </div>

              <div className="mt-2 text-sm text-[var(--dl-mute)]">
                Prefer to explore right now?{" "}
                <Link
                  to="/auth"
                  search={{ mode: "signup", plan: selectedSlug }}
                  className="font-semibold text-[var(--dl-sky)] hover:underline"
                >
                  Start your 14-day free trial
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <div className="mx-auto max-w-[1180px] px-5 sm:px-7">
        <footer className="flex flex-col gap-5 border-t border-[var(--dl-line)] py-7 text-[13px] text-[var(--dl-mute)]">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4">
              <BrandIdentity />
              <span>© 2026 Daraven ERP. From supplier to doorstep, in one system.</span>
            </div>
            <div className="flex flex-wrap items-center gap-5 font-medium">
              <Link to="/pricing" className="hover:text-[var(--dl-text)] hover:underline">
                Pricing
              </Link>
              <Link to="/auth" className="hover:text-[var(--dl-text)] hover:underline">
                Sign in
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

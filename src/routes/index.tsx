import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ShoppingBag, Boxes, Wallet, ShieldCheck, Mail, Moon, Sun } from "lucide-react";
import { toast } from "sonner";

import { BrandIdentity } from "@/components/brand-logo";
import { PrimaryButton } from "@/components/shop-ui";
import { isSupabaseConfigured } from "@/lib/shop-store";
import { useTheme } from "@/lib/theme";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/")({
  component: WelcomePage,
});

function WelcomePage() {
  const navigate = useNavigate();
  const { theme, toggle: toggleTheme } = useTheme();
  const [loadingGoogle, setLoadingGoogle] = useState(false);
  const configured = isSupabaseConfigured();

  async function handleGoogle() {
    if (!configured) {
      toast.error("Supabase connection is not configured for this environment yet.");
      return;
    }
    setLoadingGoogle(true);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
    if (error) {
      toast.error(error.message);
      setLoadingGoogle(false);
    }
  }

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-background">
      {/* Deep Navy Top Hero */}
      <div className="relative overflow-hidden bg-[#08122F] pb-14 pt-6 text-white sm:pb-16 sm:pt-8">
        <div className="mx-auto max-w-[1040px] px-5 sm:px-8 md:px-10 lg:px-12">
          <div className="mb-6 flex items-center justify-between gap-3">
            <BrandIdentity inverse />
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              className="grid size-10 place-items-center rounded-xl bg-white/10 text-white/85 ring-1 ring-white/15 transition hover:bg-white/20"
            >
              {theme === "dark" ? <Sun className="size-4.5" /> : <Moon className="size-4.5" />}
            </button>
          </div>
        </div>

        <div className="mx-auto grid max-w-[1040px] items-center gap-6 px-5 sm:px-8 md:grid-cols-[1.1fr_0.9fr] md:gap-8 md:px-10 md:py-2 lg:px-12 lg:py-4">
          <div className="min-w-0">
            <h1 className="shop-hero-fluid font-display font-extrabold tracking-tight text-white">
              Run your shop from your phone
            </h1>
            <p className="shop-body-fluid mt-3 max-w-md text-white/75">
              Sell fast, track your stock, count your cash and stay ready for tax — without messy
              spreadsheets.
            </p>
          </div>

          {/* Product Highlights Card (no fabricated figures) */}
          <div className="min-w-0 rounded-3xl bg-white/10 p-5 ring-1 ring-white/15 backdrop-blur-sm sm:p-6">
            <div className="flex items-center gap-2.5">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#E3B055] text-[#08122F]">
                <ShieldCheck className="size-5" />
              </span>
              <div className="min-w-0">
                <p className="font-display text-sm font-bold text-white">
                  Built for real shop records
                </p>
                <p className="text-xs text-white/70">
                  Every sale, stock count, and tax entry syncs to your account.
                </p>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2.5 text-center">
              {[
                { label: "POS", desc: "Cash & QR Ph" },
                { label: "Stock", desc: "Real counts" },
                { label: "BIR Ready", desc: "VAT & Senior" },
              ].map((pill) => (
                <div
                  key={pill.label}
                  className="min-w-0 rounded-2xl bg-white/10 px-2.5 py-3 ring-1 ring-white/10"
                >
                  <p className="font-display text-xs font-bold text-white">{pill.label}</p>
                  <p className="mt-0.5 text-[11px] text-white/70">{pill.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 -bottom-px h-7 rounded-t-[32px] bg-background"
        />
      </div>

      {/* Main Actions & Plain-English Benefits */}
      <div className="mx-auto max-w-[1040px] px-5 pb-14 pt-3 sm:px-8 md:px-10 lg:px-12">
        <div className="grid gap-6 md:grid-cols-[1.1fr_0.9fr] md:items-start">
          {/* 3 Simple Benefits */}
          <div className="min-w-0 overflow-hidden rounded-[24px] bg-card shadow-xs ring-1 ring-border">
            <div className="flex items-center gap-4 border-b border-divider p-5">
              <div className="grid size-11 shrink-0 place-items-center rounded-2xl bg-secondary text-primary dark:text-blue-300">
                <ShoppingBag className="size-5" />
              </div>
              <div className="min-w-0">
                <p className="font-display text-[15px] font-bold text-foreground">
                  Ring up sales in seconds
                </p>
                <p className="shop-caption-fluid mt-0.5 text-muted-foreground">
                  Accept cash, GCash QR Ph, card or pay later — with offline retry support.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-4 border-b border-divider p-5">
              <div className="grid size-11 shrink-0 place-items-center rounded-2xl bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                <Boxes className="size-5" />
              </div>
              <div className="min-w-0">
                <p className="font-display text-[15px] font-bold text-foreground">
                  Know what is left on the shelf
                </p>
                <p className="shop-caption-fluid mt-0.5 text-muted-foreground">
                  Get alerts before your best sellers run out and count stock in minutes.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-4 p-5">
              <div className="grid size-11 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                <Wallet className="size-5" />
              </div>
              <div className="min-w-0">
                <p className="font-display text-[15px] font-bold text-foreground">
                  See your cash, bills and tax clearly
                </p>
                <p className="shop-caption-fluid mt-0.5 text-muted-foreground">
                  Close the day cleanly with Senior/PWD logs and VAT summaries ready.
                </p>
              </div>
            </div>
          </div>

          {/* Auth Buttons Card */}
          <div className="min-w-0 space-y-3 rounded-[24px] bg-card p-5 shadow-xs ring-1 ring-border sm:p-6">
            {!configured && (
              <div className="space-y-2.5 rounded-2xl bg-amber-50 p-3.5 text-xs font-medium text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                <p>
                  Supabase keys are not connected yet. You can test Tax settings, Receipts &amp;
                  tax, and Books using local browser storage.
                </p>
                <PrimaryButton onClick={() => navigate({ to: "/tax" })}>
                  Continue in local preview mode
                </PrimaryButton>
              </div>
            )}

            <PrimaryButton onClick={() => navigate({ to: "/auth" })}>
              <Mail className="size-4.5 shrink-0" />
              Continue with email
            </PrimaryButton>

            <PrimaryButton variant="white" disabled={loadingGoogle} onClick={handleGoogle}>
              <span className="grid size-5 shrink-0 place-items-center rounded-full bg-secondary text-xs font-extrabold text-primary dark:text-blue-300">
                G
              </span>
              {loadingGoogle ? "Opening shop..." : "Continue with Google"}
            </PrimaryButton>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs font-medium text-muted-foreground">
              <Link
                to="/forgot-password"
                className="text-primary hover:underline dark:text-blue-400"
              >
                Forgot your password?
              </Link>
              <Link to="/terms" className="hover:text-foreground hover:underline">
                Terms and Privacy Policy
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ShoppingBag, Boxes, Wallet, ShieldCheck, Mail, Moon, Sun } from "lucide-react";
import { toast } from "sonner";

import { BrandIdentity } from "@/components/brand-logo";
import { GoogleLogoSvg } from "@/components/google-logo-svg";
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
      {/* Deep Slate Top Hero */}
      <div className="relative overflow-hidden bg-navy pb-14 pt-6 text-white sm:pb-16 sm:pt-8">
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
              From your first counter sale to growing online
            </h1>
            <p className="shop-body-fluid mt-3 max-w-md text-white/75">
              Daraven gives everyday shop owners one calm place to sell in person, manage stock,
              serve orders, and expand online — without losing track of cash or tax.
            </p>
          </div>

          {/* Product Highlights Card (no fabricated figures) */}
          <div className="min-w-0 rounded-[14px] bg-white/10 p-5 ring-1 ring-white/15 backdrop-blur-sm sm:p-6">
            <div className="flex items-center gap-2.5">
              <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-gold text-gold-foreground">
                <ShieldCheck className="size-5" />
              </span>
              <div className="min-w-0">
                <p className="font-display text-sm font-bold text-white">
                  One record that grows with your shop
                </p>
                <p className="text-xs text-white/70">
                  Start small at the counter and keep the same clean books as you add tables, staff,
                  and online channels.
                </p>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2.5 text-center">
              {[
                { label: "In-Store", desc: "POS & orders" },
                { label: "Online", desc: "One shared stock" },
                { label: "Tax Ready", desc: "Status & codes" },
              ].map((pill) => (
                <div
                  key={pill.label}
                  className="min-w-0 rounded-[12px] bg-white/10 px-2.5 py-3 ring-1 ring-white/10"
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
          className="pointer-events-none absolute inset-x-0 -bottom-px h-7 rounded-t-[20px] bg-background"
        />
      </div>

      {/* Main Actions & Plain-English Benefits */}
      <div className="mx-auto max-w-[1040px] px-5 pb-14 pt-3 sm:px-8 md:px-10 lg:px-12">
        <div className="grid gap-6 md:grid-cols-[1.1fr_0.9fr] md:items-start">
          {/* 3 Simple Benefits */}
          <div className="min-w-0 overflow-hidden rounded-[12px] bg-card shadow-[var(--shadow-card)] ring-1 ring-border">
            <div className="flex items-center gap-4 border-b border-divider p-5">
              <div className="grid size-11 shrink-0 place-items-center rounded-[10px] bg-secondary text-secondary-foreground">
                <ShoppingBag className="size-5" />
              </div>
              <div className="min-w-0">
                <p className="font-display text-[15px] font-bold text-foreground">
                  Serve customers smoothly, anywhere
                </p>
                <p className="shop-caption-fluid mt-0.5 text-muted-foreground">
                  Take dine-in, take-out, delivery, and pickup orders with cash, QR Ph, card, or
                  offline backup.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-4 border-b border-divider p-5">
              <div className="grid size-11 shrink-0 place-items-center rounded-[10px] bg-warning/15 text-warning">
                <Boxes className="size-5" />
              </div>
              <div className="min-w-0">
                <p className="font-display text-[15px] font-bold text-foreground">
                  Keep every shelf and recipe in sync
                </p>
                <p className="shop-caption-fluid mt-0.5 text-muted-foreground">
                  Track real stock, variants, recipes, and bulk imports so your physical shop and
                  online store match.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-4 p-5">
              <div className="grid size-11 shrink-0 place-items-center rounded-[10px] bg-success/12 text-success">
                <Wallet className="size-5" />
              </div>
              <div className="min-w-0">
                <p className="font-display text-[15px] font-bold text-foreground">
                  Close every day with clear numbers
                </p>
                <p className="shop-caption-fluid mt-0.5 text-muted-foreground">
                  Print and email receipts with your tax status and tax codes ready, backed by clean
                  daily cash and tax records.
                </p>
              </div>
            </div>
          </div>

          {/* Auth Buttons Card */}
          <div className="min-w-0 space-y-3 rounded-[12px] bg-card p-5 shadow-[var(--shadow-card)] ring-1 ring-border sm:p-6">
            {!configured && (
              <div className="space-y-2.5 rounded-[10px] bg-warning/15 p-3.5 text-xs font-medium text-warning">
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
              <GoogleLogoSvg className="size-5 shrink-0" />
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

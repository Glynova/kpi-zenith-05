import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  Eye,
  EyeOff,
  Globe2,
  Moon,
  Receipt,
  ShoppingCart,
  Sun,
} from "lucide-react";
import { toast } from "sonner";

import { BrandIdentity } from "@/components/brand-logo";
import { GoogleSignInButton } from "@/components/google-sign-in-button";
import { PrimaryButton } from "@/components/shop-ui";
import { supabase } from "@/integrations/supabase/client";
import { startGoogleSignIn } from "@/lib/google-auth";
import { postAuthDestination } from "@/lib/post-auth";
import { isSupabaseConfigured } from "@/lib/shop-store";
import { useTheme } from "@/lib/theme";

export const Route = createFileRoute("/")({
  component: WelcomePage,
});

const HIGHLIGHTS = [
  {
    icon: ShoppingCart,
    title: "Counter POS",
    detail: "Cash, QR Ph, held orders & tables",
  },
  {
    icon: Boxes,
    title: "Live Stock",
    detail: "Recipes, batches & low-stock alerts",
  },
  {
    icon: Receipt,
    title: "Daily Close & Tax",
    detail: "VAT, Non-VAT, SC/PWD & Form 2307",
  },
  {
    icon: Globe2,
    title: "Online & Branches",
    detail: "Shared inventory & staff permissions",
  },
] as const;

function WelcomePage() {
  const navigate = useNavigate();
  const { theme, toggle: toggleTheme } = useTheme();
  const configured = isSupabaseConfigured();

  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [loadingGoogle, setLoadingGoogle] = useState(false);
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);
  const [openingWorkspace, setOpeningWorkspace] = useState(false);

  useEffect(() => {
    if (!configured) return;
    let active = true;
    void supabase.auth
      .getUser()
      .then(({ data }) => {
        if (active && data.user?.email) {
          setSignedInEmail(data.user.email);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [configured]);

  async function handleOpenWorkspace() {
    setOpeningWorkspace(true);
    try {
      const nextRoute = await postAuthDestination();
      navigate({ to: nextRoute });
    } finally {
      setOpeningWorkspace(false);
    }
  }

  async function handleGoogle() {
    setLoadingGoogle(true);
    let redirecting = false;
    try {
      const outcome = await startGoogleSignIn(navigate);
      redirecting = outcome.status === "redirected";
    } finally {
      if (!redirecting) {
        setLoadingGoogle(false);
      }
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!configured) {
      toast.error("Supabase environment keys are not configured yet.");
      return;
    }
    if (!email.trim() || !password.trim()) {
      toast.error("Please enter your email and password.");
      return;
    }

    setSubmitting(true);
    if (mode === "signin") {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) {
        setSubmitting(false);
        toast.error(error.message);
        return;
      }
      const nextRoute = await postAuthDestination();
      setSubmitting(false);
      navigate({ to: nextRoute });
    } else {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: { full_name: name.trim() || undefined },
          emailRedirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      setSubmitting(false);
      if (error) {
        toast.error(error.message);
        return;
      }
      if (!data.session) {
        toast.success("Account created! Check your email to confirm before signing in.");
        navigate({ to: "/check-email", search: { email: email.trim(), purpose: "signup" } });
        return;
      }
      toast.success("Account created! Let's set up your shop.");
      navigate({ to: "/setup" });
    }
  }

  return (
    <div className="flex min-h-dvh w-full max-w-full flex-col bg-background text-foreground">
      <header className="border-b border-border/80 bg-background/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-[1120px] items-center justify-between gap-8 px-5 sm:px-8">
          <Link to="/" className="shrink-0 whitespace-nowrap focus-visible:outline-none">
            <BrandIdentity />
          </Link>

          <nav
            aria-label="Primary links"
            className="hidden items-center gap-6 text-sm font-semibold text-muted-foreground md:flex"
          >
            <Link to="/website" className="shrink-0 whitespace-nowrap hover:text-foreground">
              Overview
            </Link>
            <Link to="/pricing" className="shrink-0 whitespace-nowrap hover:text-foreground">
              Pricing
            </Link>
            <Link
              to="/inventory-management-software-philippines"
              className="shrink-0 whitespace-nowrap hover:text-foreground"
            >
              Inventory Guide
            </Link>
            <Link
              to="/affiliate/login"
              className="shrink-0 whitespace-nowrap hover:text-foreground"
            >
              Partners
            </Link>
          </nav>

          <div className="flex shrink-0 items-center gap-2.5">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              className="inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-[10px] border border-border bg-card text-foreground transition hover:bg-muted"
            >
              {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </button>
            <Link
              to="/auth"
              className="inline-flex h-10 shrink-0 items-center justify-center whitespace-nowrap rounded-[10px] bg-primary px-4 text-sm font-bold text-primary-foreground shadow-[var(--shadow-fab)] transition hover:opacity-95"
            >
              Open shop
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[1120px] flex-1 items-center px-5 py-8 sm:px-8 sm:py-12">
        <div className="grid w-full items-stretch gap-7 lg:grid-cols-[1.08fr_0.92fr] lg:gap-10">
          {/* Left: Navy Welcome Overview */}
          <section className="shop-navy-card flex flex-col justify-between p-6 sm:p-8 lg:p-10">
            <div>
              <h1 className="font-display text-[clamp(2rem,3.6vw,3rem)] font-extrabold leading-[1.1] tracking-tight text-white [text-wrap:balance]">
                Run your shop from your phone
              </h1>
              <span className="mt-4 block max-w-lg text-[15px] leading-relaxed text-white/80 sm:text-base">
                Sell fast, track your stock, count your cash, and stay ready for tax with Daraven.
              </span>

              <div className="mt-8 grid gap-4 sm:grid-cols-2">
                {HIGHLIGHTS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.title}
                      className="rounded-[12px] border border-white/12 bg-white/[0.06] p-4"
                    >
                      <div className="flex items-center gap-2.5">
                        <Icon className="size-4 shrink-0 text-gold" />
                        <h2 className="font-display text-sm font-bold text-white">{item.title}</h2>
                      </div>
                      <span className="mt-1.5 block text-xs leading-relaxed text-white/75">
                        {item.detail}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="mt-8 border-t border-white/12 pt-5">
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs font-semibold text-white/80">
                <span>14-day free trial · All-Access $20/mo per business</span>
                <Link
                  to="/pricing"
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-bold text-gold hover:underline"
                >
                  View pricing
                  <ArrowRight className="size-3.5 shrink-0" />
                </Link>
              </div>
            </div>
          </section>

          {/* Right: Welcome Access Card */}
          <section className="shop-card flex flex-col justify-center p-6 sm:p-8">
            {signedInEmail && (
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-primary/25 bg-secondary px-4 py-3 text-xs">
                <div className="min-w-0">
                  <span className="block font-bold text-foreground">Signed in</span>
                  <span className="block truncate text-muted-foreground">{signedInEmail}</span>
                </div>
                <button
                  type="button"
                  disabled={openingWorkspace}
                  onClick={handleOpenWorkspace}
                  className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[8px] bg-primary px-3.5 text-xs font-bold text-primary-foreground transition hover:opacity-95 disabled:opacity-60"
                >
                  {openingWorkspace ? "Opening..." : "Open workspace"}
                  <ArrowRight className="size-3.5" />
                </button>
              </div>
            )}

            {!configured && (
              <div className="mb-5 space-y-3 rounded-[12px] border border-warning/35 bg-warning/10 p-4 text-xs font-medium text-warning">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  <span>Local preview active in browser storage.</span>
                </div>
                <PrimaryButton type="button" onClick={() => navigate({ to: "/dashboard" })}>
                  Open workspace preview
                </PrimaryButton>
              </div>
            )}

            <div className="mb-5 grid grid-cols-2 rounded-[12px] bg-muted p-1">
              <button
                type="button"
                onClick={() => setMode("signin")}
                className={
                  mode === "signin"
                    ? "h-10 cursor-pointer rounded-[9px] bg-card text-sm font-bold text-foreground shadow-xs"
                    : "h-10 cursor-pointer rounded-[9px] text-sm font-semibold text-muted-foreground hover:text-foreground"
                }
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => setMode("signup")}
                className={
                  mode === "signup"
                    ? "h-10 cursor-pointer rounded-[9px] bg-card text-sm font-bold text-foreground shadow-xs"
                    : "h-10 cursor-pointer rounded-[9px] text-sm font-semibold text-muted-foreground hover:text-foreground"
                }
              >
                New account
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === "signup" && (
                <div className="space-y-1.5">
                  <label htmlFor="welcome-name" className="text-sm font-semibold text-foreground">
                    Your name
                  </label>
                  <input
                    id="welcome-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Enter your full name"
                    className="h-12 w-full rounded-[12px] border border-border bg-input-bg px-4 text-[15px] text-foreground focus:border-primary focus:outline-none"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor="welcome-email" className="text-sm font-semibold text-foreground">
                  Email address
                </label>
                <input
                  id="welcome-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="h-12 w-full rounded-[12px] border border-border bg-input-bg px-4 text-[15px] text-foreground focus:border-primary focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="welcome-password"
                    className="text-sm font-semibold text-foreground"
                  >
                    Password
                  </label>
                  <Link
                    to="/forgot-password"
                    className="text-xs font-semibold text-primary hover:underline dark:text-blue-400"
                  >
                    Forgot password?
                  </Link>
                </div>
                <div className="relative">
                  <input
                    id="welcome-password"
                    type={showPass ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="h-12 w-full rounded-[12px] border border-border bg-input-bg pl-4 pr-12 text-[15px] text-foreground focus:border-primary focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    aria-label="Toggle password visibility"
                    className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer text-muted-foreground hover:text-foreground"
                  >
                    {showPass ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </div>

              <PrimaryButton type="submit" disabled={submitting || loadingGoogle}>
                {submitting
                  ? "Please wait..."
                  : mode === "signin"
                    ? "Sign in to my shop"
                    : "Start 14-day free trial"}
              </PrimaryButton>

              <div className="flex items-center gap-3 py-0.5">
                <div className="h-px flex-1 bg-border" />
                <span className="text-xs font-medium text-muted-foreground">or</span>
                <div className="h-px flex-1 bg-border" />
              </div>

              <GoogleSignInButton
                loading={loadingGoogle}
                disabled={submitting}
                onClick={handleGoogle}
              />

              <span className="block text-center text-xs text-muted-foreground">
                By continuing, you agree to our{" "}
                <Link
                  to="/terms"
                  className="font-semibold text-primary hover:underline dark:text-blue-400"
                >
                  Terms
                </Link>{" "}
                and{" "}
                <Link
                  to="/privacy"
                  className="font-semibold text-primary hover:underline dark:text-blue-400"
                >
                  Privacy Policy
                </Link>
                .
              </span>
            </form>
          </section>
        </div>
      </main>

      <footer className="border-t border-border/80 bg-background">
        <div className="mx-auto flex max-w-[1120px] flex-wrap items-center justify-between gap-4 px-5 py-6 text-xs font-semibold text-muted-foreground sm:px-8">
          <span>Daraven</span>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <Link to="/website" className="hover:text-foreground hover:underline">
              Overview
            </Link>
            <Link to="/pricing" className="hover:text-foreground hover:underline">
              Pricing
            </Link>
            <Link to="/affiliate/login" className="hover:text-foreground hover:underline">
              Partners
            </Link>
            <Link to="/terms" className="hover:text-foreground hover:underline">
              Terms
            </Link>
            <Link to="/privacy" className="hover:text-foreground hover:underline">
              Privacy
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

import { useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, Loader2 } from "lucide-react";

import { BrandIdentity } from "@/components/brand-logo";
import {
  PublicFooter,
  PublicNavbar,
  usePublicAuthSession,
} from "@/components/landing/public-chrome";
import { supabase } from "@/integrations/supabase/client";
import { isSupabaseConfigured } from "@/lib/shop-store";

export const Route = createFileRoute("/forgot-password")({
  component: ForgotPasswordPage,
});

function ForgotPasswordPage() {
  const navigate = useNavigate();
  const configured = isSupabaseConfigured();
  const { signedInEmail, openingWorkspace, handleOpenWorkspace } = usePublicAuthSession();
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const clean = email.trim();
    if (!clean) {
      setError("Please enter your email address.");
      return;
    }
    if (!configured) {
      setNotice("Password reset requires a connected backend project.");
      return;
    }
    setSubmitting(true);
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(clean, {
        redirectTo: `${window.location.origin}/auth/callback?type=recovery`,
      });
      if (resetError) {
        setError(resetError.message);
        return;
      }
      await navigate({ to: "/check-email", search: { email: clean, purpose: "reset" } });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send reset link.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="public-jakarta daraven-landing flex min-h-dvh w-full flex-col overflow-x-clip bg-[var(--dl-bg)] text-[var(--dl-text)]">
      <PublicNavbar
        signedInEmail={signedInEmail}
        openingWorkspace={openingWorkspace}
        onOpenWorkspace={() => void handleOpenWorkspace()}
        showPromo={false}
      />
      <main className="flex flex-1 items-center justify-center px-4 py-12 sm:px-6 sm:py-16">
        <div className="w-full max-w-md rounded-2xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-6 shadow-sm sm:p-8">
          <div className="mb-6 flex flex-col items-center text-center">
            <BrandIdentity />
            <h1 className="mt-5 text-2xl font-semibold tracking-tight text-[var(--dl-text)]">
              Reset your password
            </h1>
            <p className="mt-1.5 text-sm text-[var(--dl-mute)]">
              Enter the email linked to your account and we&apos;ll send a reset link.
            </p>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div>
              <label
                htmlFor="forgot-email"
                className="mb-1.5 block text-sm font-medium text-[var(--dl-text)]"
              >
                Email address
              </label>
              <input
                id="forgot-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@business.com"
                className="min-h-11 w-full rounded-lg border border-[var(--dl-line-strong)] bg-[var(--dl-bg)] px-3.5 text-sm text-[var(--dl-text)] outline-none focus:border-[var(--dl-blue)]"
              />
            </div>

            {error && (
              <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive">
                {error}
              </div>
            )}

            {notice && (
              <div className="rounded-lg border border-[var(--dl-line-strong)] bg-[var(--dl-bg)] px-3.5 py-2.5 text-sm text-[var(--dl-mute)]">
                {notice}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="dl-btn-pri inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg px-5 text-sm font-semibold disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <>
                  <span>Send reset link</span>
                  <ArrowRight className="size-4" />
                </>
              )}
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-[var(--dl-mute)]">
            <Link
              to="/auth"
              className="inline-flex items-center gap-1.5 font-medium text-[var(--dl-sky)] hover:underline"
            >
              <ArrowLeft className="size-3.5" />
              <span>Back to sign in</span>
            </Link>
          </p>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}

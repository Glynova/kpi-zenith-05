import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { BackHeader, GroupCard, PrimaryButton } from "@/components/shop-ui";
import { AuthDivider, GoogleSignInButton } from "@/components/google-signin-button";
import { applyAsAffiliate } from "@/lib/affiliate.functions";
import { getSupabaseProjectCheck } from "@/lib/env";
import { startGoogleSignIn } from "@/lib/google-auth";
import { isSupabaseConfigured } from "@/lib/shop-store";
import { buildBreadcrumbSchema, buildPublicPageHead } from "@/lib/seo";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/affiliate/signup")({
  head: () =>
    buildPublicPageHead({
      title: "Daraven Partner Program — Earn Recurring Commissions",
      description:
        "Join the Daraven Affiliate & Partner Program to refer retail shops and multi-branch businesses using Daraven POS, inventory, and accounting ERP.",
      path: "/affiliate/signup",
      structuredData: [
        buildBreadcrumbSchema([
          { name: "Home", path: "/" },
          { name: "Partner Program", path: "/affiliate/signup" },
        ]),
      ],
    }),
  component: PartnerSignupPage,
});

function PartnerSignupPage() {
  const navigate = useNavigate();
  const configured = isSupabaseConfigured();
  const projectCheck = getSupabaseProjectCheck();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [company, setCompany] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);
  const [confirmationMessage, setConfirmationMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    let cancelled = false;
    supabase.auth
      .getUser()
      .then(({ data }) => {
        if (cancelled || !data.user) return;
        const userEmail = data.user.email ?? "";
        const metaName = String(
          data.user.user_metadata?.full_name ?? data.user.user_metadata?.name ?? "",
        ).trim();
        setSignedInEmail(userEmail || null);
        if (metaName) setName((prev) => prev || metaName);
        if (userEmail) setEmail((prev) => prev || userEmail);
      })
      .catch(() => {
        // leave unauthenticated
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleGoogleSignup() {
    setConfirmationMessage(null);
    setGoogleLoading(true);
    try {
      const outcome = await startGoogleSignIn(navigate, { next: "/affiliate/signup" });
      if (outcome.status === "redirected") return;
      if (outcome.status === "navigated") {
        const { data } = await supabase.auth.getUser();
        if (data.user) {
          const userEmail = data.user.email ?? "";
          const metaName = String(
            data.user.user_metadata?.full_name ?? data.user.user_metadata?.name ?? "",
          ).trim();
          setSignedInEmail(userEmail || null);
          if (metaName) setName((prev) => prev || metaName);
          if (userEmail) setEmail((prev) => prev || userEmail);
        }
      }
    } finally {
      setGoogleLoading(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setConfirmationMessage(null);
    if (!isSupabaseConfigured()) {
      toast.error("Supabase connection is not configured yet.");
      return;
    }
    if (!name.trim() || !email.trim()) {
      toast.error("Please enter your name and email address.");
      return;
    }
    setSubmitting(true);
    try {
      const { data: userRes } = await supabase.auth.getUser();
      if (!userRes.user) {
        if (password.length < 6) {
          toast.error("Create a password of at least 6 characters.");
          setSubmitting(false);
          return;
        }
        const { data: signUpData, error: signUpErr } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { full_name: name.trim() },
            emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent("/affiliate/signup")}`,
          },
        });
        if (signUpErr) throw signUpErr;
        if (!signUpData.session) {
          const msg = `Account created! Check ${email.trim()} to confirm your email, then sign in to finish applying.`;
          setConfirmationMessage(msg);
          toast.success(msg);
          return;
        }
      }
      await applyAsAffiliate({
        data: {
          fullName: name.trim(),
          email: email.trim(),
          company: company.trim() || undefined,
        },
      });
      toast.success("Partner application submitted!");
      navigate({ to: "/affiliate" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not submit application.");
    } finally {
      setSubmitting(false);
    }
  }

  const busy = submitting || googleLoading;

  return (
    <div className="min-h-dvh bg-background px-5 pb-[max(1.75rem,env(safe-area-inset-bottom))] pt-7 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-10">
      <div className="mx-auto w-full max-w-[440px] space-y-4">
        <BackHeader
          title="Become a partner"
          subtitle="Earn 20% recurring when shops you invite subscribe."
          backTo="/affiliate/login"
        />
        <form onSubmit={submit} className="space-y-4">
          <GroupCard className="space-y-3 p-5 sm:p-6">
            {(!configured || projectCheck.mismatch) && (
              <div className="flex items-start gap-2.5 rounded-xl border border-warning/35 bg-warning/10 p-3 text-xs leading-relaxed text-foreground">
                <AlertCircle className="mt-0.5 size-4 shrink-0 text-warning" />
                <span>
                  {projectCheck.mismatch ? (
                    <>
                      Connected Supabase project does not match{" "}
                      <strong>{projectCheck.expectedProjectId}</strong>. Update{" "}
                      <strong>VITE_SUPABASE_URL</strong> and <strong>SUPABASE_URL</strong> in{" "}
                      <strong>Settings &gt; Secrets</strong>.
                    </>
                  ) : (
                    <>
                      Supabase project <strong>{projectCheck.expectedProjectId}</strong> is not
                      connected yet. Add <strong>VITE_SUPABASE_URL</strong> and{" "}
                      <strong>VITE_SUPABASE_PUBLISHABLE_KEY</strong> in{" "}
                      <strong>Settings &gt; Secrets</strong>.
                    </>
                  )}
                </span>
              </div>
            )}

            {confirmationMessage && (
              <div
                role="status"
                className="flex items-start gap-2.5 rounded-xl border border-success/35 bg-success/10 p-3 text-xs leading-relaxed text-foreground"
              >
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                <span>{confirmationMessage}</span>
              </div>
            )}

            {signedInEmail ? (
              <div className="flex items-center gap-2 rounded-xl border border-success/30 bg-success/10 px-3 py-2.5 text-xs text-foreground">
                <CheckCircle2 className="size-4 shrink-0 text-success" />
                <span className="truncate">
                  Signed in as <strong>{signedInEmail}</strong>
                </span>
              </div>
            ) : (
              <>
                <GoogleSignInButton
                  loading={googleLoading}
                  disabled={busy}
                  label="Sign up with Google"
                  onClick={handleGoogleSignup}
                />
                <AuthDivider label="or apply with email" />
              </>
            )}

            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Full name"
              autoComplete="name"
              disabled={busy}
              className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-base text-foreground sm:text-sm"
            />
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email address"
              autoComplete="email"
              disabled={busy || Boolean(signedInEmail)}
              className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-base text-foreground disabled:opacity-70 sm:text-sm"
            />
            <input
              type="text"
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              placeholder="Company or channel (optional)"
              autoComplete="organization"
              disabled={busy}
              className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-base text-foreground sm:text-sm"
            />
            {!signedInEmail && (
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Create a password (if new)"
                autoComplete="new-password"
                disabled={busy}
                className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-base text-foreground sm:text-sm"
              />
            )}
          </GroupCard>
          <PrimaryButton type="submit" disabled={busy}>
            {submitting ? "Submitting..." : "Submit partner application"}
          </PrimaryButton>
        </form>
      </div>
    </div>
  );
}

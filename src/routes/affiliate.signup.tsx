import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { CheckCircle2, Handshake } from "lucide-react";
import { toast } from "sonner";

import { BackHeader, GroupCard, PrimaryButton } from "@/components/shop-ui";
import { AuthDivider, GoogleSignInButton } from "@/components/google-signin-button";
import { applyAsAffiliate } from "@/lib/affiliate.functions";
import { startGoogleSignIn } from "@/lib/google-auth";
import { isSupabaseConfigured } from "@/lib/shop-store";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/affiliate/signup")({
  component: PartnerSignupPage,
});

function PartnerSignupPage() {
  const navigate = useNavigate();
  const configured = isSupabaseConfigured();

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");
  const [website, setWebsite] = useState("");
  const [audience, setAudience] = useState("");
  const [motivation, setMotivation] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  async function handleGoogleSignup() {
    setGoogleLoading(true);
    try {
      const outcome = await startGoogleSignIn(navigate, { next: "/affiliate/signup" });
      if (outcome.status === "redirected") return;
    } finally {
      setGoogleLoading(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!fullName.trim() || !email.trim()) {
      toast.error("Please enter your full name and email.");
      return;
    }
    if (!configured) {
      setSubmitted(true);
      toast.success("Preview application recorded.");
      return;
    }

    setLoading(true);
    try {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) {
        toast.error(
          "Sign in first (with Google or your Daraven account) to submit an application.",
        );
        return;
      }
      await applyAsAffiliate({
        data: {
          fullName: fullName.trim(),
          email: email.trim(),
          ...(company.trim() ? { company: company.trim() } : {}),
          ...(website.trim() ? { website: website.trim() } : {}),
          ...(audience.trim() ? { audience: audience.trim() } : {}),
          ...(motivation.trim() ? { motivation: motivation.trim() } : {}),
        },
      });
      setSubmitted(true);
      toast.success("Partner application submitted!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not submit application.");
    } finally {
      setLoading(false);
    }
  }

  const busy = loading || googleLoading;

  return (
    <div className="min-h-dvh bg-background px-5 py-7 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-10">
      <div className="mx-auto w-full max-w-[460px] space-y-4">
        <BackHeader title="Partner application" backTo="/affiliate/login" />

        {submitted ? (
          <GroupCard className="space-y-4 p-6 text-center">
            <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-success/12 text-success">
              <CheckCircle2 className="size-7" />
            </div>
            <h1 className="font-display text-xl font-bold text-foreground">Application received</h1>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Thanks for applying to the Daraven Partner program. We'll review your details and
              follow up by email.
            </p>
            <Link
              to="/"
              className="inline-flex h-11 w-full items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90"
            >
              Back to Daraven
            </Link>
          </GroupCard>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <GroupCard className="space-y-3.5 p-5 sm:p-6">
              <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-secondary text-secondary-foreground">
                <Handshake className="size-6" />
              </div>
              <GoogleSignInButton
                label="Continue with Google"
                loading={googleLoading}
                disabled={busy}
                onClick={() => void handleGoogleSignup()}
              />
              <AuthDivider label="partner details" />
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Full name"
                disabled={busy}
                className="h-12 w-full rounded-xl border border-border bg-input-bg px-4 text-base text-foreground sm:text-sm"
              />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email address"
                disabled={busy}
                className="h-12 w-full rounded-xl border border-border bg-input-bg px-4 text-base text-foreground sm:text-sm"
              />
              <input
                type="text"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                placeholder="Company or brand (optional)"
                disabled={busy}
                className="h-12 w-full rounded-xl border border-border bg-input-bg px-4 text-base text-foreground sm:text-sm"
              />
              <input
                type="text"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="Website or social profile (optional)"
                disabled={busy}
                className="h-12 w-full rounded-xl border border-border bg-input-bg px-4 text-base text-foreground sm:text-sm"
              />
              <textarea
                rows={2}
                value={audience}
                onChange={(e) => setAudience(e.target.value)}
                placeholder="Who is your audience? (optional)"
                disabled={busy}
                className="w-full rounded-xl border border-border bg-input-bg px-4 py-3 text-base text-foreground sm:text-sm"
              />
              <textarea
                rows={2}
                value={motivation}
                onChange={(e) => setMotivation(e.target.value)}
                placeholder="How do you plan to share Daraven? (optional)"
                disabled={busy}
                className="w-full rounded-xl border border-border bg-input-bg px-4 py-3 text-base text-foreground sm:text-sm"
              />
            </GroupCard>
            <PrimaryButton type="submit" disabled={busy}>
              {loading ? "Submitting..." : "Submit application"}
            </PrimaryButton>
            <span className="block text-center text-xs text-muted-foreground">
              Already a partner?{" "}
              <Link to="/affiliate/login" className="font-semibold text-primary">
                Sign in
              </Link>
            </span>
          </form>
        )}
      </div>
    </div>
  );
}

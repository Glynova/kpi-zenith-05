import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Handshake } from "lucide-react";
import { toast } from "sonner";

import { BackHeader, GroupCard, PrimaryButton } from "@/components/shop-ui";
import { supabase } from "@/integrations/supabase/client";
import { applyAsAffiliate } from "@/lib/affiliate.functions";
import { isSupabaseConfigured } from "@/lib/shop-store";

export const Route = createFileRoute("/affiliate/signup")({
  component: AffiliateSignupPage,
});

function AffiliateSignupPage() {
  const navigate = useNavigate();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");
  const [website, setWebsite] = useState("");
  const [audience, setAudience] = useState("");
  const [motivation, setMotivation] = useState("");
  const [signedIn, setSignedIn] = useState(false);
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    void supabase.auth.getUser().then(({ data }) => {
      if (data.user) {
        setSignedIn(true);
        if (data.user.email) setEmail((prev) => prev || data.user!.email!);
        const metaName = String(data.user.user_metadata?.full_name ?? "").trim();
        if (metaName) setFullName((prev) => prev || metaName);
      }
    });
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!isSupabaseConfigured()) {
      toast.error("Supabase connection is not configured yet.");
      return;
    }
    if (!signedIn) {
      toast.error("Please sign in first to submit your partner application.");
      void navigate({ to: "/affiliate/login" });
      return;
    }
    if (fullName.trim().length < 2 || !email.trim()) {
      toast.error("Please enter your full name and email.");
      return;
    }

    setLoading(true);
    try {
      await applyAsAffiliate({
        data: {
          fullName: fullName.trim(),
          email: email.trim(),
          company: company.trim() || undefined,
          website: website.trim() || undefined,
          audience: audience.trim() || undefined,
          motivation: motivation.trim() || undefined,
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

  return (
    <div className="min-h-dvh bg-background px-5 py-7 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-10">
      <div className="mx-auto w-full max-w-[480px] space-y-4">
        <BackHeader
          title="Partner application"
          subtitle="Apply to join the Daraven Affiliate Program."
          backTo="/affiliate/login"
        />

        {submitted ? (
          <GroupCard className="space-y-4 p-6 text-center">
            <div className="mx-auto grid size-14 place-items-center rounded-[12px] bg-success/12 text-success">
              <Handshake className="size-6" />
            </div>
            <h2 className="font-display text-lg font-bold text-foreground">Application received</h2>
            <p className="text-sm text-muted-foreground">
              Our team will review your application and notify you once approved.
            </p>
            <PrimaryButton type="button" onClick={() => void navigate({ to: "/affiliate" })}>
              Open Partner portal
            </PrimaryButton>
          </GroupCard>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <GroupCard className="space-y-3.5 p-5 sm:p-6">
              {!signedIn && (
                <div className="rounded-[10px] border border-border bg-muted/50 p-3 text-xs text-muted-foreground">
                  Sign in with your Daraven account before applying.{" "}
                  <Link
                    to="/affiliate/login"
                    className="font-semibold text-primary hover:underline"
                  >
                    Partner sign in
                  </Link>
                </div>
              )}
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Full name"
                className="h-12 w-full rounded-[10px] border border-border bg-input-bg px-4 text-base text-foreground sm:text-sm"
              />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email address"
                className="h-12 w-full rounded-[10px] border border-border bg-input-bg px-4 text-base text-foreground sm:text-sm"
              />
              <input
                type="text"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                placeholder="Company or agency (optional)"
                className="h-12 w-full rounded-[10px] border border-border bg-input-bg px-4 text-base text-foreground sm:text-sm"
              />
              <input
                type="text"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="Website or social handle (optional)"
                className="h-12 w-full rounded-[10px] border border-border bg-input-bg px-4 text-base text-foreground sm:text-sm"
              />
              <textarea
                value={audience}
                onChange={(e) => setAudience(e.target.value)}
                placeholder="Describe your audience (optional)"
                rows={3}
                className="w-full rounded-[10px] border border-border bg-input-bg p-3 text-base text-foreground sm:text-sm"
              />
              <textarea
                value={motivation}
                onChange={(e) => setMotivation(e.target.value)}
                placeholder="How do you plan to promote Daraven? (optional)"
                rows={3}
                className="w-full rounded-[10px] border border-border bg-input-bg p-3 text-base text-foreground sm:text-sm"
              />
            </GroupCard>

            <PrimaryButton type="submit" disabled={loading}>
              {loading ? "Submitting..." : "Submit application"}
            </PrimaryButton>
          </form>
        )}
      </div>
    </div>
  );
}

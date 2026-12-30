import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { BackHeader, GroupCard, PrimaryButton } from "@/components/shop-ui";
import { applyAsAffiliate } from "@/lib/affiliate.functions";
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
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [company, setCompany] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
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
            emailRedirectTo: `${window.location.origin}/auth/callback`,
          },
        });
        if (signUpErr) throw signUpErr;
        if (!signUpData.session) {
          toast.success("Account created! Confirm your email, then sign in to finish applying.");
          navigate({ to: "/check-email", search: { email: email.trim(), purpose: "signup" } });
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
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Full name"
              autoComplete="name"
              className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-base text-foreground sm:text-sm"
            />
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email address"
              autoComplete="email"
              className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-base text-foreground sm:text-sm"
            />
            <input
              type="text"
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              placeholder="Company or channel (optional)"
              autoComplete="organization"
              className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-base text-foreground sm:text-sm"
            />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Create a password (if new)"
              autoComplete="new-password"
              className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-base text-foreground sm:text-sm"
            />
          </GroupCard>
          <PrimaryButton type="submit" disabled={submitting}>
            {submitting ? "Submitting..." : "Submit partner application"}
          </PrimaryButton>
        </form>
      </div>
    </div>
  );
}

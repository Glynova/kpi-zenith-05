import { useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";

import { BackHeader, GroupCard, PrimaryButton } from "@/components/shop-ui";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/forgot-password")({
  component: ForgotPasswordPage,
});

function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const clean = email.trim();
    if (!clean) {
      toast.error("Enter your email address.");
      return;
    }
    setSubmitting(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(clean, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (error) {
        toast.error(error.message);
        return;
      }
      navigate({ to: "/check-email", search: { email: clean, purpose: "reset" } });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-dvh bg-background px-5 py-8 sm:flex sm:flex-col sm:justify-center">
      <div className="mx-auto w-full max-w-[440px] space-y-5">
        <BackHeader title="Forgot password" backTo="/auth" />
        <GroupCard className="p-6">
          <p className="text-sm text-muted-foreground">
            Enter the email linked to your account and we&apos;ll send you a reset link.
          </p>
          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            <div>
              <label htmlFor="reset-email" className="mb-1.5 block text-sm font-medium">
                Email address
              </label>
              <input
                id="reset-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="h-11 w-full rounded-[10px] border border-input bg-input-bg px-3.5 text-sm text-foreground outline-none focus:border-primary"
              />
            </div>
            <PrimaryButton type="submit" disabled={submitting}>
              {submitting ? "Sending…" : "Send reset link"}
            </PrimaryButton>
          </form>
        </GroupCard>
      </div>
    </div>
  );
}

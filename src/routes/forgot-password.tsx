import { useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";

import { BackHeader, GroupCard, PrimaryButton } from "@/components/shop-ui";
import { supabase } from "@/integrations/supabase/client";
import { isSupabaseConfigured } from "@/lib/shop-store";

export const Route = createFileRoute("/forgot-password")({
  component: ForgotPasswordPage,
});

function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const clean = email.trim();
    if (!clean) {
      toast.error("Please enter your email address.");
      return;
    }
    if (!isSupabaseConfigured()) {
      toast.info("Password reset requires a connected Supabase project.");
      return;
    }
    setLoading(true);
    const { error } = await supabase.auth.resetPasswordForEmail(clean, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setLoading(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    void navigate({ to: "/check-email", search: { email: clean, purpose: "reset" } });
  }

  return (
    <div className="min-h-dvh bg-background px-5 py-7 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-10">
      <div className="mx-auto w-full max-w-[440px] space-y-4">
        <BackHeader title="Reset password" backTo="/auth" />
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <GroupCard className="space-y-3 p-5 sm:p-6">
            <p className="text-sm text-muted-foreground">
              Enter the email linked to your account and we&apos;ll send a reset link.
            </p>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@company.com"
              className="h-11 w-full rounded-[10px] border border-border bg-input-bg px-3.5 text-sm text-foreground"
            />
          </GroupCard>
          <PrimaryButton type="submit" disabled={loading}>
            {loading ? "Sending..." : "Send reset link"}
          </PrimaryButton>
        </form>
      </div>
    </div>
  );
}

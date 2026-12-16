import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Mail } from "lucide-react";
import { toast } from "sonner";

import { BackHeader, PrimaryButton } from "@/components/shop-ui";
import { isSupabaseConfigured } from "@/lib/shop-store";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/forgot-password")({
  component: ForgotPasswordPage,
});

function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const cloudConfigured = isSupabaseConfigured();

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!cloudConfigured) {
      toast.info("Local preview mode is active. Sign in directly from the sign-in screen.");
      navigate({ to: "/auth" });
      return;
    }
    if (!email.trim()) {
      toast.error("Please enter your email.");
      return;
    }

    setSending(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (error) {
        toast.error(error.message);
        return;
      }

      navigate({ to: "/check-email", search: { email: email.trim(), purpose: "reset" } });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send password reset link.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="public-jakarta min-h-dvh bg-background px-5 py-7 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-10">
      <div className="mx-auto w-full max-w-[440px]">
        <BackHeader
          title="Forgot password"
          subtitle="We'll email your reset link."
          backTo="/auth"
        />

        {!cloudConfigured && (
          <div className="mb-4 rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-xs font-medium text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-200">
            Local preview mode is active — email reset links are not sent here.{" "}
            <Link to="/auth" className="font-bold underline">
              Back to sign in
            </Link>
          </div>
        )}

        <form
          onSubmit={handleSend}
          className="space-y-4 rounded-[24px] bg-card p-5 shadow-xs ring-1 ring-border sm:p-6"
        >
          <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-secondary text-primary">
            <Mail className="size-6" />
          </div>

          <div className="space-y-1.5">
            <label className="text-sm font-semibold text-foreground">Email address</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@yourshop.ph"
              className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-[15px] text-foreground focus:border-primary focus:bg-card focus:outline-none"
            />
          </div>

          <PrimaryButton type="submit" disabled={sending}>
            {!cloudConfigured
              ? "Continue to sign in"
              : sending
                ? "Sending link..."
                : "Send reset link"}
          </PrimaryButton>
        </form>
      </div>
    </div>
  );
}

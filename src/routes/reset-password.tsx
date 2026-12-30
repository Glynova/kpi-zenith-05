import { useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";

import { BackHeader, GroupCard, PrimaryButton } from "@/components/shop-ui";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/reset-password")({
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (password.length < 8) {
      toast.error("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      toast.error("Passwords do not match.");
      return;
    }
    setSubmitting(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) {
        toast.error(error.message);
        return;
      }
      toast.success("Password updated. You can now sign in.");
      navigate({ to: "/auth", search: { mode: "signin" }, replace: true });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-dvh bg-background px-5 py-8 sm:flex sm:flex-col sm:justify-center">
      <div className="mx-auto w-full max-w-[440px] space-y-5">
        <BackHeader title="Set new password" backTo="/auth" />
        <GroupCard className="p-6">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="new-password" className="mb-1.5 block text-sm font-medium">
                New password
              </label>
              <input
                id="new-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="h-11 w-full rounded-[10px] border border-input bg-input-bg px-3.5 text-sm text-foreground outline-none focus:border-primary"
              />
            </div>
            <div>
              <label htmlFor="confirm-password" className="mb-1.5 block text-sm font-medium">
                Confirm password
              </label>
              <input
                id="confirm-password"
                type="password"
                required
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                className="h-11 w-full rounded-[10px] border border-input bg-input-bg px-3.5 text-sm text-foreground outline-none focus:border-primary"
              />
            </div>
            <PrimaryButton type="submit" disabled={submitting}>
              {submitting ? "Updating…" : "Update password"}
            </PrimaryButton>
          </form>
        </GroupCard>
      </div>
    </div>
  );
}

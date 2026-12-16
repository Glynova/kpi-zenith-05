import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";

import { BackHeader, PrimaryButton } from "@/components/shop-ui";
import { isSupabaseConfigured } from "@/lib/shop-store";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/reset-password")({
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const navigate = useNavigate();
  const [pass, setPass] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [saving, setSaving] = useState(false);
  const cloudConfigured = isSupabaseConfigured();

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!cloudConfigured) {
      toast.info("Local preview mode is active. Sign in directly from /auth.");
      navigate({ to: "/auth" });
      return;
    }
    if (pass.length < 6) {
      toast.error("Use at least 6 characters.");
      return;
    }
    if (pass !== confirm) {
      toast.error("Passwords do not match.");
      return;
    }

    setSaving(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: pass });
      if (error) {
        toast.error(error.message);
        return;
      }

      toast.success("New password saved!");
      navigate({ to: "/auth" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update password.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="public-jakarta min-h-dvh bg-background px-5 py-7 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-10">
      <div className="mx-auto w-full max-w-[440px]">
        <BackHeader
          title="New password"
          subtitle="Pick a strong password you can remember."
          backTo="/auth"
        />

        {!cloudConfigured && (
          <div className="mb-4 rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-xs font-medium text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-200">
            Local preview mode is active — passwords are not saved remotely here.{" "}
            <Link to="/auth" className="font-bold underline">
              Back to sign in
            </Link>
          </div>
        )}

        <form
          onSubmit={handleSave}
          className="space-y-4 rounded-[24px] bg-card p-5 shadow-xs ring-1 ring-border sm:p-6"
        >
          <div className="space-y-1.5">
            <label className="text-sm font-semibold text-foreground">New password</label>
            <div className="relative">
              <input
                type={showPass ? "text" : "password"}
                value={pass}
                onChange={(e) => setPass(e.target.value)}
                placeholder="At least 6 characters"
                className="h-12 w-full rounded-2xl border border-border bg-input-bg pl-4 pr-12 text-[15px] text-foreground focus:border-primary focus:bg-card focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                aria-label="Show password"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground"
              >
                {showPass ? <EyeOff className="size-4.5" /> : <Eye className="size-4.5" />}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-sm font-semibold text-foreground">Confirm password</label>
            <input
              type={showPass ? "text" : "password"}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="Type it again"
              className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-[15px] text-foreground focus:border-primary focus:bg-card focus:outline-none"
            />
          </div>

          <PrimaryButton type="submit" disabled={saving}>
            {!cloudConfigured ? "Continue to sign in" : saving ? "Saving..." : "Save new password"}
          </PrimaryButton>
        </form>
      </div>
    </div>
  );
}

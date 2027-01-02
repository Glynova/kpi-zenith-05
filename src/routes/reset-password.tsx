import { useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, Check, Eye, EyeOff, Loader2 } from "lucide-react";

import {
  AuthSplitShell,
  isStrongEnoughPassword,
  PasswordChecklist,
} from "@/components/auth-split-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { isSupabaseConfigured } from "@/lib/shop-store";

export const Route = createFileRoute("/reset-password")({
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const navigate = useNavigate();
  const configured = isSupabaseConfigured();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!isStrongEnoughPassword(password)) {
      setError("Please meet all password requirements below.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setBusy(true);
    try {
      if (!configured) {
        setDone(true);
        return;
      }
      const { error: updateErr } = await supabase.auth.updateUser({ password });
      if (updateErr) throw updateErr;
      setDone(true);
      setTimeout(() => {
        void navigate({ to: "/dashboard", replace: true });
      }, 1200);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not update password. Open the reset link from your email again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthSplitShell
      title="Set a new password"
      subtitle="Choose a strong new password for your Daraven account."
    >
      {done ? (
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-[10px] border border-success/25 bg-success/10 px-3.5 py-3 text-sm text-success">
            <Check className="mt-0.5 size-4 shrink-0" />
            <span>
              {configured
                ? "Your password has been updated. Redirecting to your workspace..."
                : "Preview mode active — password updates require configured auth credentials."}
            </span>
          </div>
          <Button asChild className="min-h-11 w-full">
            <Link to="/auth">Go to sign in</Link>
          </Button>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="new-password" className="text-xs">
              New password
            </Label>
            <div className="relative">
              <Input
                id="new-password"
                type={showPassword ? "text" : "password"}
                required
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter new password"
                className="min-h-11 pr-11"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute inset-y-0 right-0 inline-flex w-11 items-center justify-center text-muted-foreground hover:text-foreground"
              >
                {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
            <PasswordChecklist password={password} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="confirm-new-password" className="text-xs">
              Confirm new password
            </Label>
            <Input
              id="confirm-new-password"
              type={showPassword ? "text" : "password"}
              required
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter new password"
              className="min-h-11"
            />
          </div>

          {error ? (
            <p
              role="alert"
              className="rounded-[10px] border border-destructive/25 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
            >
              {error}
            </p>
          ) : null}

          <Button type="submit" disabled={busy} className="min-h-11 w-full gap-2">
            {busy ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <>
                <span>Update password</span>
                <ArrowRight className="size-4" />
              </>
            )}
          </Button>
        </form>
      )}
    </AuthSplitShell>
  );
}

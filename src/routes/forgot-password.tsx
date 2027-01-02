import { useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, Check, Loader2 } from "lucide-react";

import { AuthSplitShell } from "@/components/auth-split-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { isSupabaseConfigured } from "@/lib/shop-store";

export const Route = createFileRoute("/forgot-password")({
  validateSearch: (search: Record<string, unknown>): { email?: string } => ({
    email:
      typeof search.email === "string" && search.email.trim() ? search.email.trim() : undefined,
  }),
  component: ForgotPasswordPage,
});

function ForgotPasswordPage() {
  const search = Route.useSearch();
  const configured = isSupabaseConfigured();
  const [email, setEmail] = useState(search.email ?? "");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setError("Please enter your account email address.");
      return;
    }

    setBusy(true);
    try {
      if (!configured) {
        setSent(true);
        return;
      }
      const redirectTo =
        typeof window !== "undefined" ? `${window.location.origin}/reset-password` : undefined;
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo,
      });
      if (resetError) throw resetError;
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send password reset email.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthSplitShell
      title="Reset your password"
      subtitle="Enter the email address for your account and we'll send you a secure reset link."
      footer={
        <Link
          to="/auth"
          className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline"
        >
          <ArrowLeft className="size-4" />
          <span>Back to sign in</span>
        </Link>
      }
    >
      {sent ? (
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-[10px] border border-success/25 bg-success/10 px-3.5 py-3 text-sm text-success">
            <Check className="mt-0.5 size-4 shrink-0" />
            <span>
              {configured
                ? `If an account exists for ${email.trim().toLowerCase()}, a password reset link is on its way.`
                : "Preview mode active — password reset emails require configured auth credentials."}
            </span>
          </div>
          <Button asChild variant="outline" className="min-h-11 w-full">
            <Link to="/auth">Return to sign in</Link>
          </Button>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="reset-email" className="text-xs">
              Work email
            </Label>
            <Input
              id="reset-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@company.com"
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
                <span>Send reset link</span>
                <ArrowRight className="size-4" />
              </>
            )}
          </Button>
        </form>
      )}
    </AuthSplitShell>
  );
}

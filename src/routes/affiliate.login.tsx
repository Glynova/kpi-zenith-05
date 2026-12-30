import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { AlertCircle, Handshake } from "lucide-react";
import { toast } from "sonner";
import { BackHeader, GroupCard, PrimaryButton } from "@/components/shop-ui";
import { AuthDivider, GoogleSignInButton } from "@/components/google-signin-button";
import { getSupabaseProjectCheck } from "@/lib/env";
import { startGoogleSignIn } from "@/lib/google-auth";
import { isSupabaseConfigured } from "@/lib/shop-store";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/affiliate/login")({
  component: PartnerLoginPage,
});

function PartnerLoginPage() {
  const navigate = useNavigate();
  const configured = isSupabaseConfigured();
  const projectCheck = getSupabaseProjectCheck();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  async function handleGoogleLogin() {
    setGoogleLoading(true);
    try {
      const outcome = await startGoogleSignIn(navigate, { next: "/affiliate" });
      if (outcome.status === "redirected") return;
    } finally {
      setGoogleLoading(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!isSupabaseConfigured()) {
      toast.error("Supabase connection is not configured yet.");
      return;
    }
    if (!email.trim() || !password) {
      toast.error("Please enter your partner email and password.");
      return;
    }
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setLoading(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    navigate({ to: "/affiliate" });
  }

  const busy = loading || googleLoading;

  return (
    <div className="min-h-dvh bg-background px-5 py-7 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-10">
      <div className="mx-auto w-full max-w-[440px] space-y-4">
        <BackHeader title="Partner sign in" backTo="/" />
        <form onSubmit={submit} className="space-y-4">
          <GroupCard className="space-y-4 p-5 sm:p-6">
            <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-purple-50 text-purple-700 dark:bg-purple-500/15 dark:text-purple-300">
              <Handshake className="size-6" />
            </div>
            {(!configured || projectCheck.mismatch) && (
              <div className="flex items-start gap-2.5 rounded-xl border border-warning/35 bg-warning/10 p-3 text-xs leading-relaxed text-foreground">
                <AlertCircle className="mt-0.5 size-4 shrink-0 text-warning" />
                <span>
                  {projectCheck.mismatch ? (
                    <>
                      Connected Supabase project does not match{" "}
                      <strong>{projectCheck.expectedProjectId}</strong>. Update{" "}
                      <strong>VITE_SUPABASE_URL</strong> and <strong>SUPABASE_URL</strong> in{" "}
                      <strong>Settings &gt; Secrets</strong>.
                    </>
                  ) : (
                    <>
                      Supabase project <strong>{projectCheck.expectedProjectId}</strong> is not
                      connected yet. Add <strong>VITE_SUPABASE_URL</strong> and{" "}
                      <strong>VITE_SUPABASE_PUBLISHABLE_KEY</strong> in{" "}
                      <strong>Settings &gt; Secrets</strong>.
                    </>
                  )}
                </span>
              </div>
            )}
            <GoogleSignInButton
              loading={googleLoading}
              disabled={busy}
              onClick={handleGoogleLogin}
            />
            <AuthDivider label="or with email" />
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Partner email"
              disabled={busy}
              className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-base text-foreground sm:text-sm"
            />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              disabled={busy}
              className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-base text-foreground sm:text-sm"
            />
          </GroupCard>
          <PrimaryButton type="submit" disabled={busy}>
            {loading ? "Signing in..." : "Open Partner portal"}
          </PrimaryButton>
          <span className="block text-center text-xs text-muted-foreground">
            New partner?{" "}
            <Link to="/affiliate/signup" className="font-semibold text-primary dark:text-blue-400">
              Apply here
            </Link>
          </span>
        </form>
      </div>
    </div>
  );
}

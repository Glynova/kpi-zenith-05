import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { AlertCircle, Building2, Eye, EyeOff, KeyRound, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { BrandIdentity } from "@/components/brand-logo";
import { BackHeader, GroupCard, PrimaryButton } from "@/components/shop-ui";
import { supabase } from "@/integrations/supabase/client";
import { getSupabaseProjectCheck } from "@/lib/env";
import { isSupabaseConfigured } from "@/lib/shop-store";
import { formatAppRoleLabel, type StaffWorkspaceOption } from "@/lib/staff-auth";
import { staffPinSignIn } from "@/lib/staff-auth.functions";
import { BUSINESS_STORAGE_KEY } from "@/lib/tenant-isolation";

export const Route = createFileRoute("/auth/staff")({
  component: StaffPinSignInPage,
});

function StaffPinSignInPage() {
  const navigate = useNavigate();
  const configured = isSupabaseConfigured();
  const projectCheck = getSupabaseProjectCheck();

  const [email, setEmail] = useState("");
  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [workspaces, setWorkspaces] = useState<StaffWorkspaceOption[] | null>(null);

  async function submitPin(businessId?: string) {
    setError(null);
    if (!configured) {
      setError(
        `Supabase project ${projectCheck.expectedProjectId} is not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in Settings > Secrets to enable staff PIN sign-in.`,
      );
      return;
    }
    if (projectCheck.mismatch) {
      setError(
        `Connected Supabase project does not match ${projectCheck.expectedProjectId}. Update VITE_SUPABASE_URL and SUPABASE_URL in Settings > Secrets.`,
      );
      return;
    }

    const cleanEmail = email.trim();
    const cleanPin = pin.trim();
    if (!cleanEmail) {
      setError("Please enter your work email address.");
      return;
    }
    if (!/^\d{4,6}$/.test(cleanPin)) {
      setError("Enter your 4 to 6 digit numeric PIN.");
      return;
    }

    setLoading(true);
    try {
      const result = await staffPinSignIn({
        data: {
          email: cleanEmail,
          pin: cleanPin,
          ...(businessId ? { businessId } : {}),
        },
      });

      if (result.status === "error") {
        setError(result.message || "Could not sign in with that email and PIN.");
        return;
      }

      if (result.status === "choose_workspace") {
        setWorkspaces(result.workspaces);
        return;
      }

      if (result.session?.access_token && result.session?.refresh_token) {
        const { error: sessionErr } = await supabase.auth.setSession({
          access_token: result.session.access_token,
          refresh_token: result.session.refresh_token,
        });
        if (sessionErr) {
          setError(sessionErr.message || "Could not start your staff session.");
          return;
        }
      }

      try {
        window.localStorage.setItem(BUSINESS_STORAGE_KEY, result.businessId);
      } catch {
        // ignore storage errors
      }

      toast.success(`Welcome back, ${result.fullName}`);
      navigate({ to: result.redirectTo, replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in right now.");
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void submitPin();
  }

  return (
    <div className="min-h-dvh bg-background px-5 pb-[max(2rem,env(safe-area-inset-bottom))] pt-7 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-10">
      <div className="mx-auto w-full max-w-[440px] space-y-4">
        <div className="flex justify-center pb-1">
          <Link to="/" className="inline-flex items-center">
            <BrandIdentity />
          </Link>
        </div>

        <BackHeader
          title="Staff PIN sign in"
          subtitle="Sign in with your work email and 4–6 digit PIN."
          backTo="/auth"
          backLabel="sign in"
        />

        {workspaces ? (
          <GroupCard className="space-y-3 p-5 sm:p-6">
            <div className="space-y-1">
              <h2 className="font-display text-base font-bold text-foreground">Choose your shop</h2>
              <p className="text-xs text-muted-foreground">
                Your email belongs to multiple shops. Select where you are working today.
              </p>
            </div>
            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            <div className="space-y-2">
              {workspaces.map((ws) => (
                <button
                  key={`${ws.businessId}-${ws.employeeId}`}
                  type="button"
                  disabled={loading}
                  onClick={() => void submitPin(ws.businessId)}
                  className="flex min-h-[56px] w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 text-left transition hover:border-primary/40 hover:bg-muted/50 disabled:opacity-60"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-secondary text-secondary-foreground">
                      <Building2 className="size-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-foreground">
                        {ws.businessName}
                      </div>
                      <div className="truncate text-xs text-muted-foreground">
                        {ws.position || formatAppRoleLabel(ws.role)}
                      </div>
                    </div>
                  </div>
                  {loading && <Loader2 className="size-4 shrink-0 animate-spin text-primary" />}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={() => setWorkspaces(null)}
              className="min-h-[44px] w-full text-center text-xs font-semibold text-muted-foreground hover:text-foreground"
            >
              Use a different email or PIN
            </button>
          </GroupCard>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <GroupCard className="space-y-4 p-5 sm:p-6">
              <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-secondary text-secondary-foreground">
                <KeyRound className="size-6" />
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
                        configured yet. Add <strong>VITE_SUPABASE_URL</strong> and{" "}
                        <strong>VITE_SUPABASE_PUBLISHABLE_KEY</strong> in{" "}
                        <strong>Settings &gt; Secrets</strong> to verify staff PINs.
                      </>
                    )}
                  </span>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs leading-relaxed text-destructive"
                >
                  <AlertCircle className="mt-0.5 size-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="space-y-1">
                <label htmlFor="staff-email" className="text-xs font-semibold text-foreground">
                  Work email
                </label>
                <input
                  id="staff-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@yourshop.com"
                  autoComplete="email"
                  disabled={loading}
                  className="h-12 w-full rounded-xl border border-border bg-input-bg px-4 text-base text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring sm:text-sm"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="staff-pin" className="text-xs font-semibold text-foreground">
                  PIN (4–6 digits)
                </label>
                <div className="relative">
                  <input
                    id="staff-pin"
                    type={showPin ? "text" : "password"}
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={6}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D+/g, "").slice(0, 6))}
                    placeholder="••••"
                    autoComplete="one-time-code"
                    disabled={loading}
                    className="h-12 w-full rounded-xl border border-border bg-input-bg px-4 pr-12 text-base tracking-[0.25em] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring sm:text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPin((prev) => !prev)}
                    aria-label={showPin ? "Hide PIN" : "Show PIN"}
                    className="absolute right-1 top-1/2 inline-flex size-10 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground transition hover:text-foreground"
                  >
                    {showPin ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
              </div>
            </GroupCard>

            <PrimaryButton type="submit" disabled={loading}>
              {loading ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="size-4 animate-spin" />
                  Verifying PIN...
                </span>
              ) : (
                "Sign in"
              )}
            </PrimaryButton>
          </form>
        )}
      </div>
    </div>
  );
}

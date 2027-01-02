import { useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, Building2, Eye, EyeOff, KeyRound, Loader2 } from "lucide-react";

import { AuthSplitShell } from "@/components/auth-split-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { isSupabaseConfigured } from "@/lib/shop-store";
import {
  formatAppRoleLabel,
  resolveStaffHomeRoute,
  verifyPreviewStaffEmailPin,
  type StaffWorkspaceOption,
} from "@/lib/staff-auth";
import { staffPinSignIn } from "@/lib/staff-auth.functions";
import { loadLocalPreviewShop, signInLocalPreviewUser } from "@/lib/tax/local-fallback";

export const Route = createFileRoute("/auth_/staff")({
  component: StaffPinSignInPage,
});

function StaffPinSignInPage() {
  const navigate = useNavigate();
  const configured = isSupabaseConfigured();
  const [email, setEmail] = useState("");
  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [workspaces, setWorkspaces] = useState<StaffWorkspaceOption[]>([]);

  async function submitPin(selectedBusinessId?: string) {
    setError(null);

    const cleanEmail = email.trim().toLowerCase();
    const cleanPin = pin.replace(/\D/g, "").slice(0, 6);
    if (!cleanEmail) {
      setError("Please enter your work email address.");
      return;
    }
    if (cleanPin.length < 4 || cleanPin.length > 6) {
      setError("Enter your 4 to 6 digit numeric PIN.");
      return;
    }

    setBusy(true);
    try {
      if (!configured) {
        const previewShop = loadLocalPreviewShop();
        const { result } = verifyPreviewStaffEmailPin({
          email: cleanEmail,
          pin: cleanPin,
          businessId: selectedBusinessId,
          shops: [
            {
              businessId: previewShop.businessId,
              shopName: previewShop.shopName,
              staff: (previewShop.staff ?? []).map((member) => ({
                id: member.id,
                name: member.name,
                email: member.email,
                role: member.role,
              })),
              credentials: previewShop.staffPinCredentials ?? [],
            },
          ],
          attempt: previewShop.staffPinAttempt ?? null,
        });
        if (result.status === "choose_workspace") {
          setWorkspaces(result.workspaces);
          return;
        }
        if (result.status !== "authenticated") {
          setError(result.message);
          return;
        }
        signInLocalPreviewUser({
          email: cleanEmail,
          name: result.fullName,
          role: result.role,
          forceCompleted: true,
        });
        const dest = result.redirectTo || resolveStaffHomeRoute(result.role, result.staffRole);
        await navigate({ to: dest as never, replace: true });
        return;
      }

      const result = await staffPinSignIn({
        data: {
          email: cleanEmail,
          pin: cleanPin,
          ...(selectedBusinessId ? { businessId: selectedBusinessId } : {}),
        },
      });
      if (result.status === "choose_workspace") {
        setWorkspaces(result.workspaces);
        return;
      }
      if (result.status !== "authenticated") {
        setError(result.message);
        return;
      }

      if (result.session) {
        await supabase.auth.setSession({
          access_token: result.session.access_token,
          refresh_token: result.session.refresh_token,
        });
      }
      const dest = result.redirectTo || resolveStaffHomeRoute(result.role, result.staffRole);
      await navigate({ to: dest as never, replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not verify your PIN. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void submitPin();
  }

  return (
    <AuthSplitShell
      title="Staff PIN sign-in"
      subtitle="Use your work email and personal 4 to 6 digit PIN to open your register or clock in."
      footer={
        <Link
          to="/auth"
          className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline"
        >
          <ArrowLeft className="size-4" />
          <span>Back to owner &amp; email sign-in</span>
        </Link>
      }
    >
      {workspaces.length > 0 ? (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Your email belongs to multiple shops. Select which workspace to open:
          </p>
          <div className="space-y-2">
            {workspaces.map((ws) => (
              <button
                key={ws.businessId}
                type="button"
                disabled={busy}
                onClick={() => void submitPin(ws.businessId)}
                className="flex min-h-12 w-full items-center justify-between gap-3 rounded-[10px] border border-border bg-card px-4 py-3 text-left transition hover:border-primary hover:bg-muted/50 disabled:opacity-60"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Building2 className="size-4 shrink-0 text-primary" />
                  <span className="truncate text-sm font-semibold text-foreground">
                    {ws.businessName}
                  </span>
                </span>
                <span className="shrink-0 text-xs font-medium text-muted-foreground">
                  {formatAppRoleLabel(ws.role)}
                </span>
              </button>
            ))}
          </div>
          <Button
            type="button"
            variant="outline"
            className="min-h-11 w-full"
            onClick={() => setWorkspaces([])}
          >
            Use a different email
          </Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex items-center gap-2.5 rounded-[10px] border border-border bg-muted/50 px-3.5 py-2.5 text-xs text-muted-foreground">
            <KeyRound className="size-4 shrink-0 text-primary" />
            <span>PINs are assigned by your business owner or manager in Employees.</span>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="staff-email" className="text-xs">
              Work email
            </Label>
            <Input
              id="staff-email"
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="cashier@yourshop.com"
              className="min-h-11"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="staff-pin" className="text-xs">
              Personal PIN (4–6 digits)
            </Label>
            <div className="relative">
              <Input
                id="staff-pin"
                type={showPin ? "text" : "password"}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                required
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="••••"
                className="tabular-nums min-h-11 pr-11 tracking-[0.25em]"
              />
              <button
                type="button"
                onClick={() => setShowPin((prev) => !prev)}
                aria-label={showPin ? "Hide PIN" : "Show PIN"}
                className="absolute inset-y-0 right-0 inline-flex w-11 items-center justify-center text-muted-foreground hover:text-foreground"
              >
                {showPin ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </div>

          {error ? (
            <p
              role="alert"
              className="rounded-[10px] border border-destructive/25 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
            >
              {error}
            </p>
          ) : null}

          <Button type="submit" disabled={busy || pin.length < 4} className="min-h-11 w-full gap-2">
            {busy ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <>
                <span>Sign in with PIN</span>
                <ArrowRight className="size-4" />
              </>
            )}
          </Button>

          <p className="text-center text-xs leading-relaxed text-muted-foreground">
            By signing in, you agree to the{" "}
            <Link to="/terms" className="font-medium text-foreground underline">
              Terms of Service
            </Link>{" "}
            and{" "}
            <Link to="/privacy" className="font-medium text-foreground underline">
              Privacy Policy
            </Link>
            .
          </p>
        </form>
      )}
    </AuthSplitShell>
  );
}

import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { KeyRound } from "lucide-react";
import { toast } from "sonner";

import { BackHeader, GroupCard, PrimaryButton } from "@/components/shop-ui";
import { supabase } from "@/integrations/supabase/client";
import type { StaffWorkspaceOption } from "@/lib/staff-auth";
import { staffPinSignIn } from "@/lib/staff-auth.functions";

export const Route = createFileRoute("/auth_/staff")({
  component: StaffPinSignInPage,
});

function StaffPinSignInPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [pin, setPin] = useState("");
  const [loading, setLoading] = useState(false);
  const [workspaces, setWorkspaces] = useState<StaffWorkspaceOption[] | null>(null);

  async function submitSignIn(businessId?: string) {
    const cleanEmail = email.trim();
    const cleanPin = pin.trim();
    if (!cleanEmail || cleanPin.length < 4 || cleanPin.length > 6) {
      toast.error("Enter your work email and 4 to 6 digit PIN.");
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
        toast.error(result.message);
        return;
      }

      if (result.status === "choose_workspace") {
        setWorkspaces(result.workspaces);
        return;
      }

      if (result.session) {
        await supabase.auth.setSession({
          access_token: result.session.access_token,
          refresh_token: result.session.refresh_token,
        });
      }

      toast.success(`Welcome, ${result.fullName}`);
      void navigate({ to: result.redirectTo as never, replace: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not sign in with PIN.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-dvh bg-background px-5 py-7 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-10">
      <div className="mx-auto w-full max-w-[440px] space-y-4">
        <BackHeader
          title="Staff PIN sign in"
          subtitle="Enter your work email and terminal PIN."
          backTo="/auth"
        />

        {workspaces ? (
          <GroupCard className="space-y-3 p-5 sm:p-6">
            <h2 className="font-display text-base font-bold text-foreground">Choose workspace</h2>
            <div className="space-y-2">
              {workspaces.map((ws) => (
                <button
                  key={`${ws.businessId}:${ws.employeeId}`}
                  type="button"
                  disabled={loading}
                  onClick={() => void submitSignIn(ws.businessId)}
                  className="shop-card-interactive flex w-full items-center justify-between p-3.5 text-left"
                >
                  <div>
                    <div className="text-sm font-semibold text-foreground">{ws.businessName}</div>
                    <div className="text-xs text-muted-foreground">
                      {ws.fullName} · {ws.position || ws.staffRole}
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-primary">Enter</span>
                </button>
              ))}
            </div>
          </GroupCard>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitSignIn();
            }}
            className="space-y-4"
          >
            <GroupCard className="space-y-4 p-5 sm:p-6">
              <div className="mx-auto grid size-14 place-items-center rounded-[12px] bg-secondary text-secondary-foreground">
                <KeyRound className="size-6" />
              </div>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Work email"
                autoComplete="email"
                disabled={loading}
                className="h-12 w-full rounded-[10px] border border-border bg-input-bg px-4 text-base text-foreground sm:text-sm"
              />
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="4–6 digit PIN"
                autoComplete="one-time-code"
                disabled={loading}
                className="tabular-nums h-12 w-full rounded-[10px] border border-border bg-input-bg px-4 text-center text-lg font-semibold tracking-[0.35em] text-foreground"
              />
            </GroupCard>
            <PrimaryButton type="submit" disabled={loading}>
              {loading ? "Verifying PIN..." : "Sign in"}
            </PrimaryButton>
            <div className="text-center text-xs text-muted-foreground">
              Owner or manager?{" "}
              <Link to="/auth" className="font-semibold text-primary hover:underline">
                Use email sign in
              </Link>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { KeyRound } from "lucide-react";
import { toast } from "sonner";

import { BackHeader, GroupCard, PrimaryButton } from "@/components/shop-ui";
import { supabase } from "@/integrations/supabase/client";
import { isSupabaseConfigured } from "@/lib/shop-store";
import { type StaffWorkspaceOption } from "@/lib/staff-auth";
import { staffPinSignIn } from "@/lib/staff-auth.functions";
import { signInLocalPreviewUser } from "@/lib/tax/local-fallback";

export const Route = createFileRoute("/auth/staff")({
  component: StaffLoginPage,
});

function StaffLoginPage() {
  const navigate = useNavigate();
  const configured = isSupabaseConfigured();

  const [email, setEmail] = useState("");
  const [pin, setPin] = useState("");
  const [loading, setLoading] = useState(false);
  const [workspaces, setWorkspaces] = useState<StaffWorkspaceOption[]>([]);

  async function submit(e: React.FormEvent, businessId?: string) {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    const cleanPin = pin.trim();
    if (!cleanEmail || cleanPin.length < 4) {
      toast.error("Enter your work email and 4 to 6 digit PIN.");
      return;
    }

    if (!configured) {
      signInLocalPreviewUser({ email: cleanEmail, role: "cashier", forceCompleted: true });
      toast.success("Signed in to preview cashier mode.");
      await navigate({ to: "/cashier-home", replace: true });
      return;
    }

    setLoading(true);
    try {
      const result = await staffPinSignIn({
        data: { email: cleanEmail, pin: cleanPin, ...(businessId ? { businessId } : {}) },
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
      toast.success(`Welcome back, ${result.fullName}`);
      await navigate({ to: result.redirectTo as never, replace: true });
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
          title="Staff sign in"
          subtitle="Use your work email and PIN to open your shift."
          backTo="/auth"
        />

        {workspaces.length > 0 ? (
          <GroupCard className="space-y-3 p-5 sm:p-6">
            <h2 className="font-display text-base font-bold text-foreground">Choose workspace</h2>
            {workspaces.map((ws) => (
              <button
                key={ws.businessId}
                type="button"
                disabled={loading}
                onClick={(e) => void submit(e, ws.businessId)}
                className="flex w-full items-center justify-between rounded-xl border border-border bg-card px-4 py-3 text-left text-sm font-semibold text-foreground transition hover:bg-muted/60"
              >
                <span>{ws.businessName}</span>
                <span className="text-xs font-medium text-muted-foreground">{ws.staffRole}</span>
              </button>
            ))}
          </GroupCard>
        ) : (
          <form onSubmit={(e) => void submit(e)} className="space-y-4">
            <GroupCard className="space-y-4 p-5 sm:p-6">
              <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-secondary text-secondary-foreground">
                <KeyRound className="size-6" />
              </div>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Work email"
                disabled={loading}
                className="h-12 w-full rounded-xl border border-border bg-input-bg px-4 text-base text-foreground sm:text-sm"
              />
              <input
                type="password"
                required
                inputMode="numeric"
                maxLength={6}
                minLength={4}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="4 to 6 digit PIN"
                disabled={loading}
                className="h-12 w-full rounded-xl border border-border bg-input-bg px-4 text-center text-base tracking-[0.4em] text-foreground tabular-nums sm:text-sm"
              />
            </GroupCard>
            <PrimaryButton type="submit" disabled={loading}>
              {loading ? "Signing in..." : "Clock in / Open POS"}
            </PrimaryButton>
          </form>
        )}
      </div>
    </div>
  );
}

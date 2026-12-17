import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate, useParams } from "@tanstack/react-router";
import { Store } from "lucide-react";
import { toast } from "sonner";

import { BackHeader, PrimaryButton, ShopLoadingState, StatusPill } from "@/components/shop-ui";
import { supabase } from "@/integrations/supabase/client";
import { db } from "@/lib/db";
import { inviteSignup } from "@/lib/team.functions";

export const Route = createFileRoute("/invite/$token")({
  component: StaffInvitePage,
});

type InviteInfo = {
  business_name: string;
  email: string;
  expired: boolean;
  role: string;
  status: string;
};

function StaffInvitePage() {
  const { token } = useParams({ from: "/invite/$token" });
  const navigate = useNavigate();
  const [invite, setInvite] = useState<InviteInfo | null>(null);
  const [loadingInvite, setLoadingInvite] = useState(true);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    let active = true;
    db.rpc("get_team_invitation", { _token: token })
      .then(({ data, error }: { data: unknown; error: { message: string } | null }) => {
        if (!active) return;
        if (error) {
          toast.error(error.message);
        } else if (Array.isArray(data) && data[0]) {
          setInvite(data[0] as InviteInfo);
        }
      })
      .finally(() => {
        if (active) setLoadingInvite(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  async function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    if (!invite) {
      toast.error("Invitation not found or no longer valid.");
      return;
    }
    if (!name.trim()) {
      toast.error("Please enter your full name.");
      return;
    }
    if (password.length < 8) {
      toast.error("Use at least 8 characters for your password.");
      return;
    }
    setJoining(true);
    try {
      const res = await inviteSignup({
        data: {
          token,
          email: invite.email,
          password,
          fullName: name.trim(),
        },
      });
      if (!res.ok) {
        toast.error(res.message);
        setJoining(false);
        return;
      }
      await supabase.auth.setSession({
        access_token: res.session.access_token,
        refresh_token: res.session.refresh_token,
      });
      toast.success(`Joined ${invite.business_name}!`);
      navigate({ to: invite.role === "cashier" ? "/cashier-home" : "/dashboard" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not accept invitation.");
      setJoining(false);
    }
  }

  if (loadingInvite) {
    return (
      <div className="public-jakarta min-h-dvh bg-background px-5 py-7 sm:px-8 sm:py-10">
        <ShopLoadingState label="Checking your invitation..." />
      </div>
    );
  }

  return (
    <div className="public-jakarta min-h-dvh bg-background px-5 py-7 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-10">
      <div className="mx-auto w-full max-w-[460px] space-y-4">
        <BackHeader title="Staff invite" backTo="/" />

        {!invite || invite.expired || invite.status !== "pending" ? (
          <div className="rounded-[24px] bg-card p-6 text-center shadow-xs ring-1 ring-border">
            <h2 className="font-display text-xl font-bold text-foreground">
              {invite?.expired
                ? "This invitation has expired"
                : invite?.status === "accepted"
                  ? "Invitation already accepted"
                  : "Invitation not found"}
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Ask your shop owner for a new invite link, or sign in below.
            </p>
            <div className="mt-5">
              <Link
                to="/auth"
                className="inline-flex h-11 items-center justify-center rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
              >
                Go to sign in
              </Link>
            </div>
          </div>
        ) : (
          <>
            <div className="rounded-[24px] bg-card p-6 text-center shadow-xs ring-1 ring-border">
              <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-secondary text-primary">
                <Store className="size-7" />
              </div>
              <h2 className="mt-4 break-words font-display text-xl font-bold text-foreground">
                You were invited to {invite.business_name}
              </h2>
              <span className="mt-1 block break-all text-sm text-muted-foreground">
                {invite.email}
              </span>
              <div className="mt-3">
                <StatusPill tone="blue">Role: {invite.role}</StatusPill>
              </div>
            </div>

            <form
              onSubmit={handleJoin}
              className="space-y-4 rounded-[24px] bg-card p-5 shadow-xs ring-1 ring-border sm:p-6"
            >
              <div className="space-y-1.5">
                <label className="text-sm font-semibold text-foreground">Your full name</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Enter your name"
                  className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-[15px] text-foreground focus:border-primary focus:bg-card focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-semibold text-foreground">Create a password</label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-[15px] text-foreground focus:border-primary focus:bg-card focus:outline-none"
                />
              </div>
              <PrimaryButton type="submit" disabled={joining}>
                {joining ? "Joining shop..." : "Join shop"}
              </PrimaryButton>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate, useParams } from "@tanstack/react-router";
import { ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { BackHeader, PrimaryButton, ShopLoadingState, StatusPill } from "@/components/shop-ui";
import { supabase } from "@/integrations/supabase/client";
import { PLATFORM_ADMIN_ROLE_META, type PlatformAdminRole } from "@/lib/admin-roles";
import {
  adminTeamAcceptInviteSignedIn,
  adminTeamAcceptInviteSignup,
  adminTeamLookupInvite,
} from "@/lib/admin-team.functions";
import { extractErrorMessage } from "@/lib/setup-helpers";

export const Route = createFileRoute("/admin/invite/$token")({
  component: AdminInviteAcceptPage,
});

type LookupState =
  | { valid: false; status: "invalid" | "accepted" | "revoked" | "expired" }
  | {
      valid: true;
      status: "pending";
      expired: boolean;
      email: string;
      fullName: string | null;
      role: PlatformAdminRole;
      hasAccount: boolean;
    };

function AdminInviteAcceptPage() {
  const { token } = useParams({ from: "/admin/invite/$token" });
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [invite, setInvite] = useState<LookupState | null>(null);
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);

  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [signInPassword, setSignInPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([adminTeamLookupInvite({ data: { token } }), supabase.auth.getUser()])
      .then(([lookup, authRes]) => {
        if (!active) return;
        setInvite(lookup as LookupState);
        if (lookup.valid && lookup.fullName) {
          setFullName(lookup.fullName);
        }
        setSignedInEmail(authRes.data.user?.email?.toLowerCase() ?? null);
      })
      .catch(() => {
        if (active) setInvite({ valid: false, status: "invalid" });
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token]);

  async function handleAcceptSignedIn() {
    setSubmitting(true);
    try {
      const res = await adminTeamAcceptInviteSignedIn({ data: { token } });
      if (!res.ok) {
        toast.error(res.message);
        setSubmitting(false);
        return;
      }
      toast.success(`Joined Admin Portal as ${PLATFORM_ADMIN_ROLE_META[res.role].label}.`);
      navigate({ to: "/admin" });
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not accept admin invite."));
      setSubmitting(false);
    }
  }

  async function handleSignInAndAccept(e: React.FormEvent) {
    e.preventDefault();
    if (!invite || !invite.valid) return;
    if (!signInPassword) {
      toast.error("Enter your password.");
      return;
    }
    setSubmitting(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: invite.email,
        password: signInPassword,
      });
      if (error) {
        toast.error(error.message);
        setSubmitting(false);
        return;
      }
      const res = await adminTeamAcceptInviteSignedIn({ data: { token } });
      if (!res.ok) {
        toast.error(res.message);
        setSubmitting(false);
        return;
      }
      toast.success(`Joined Admin Portal as ${PLATFORM_ADMIN_ROLE_META[res.role].label}.`);
      navigate({ to: "/admin" });
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not sign in and accept invite."));
      setSubmitting(false);
    }
  }

  async function handleSignupAndAccept(e: React.FormEvent) {
    e.preventDefault();
    if (!invite || !invite.valid) return;
    if (!fullName.trim()) {
      toast.error("Enter your full name.");
      return;
    }
    if (password.length < 8) {
      toast.error("Use at least 8 characters for your password.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await adminTeamAcceptInviteSignup({
        data: {
          token,
          email: invite.email,
          password,
          fullName: fullName.trim(),
        },
      });
      if (!res.ok) {
        toast.error(res.message);
        setSubmitting(false);
        return;
      }
      await supabase.auth.setSession({
        access_token: res.session.access_token,
        refresh_token: res.session.refresh_token,
      });
      toast.success(`Welcome to Daraven Admin (${PLATFORM_ADMIN_ROLE_META[res.role].label}).`);
      navigate({ to: "/admin" });
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not accept admin invitation."));
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-dvh bg-background px-5 py-7 sm:px-8 sm:py-10">
        <ShopLoadingState label="Validating admin invitation..." />
      </div>
    );
  }

  const emailMatchesSignedIn =
    Boolean(invite?.valid) &&
    Boolean(signedInEmail) &&
    signedInEmail === (invite as Extract<LookupState, { valid: true }>).email;

  return (
    <div className="min-h-dvh bg-background px-5 py-7 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-10">
      <div className="mx-auto w-full max-w-[460px] space-y-4">
        <BackHeader title="Admin Team invite" backTo="/" />

        {!invite || !invite.valid ? (
          <div className="rounded-[24px] bg-card p-6 text-center shadow-xs ring-1 ring-border">
            <h2 className="font-display text-xl font-bold text-foreground">
              {invite?.status === "expired"
                ? "This admin invite has expired"
                : invite?.status === "accepted"
                  ? "Invite already accepted"
                  : invite?.status === "revoked"
                    ? "This admin invite was revoked"
                    : "Admin invitation not found"}
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Ask a Platform Superadmin to issue a new Admin Team invite link, or sign in to the
              Admin Portal.
            </p>
            <div className="mt-5">
              <Link
                to="/admin/login"
                className="inline-flex h-11 items-center justify-center rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
              >
                Admin sign in
              </Link>
            </div>
          </div>
        ) : (
          <>
            <div className="rounded-[24px] bg-card p-6 text-center shadow-xs ring-1 ring-border">
              <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-secondary text-primary">
                <ShieldCheck className="size-7" />
              </div>
              <h2 className="mt-4 font-display text-xl font-bold text-foreground">
                Join Daraven Admin Portal
              </h2>
              <span className="mt-1 block break-all text-sm text-muted-foreground">
                {invite.email}
              </span>
              <div className="mt-3 flex justify-center">
                <StatusPill tone={PLATFORM_ADMIN_ROLE_META[invite.role].tone}>
                  Tier: {PLATFORM_ADMIN_ROLE_META[invite.role].label}
                </StatusPill>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                {PLATFORM_ADMIN_ROLE_META[invite.role].description}
              </p>
            </div>

            {emailMatchesSignedIn ? (
              <div className="space-y-4 rounded-[24px] bg-card p-5 shadow-xs ring-1 ring-border sm:p-6">
                <p className="text-center text-xs text-muted-foreground">
                  Signed in as <strong className="text-foreground">{signedInEmail}</strong>. Accept
                  below to activate your Admin Portal access.
                </p>
                <PrimaryButton
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleAcceptSignedIn()}
                >
                  {submitting ? "Activating..." : "Accept & open Admin Portal"}
                </PrimaryButton>
              </div>
            ) : invite.hasAccount ? (
              <form
                onSubmit={handleSignInAndAccept}
                className="space-y-4 rounded-[24px] bg-card p-5 shadow-xs ring-1 ring-border sm:p-6"
              >
                {signedInEmail && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
                    Currently signed in as <strong>{signedInEmail}</strong>. Enter the password for{" "}
                    <strong>{invite.email}</strong> to switch accounts and accept.
                  </div>
                )}
                <div className="space-y-1.5">
                  <label className="text-sm font-semibold text-foreground">
                    Password for {invite.email}
                  </label>
                  <input
                    type="password"
                    required
                    value={signInPassword}
                    onChange={(e) => setSignInPassword(e.target.value)}
                    placeholder="Enter your account password"
                    className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-[15px] text-foreground focus:border-primary focus:bg-card focus:outline-none"
                  />
                </div>
                <PrimaryButton type="submit" disabled={submitting}>
                  {submitting ? "Signing in..." : "Sign in & join Admin Team"}
                </PrimaryButton>
              </form>
            ) : (
              <form
                onSubmit={handleSignupAndAccept}
                className="space-y-4 rounded-[24px] bg-card p-5 shadow-xs ring-1 ring-border sm:p-6"
              >
                <div className="space-y-1.5">
                  <label className="text-sm font-semibold text-foreground">Your full name</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Enter your full name"
                    className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-[15px] text-foreground focus:border-primary focus:bg-card focus:outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-semibold text-foreground">Create a password</label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-[15px] text-foreground focus:border-primary focus:bg-card focus:outline-none"
                  />
                </div>
                <PrimaryButton type="submit" disabled={submitting}>
                  {submitting ? "Activating access..." : "Create account & join Admin Team"}
                </PrimaryButton>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}

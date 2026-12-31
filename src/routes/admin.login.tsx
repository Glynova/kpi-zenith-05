import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, RefreshCw, Shield, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { BackHeader, GroupCard, PrimaryButton, ShopLoadingState } from "@/components/shop-ui";
import { supabase } from "@/integrations/supabase/client";
import { PLATFORM_ADMIN_ROLE_META, type PlatformAdminRole } from "@/lib/admin-roles";
import { ADMIN_ROBOTS_META } from "@/lib/admin-route-security";
import { parseSafeAdminRedirect, sanitizeAdminRedirectParam } from "@/lib/auth-flow-helpers";
import {
  adminTeamAcceptInviteSignedIn,
  adminTeamAcceptInviteSignup,
  adminTeamLookupInvite,
} from "@/lib/admin-team.functions";
import { amIPlatformAdmin } from "@/lib/billing.functions";
import {
  getAdminAuthConfigStatus,
  recheckAdminAuthConfigStatus,
} from "@/lib/platform-auth.functions";
import { extractErrorMessage } from "@/lib/setup-helpers";
import { isSupabaseConfigured } from "@/lib/shop-store";

export const Route = createFileRoute("/admin/login")({
  head: () => ({
    meta: [{ title: "Daraven" }, ...ADMIN_ROBOTS_META.map((m) => ({ ...m }))],
  }),
  validateSearch: (search: Record<string, unknown>): { invite?: string; redirect?: string } => ({
    invite:
      typeof search.invite === "string" && search.invite.trim() ? search.invite.trim() : undefined,
    redirect: sanitizeAdminRedirectParam(search.redirect),
  }),
  component: AdminLoginPage,
});

type InviteLookupState =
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

function AdminLoginPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { invite: inviteToken, redirect: redirectTo } = Route.useSearch();

  // Standard staff sign-in state
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  // Invite onboarding state (when ?invite=<token> is present)
  const [inviteLoading, setInviteLoading] = useState(Boolean(inviteToken));
  const [invite, setInvite] = useState<InviteLookupState | null>(null);
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);
  const [fullName, setFullName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [existingPassword, setExistingPassword] = useState("");
  const [inviteSubmitting, setInviteSubmitting] = useState(false);

  // Server admin Supabase diagnostic state
  const [recheckingConfig, setRecheckingConfig] = useState(false);
  const [loginConfigError, setLoginConfigError] = useState<string | null>(null);
  const configQuery = useQuery({
    queryKey: ["admin", "config-status"],
    queryFn: () => getAdminAuthConfigStatus(),
    retry: false,
    staleTime: 30_000,
  });
  const configStatus = configQuery.data ?? null;
  const hasConfigDiagnostic = Boolean(
    configStatus &&
    (!configStatus.configured ||
      configStatus.keyKind === "publishable_mistake" ||
      configStatus.adminProbeStatus === "invalid_key" ||
      configStatus.adminProbeStatus === "unreachable"),
  );

  async function handleRecheckConfig() {
    setRecheckingConfig(true);
    try {
      const fresh = await recheckAdminAuthConfigStatus();
      queryClient.setQueryData(["admin", "config-status"], fresh);
      if (fresh.configured && fresh.adminProbeStatus === "ok") {
        setLoginConfigError(null);
        toast.success("Supabase admin connection verified.");
      }
    } catch {
      toast.error("Could not recheck Supabase server configuration.");
    } finally {
      setRecheckingConfig(false);
    }
  }

  function renderConfigDiagnosticBanner() {
    const message = loginConfigError ?? (hasConfigDiagnostic ? configStatus?.message : null);
    if (!message) return null;
    const isInvalidOrUnconfigured =
      Boolean(loginConfigError) ||
      !configStatus?.configured ||
      configStatus?.adminProbeStatus === "invalid_key";
    const keyItems = configStatus?.missingKeys ?? [];
    const keyLabel =
      configStatus?.keyKind === "publishable_mistake"
        ? "Publishable/anon key detected"
        : configStatus?.keyKind === "opaque_secret"
          ? "Secret key format (sb_secret_*)"
          : configStatus?.keyKind === "legacy_jwt"
            ? "Legacy service_role JWT"
            : null;

    return (
      <div
        role="alert"
        className={
          isInvalidOrUnconfigured
            ? "rounded-[12px] border border-amber-500/35 bg-amber-500/10 p-4 text-left"
            : "rounded-[12px] border border-border bg-card p-4 text-left"
        }
      >
        <div className="flex items-start gap-2.5">
          <AlertTriangle
            className={
              isInvalidOrUnconfigured
                ? "mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400"
                : "mt-0.5 size-4 shrink-0 text-primary"
            }
          />
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-xs font-semibold text-foreground">
              {configStatus?.adminProbeStatus === "invalid_key"
                ? "Admin server key needs attention"
                : !configStatus?.configured && configStatus
                  ? "Admin server configuration incomplete"
                  : "Admin connection issue"}
            </p>
            <p className="text-xs leading-relaxed text-muted-foreground">{message}</p>
            {keyItems.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {keyItems.map((name) => (
                  <span
                    key={name}
                    className="rounded-md border border-border bg-background px-2 py-0.5 font-mono text-[11px] font-medium text-foreground"
                  >
                    {name}
                  </span>
                ))}
              </div>
            )}
            {keyLabel && configStatus?.adminProbeStatus === "invalid_key" && (
              <p className="text-[11px] text-muted-foreground">Detected key type: {keyLabel}</p>
            )}
            <button
              type="button"
              onClick={() => void handleRecheckConfig()}
              disabled={recheckingConfig}
              className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-border bg-background px-3 text-xs font-semibold text-foreground transition hover:bg-muted/60 disabled:opacity-60"
            >
              <RefreshCw className={recheckingConfig ? "size-3 animate-spin" : "size-3"} />
              {recheckingConfig ? "Checking..." : "Retry check"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  useEffect(() => {
    if (!inviteToken) {
      setInviteLoading(false);
      setInvite(null);
      return;
    }

    let active = true;
    setInviteLoading(true);
    Promise.all([adminTeamLookupInvite({ data: { token: inviteToken } }), supabase.auth.getUser()])
      .then(([lookup, authRes]) => {
        if (!active) return;
        setInvite(lookup as InviteLookupState);
        if (lookup.valid && lookup.fullName) {
          setFullName(lookup.fullName);
        }
        setSignedInEmail(authRes.data.user?.email?.toLowerCase() ?? null);
      })
      .catch(() => {
        if (active) setInvite({ valid: false, status: "invalid" });
      })
      .finally(() => {
        if (active) setInviteLoading(false);
      });

    return () => {
      active = false;
    };
  }, [inviteToken]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoginConfigError(null);
    if (!isSupabaseConfigured()) {
      const msg =
        configStatus?.message ??
        "Supabase connection is not configured yet. Set SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, and SUPABASE_SERVICE_ROLE_KEY in Settings > Secrets.";
      setLoginConfigError(msg);
      toast.error(msg);
      return;
    }
    if (!email.trim() || !password) {
      toast.error("Please enter your staff email and password.");
      return;
    }
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      setLoading(false);
      toast.error(error.message);
      return;
    }
    try {
      const check = await amIPlatformAdmin();
      if (check.adminConfigIssue) {
        setLoading(false);
        setLoginConfigError(check.adminConfigIssue.message);
        toast.error(check.adminConfigIssue.message);
        return;
      }
      if (!check.isPlatformAdmin) {
        await supabase.auth.signOut();
        setLoading(false);
        toast.error("This account does not have platform admin access.");
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ["admin"] });
      setLoading(false);
      const parsedRedirect = parseSafeAdminRedirect(redirectTo);
      if (parsedRedirect) {
        navigate({
          to: parsedRedirect.to as never,
          ...(parsedRedirect.search ? { search: parsedRedirect.search as never } : {}),
          ...(parsedRedirect.hash ? { hash: parsedRedirect.hash } : {}),
          replace: true,
        });
      } else {
        navigate({ to: "/admin", replace: true });
      }
    } catch (err) {
      const message = extractErrorMessage(err, "Could not verify admin permissions.");
      const looksLikeConfigErr =
        /SUPABASE_|Settings > Secrets|invalid api key|invalid jwt|service role key/i.test(message);
      if (looksLikeConfigErr) {
        setLoginConfigError(message);
      } else {
        await supabase.auth.signOut().catch(() => {});
      }
      setLoading(false);
      toast.error(message);
    }
  }

  async function handleAcceptSignedIn() {
    if (!inviteToken) return;
    setInviteSubmitting(true);
    try {
      const res = await adminTeamAcceptInviteSignedIn({ data: { token: inviteToken } });
      if (!res.ok) {
        toast.error(res.message);
        setInviteSubmitting(false);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ["admin"] });
      toast.success(`Joined Daraven Admin as ${PLATFORM_ADMIN_ROLE_META[res.role].label}.`);
      navigate({ to: "/admin" });
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not accept admin invitation."));
      setInviteSubmitting(false);
    }
  }

  async function handleSignOutMismatch() {
    await supabase.auth.signOut();
    setSignedInEmail(null);
  }

  async function handleSignInAndAccept(e: React.FormEvent) {
    e.preventDefault();
    if (!inviteToken || !invite || !invite.valid) return;
    if (!existingPassword) {
      toast.error("Enter your password.");
      return;
    }
    setInviteSubmitting(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: invite.email,
        password: existingPassword,
      });
      if (error) {
        toast.error(error.message);
        setInviteSubmitting(false);
        return;
      }
      const res = await adminTeamAcceptInviteSignedIn({ data: { token: inviteToken } });
      if (!res.ok) {
        toast.error(res.message);
        setInviteSubmitting(false);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ["admin"] });
      toast.success(`Joined Daraven Admin as ${PLATFORM_ADMIN_ROLE_META[res.role].label}.`);
      navigate({ to: "/admin" });
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not sign in and accept invite."));
      setInviteSubmitting(false);
    }
  }

  async function handleSignupAndAccept(e: React.FormEvent) {
    e.preventDefault();
    if (!inviteToken || !invite || !invite.valid) return;
    if (!fullName.trim()) {
      toast.error("Enter your full name.");
      return;
    }
    if (newPassword.length < 8) {
      toast.error("Use at least 8 characters for your password.");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("Passwords do not match.");
      return;
    }
    setInviteSubmitting(true);
    try {
      const res = await adminTeamAcceptInviteSignup({
        data: {
          token: inviteToken,
          email: invite.email,
          password: newPassword,
          fullName: fullName.trim(),
        },
      });
      if (!res.ok) {
        toast.error(res.message);
        setInviteSubmitting(false);
        return;
      }
      await supabase.auth.setSession({
        access_token: res.session.access_token,
        refresh_token: res.session.refresh_token,
      });
      await queryClient.invalidateQueries({ queryKey: ["admin"] });
      toast.success(`Welcome to Daraven Admin (${PLATFORM_ADMIN_ROLE_META[res.role].label}).`);
      navigate({ to: "/admin" });
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not create account and join Admin Portal."));
      setInviteSubmitting(false);
    }
  }

  if (inviteToken) {
    if (inviteLoading) {
      return (
        <div className="min-h-dvh bg-background px-5 py-7 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-10">
          <div className="mx-auto w-full max-w-[440px]">
            <ShopLoadingState label="Checking your Admin Portal invitation..." />
          </div>
        </div>
      );
    }

    const validInvite = invite?.valid ? invite : null;
    const emailMatchesSignedIn =
      Boolean(validInvite) &&
      Boolean(signedInEmail) &&
      signedInEmail === validInvite?.email.toLowerCase();

    return (
      <div className="min-h-dvh bg-background px-5 py-7 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-10">
        <div className="mx-auto w-full max-w-[440px] space-y-4">
          <BackHeader
            title="Admin sign in"
            subtitle="Set up your password or sign in to open Daraven Admin."
            backTo="/"
          />

          {renderConfigDiagnosticBanner()}

          {!validInvite ? (
            <GroupCard className="space-y-4 p-6 text-center">
              <div className="mx-auto grid size-14 place-items-center rounded-[12px] bg-navy text-gold">
                <Shield className="size-6" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-display text-lg font-bold text-foreground">
                  {invite?.status === "expired"
                    ? "This admin invite has expired"
                    : invite?.status === "accepted"
                      ? "Invite already used"
                      : invite?.status === "revoked"
                        ? "This admin invite was revoked"
                        : "Admin invitation not found"}
                </h2>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Ask a Superadmin for a fresh invitation link, or sign in with your existing staff
                  account.
                </p>
              </div>
              <PrimaryButton
                type="button"
                onClick={() => navigate({ to: "/admin/login", search: {}, replace: true })}
              >
                Go to Admin sign in
              </PrimaryButton>
            </GroupCard>
          ) : (
            <>
              <GroupCard className="space-y-4 p-5 sm:p-6">
                <div className="flex items-start gap-3">
                  <div className="grid size-11 shrink-0 place-items-center rounded-[10px] bg-navy text-gold">
                    <ShieldCheck className="size-5" />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <h2 className="font-display text-base font-bold text-foreground">
                      Join Daraven Admin Portal
                    </h2>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                      <span className="font-medium text-foreground">{validInvite.email}</span>
                      <span aria-hidden="true">·</span>
                      <span>{PLATFORM_ADMIN_ROLE_META[validInvite.role].label}</span>
                    </div>
                    <span className="block text-xs leading-relaxed text-muted-foreground">
                      {PLATFORM_ADMIN_ROLE_META[validInvite.role].description}
                    </span>
                  </div>
                </div>

                {emailMatchesSignedIn ? (
                  <div className="space-y-3 border-t border-border pt-4">
                    <p className="text-xs text-muted-foreground">
                      Signed in as <strong className="text-foreground">{signedInEmail}</strong>.
                      Confirm below to activate your admin access.
                    </p>
                    <PrimaryButton
                      type="button"
                      disabled={inviteSubmitting}
                      onClick={() => void handleAcceptSignedIn()}
                    >
                      {inviteSubmitting ? "Activating access..." : "Accept & open Admin Portal"}
                    </PrimaryButton>
                  </div>
                ) : signedInEmail ? (
                  <div className="space-y-3 border-t border-border pt-4">
                    <p className="text-xs leading-relaxed text-amber-700 dark:text-amber-300">
                      Currently signed in as <strong>{signedInEmail}</strong>. Sign out first to
                      continue as <strong>{validInvite.email}</strong>.
                    </p>
                    <PrimaryButton type="button" onClick={() => void handleSignOutMismatch()}>
                      Sign out & continue as {validInvite.email}
                    </PrimaryButton>
                  </div>
                ) : validInvite.hasAccount ? (
                  <form
                    onSubmit={handleSignInAndAccept}
                    className="space-y-3 border-t border-border pt-4"
                  >
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-foreground">
                        Account password for {validInvite.email}
                      </span>
                      <input
                        type="password"
                        required
                        autoComplete="current-password"
                        value={existingPassword}
                        onChange={(e) => setExistingPassword(e.target.value)}
                        placeholder="Enter your password"
                        className="h-12 w-full rounded-[10px] border border-border bg-input-bg px-4 text-sm text-foreground"
                      />
                    </label>
                    <PrimaryButton type="submit" disabled={inviteSubmitting}>
                      {inviteSubmitting ? "Signing in..." : "Sign in & open Admin Portal"}
                    </PrimaryButton>
                  </form>
                ) : (
                  <form
                    onSubmit={handleSignupAndAccept}
                    className="space-y-3 border-t border-border pt-4"
                  >
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-foreground">Full name</span>
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Enter your full name"
                        className="h-12 w-full rounded-[10px] border border-border bg-input-bg px-4 text-sm text-foreground"
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-foreground">Create password</span>
                      <input
                        type="password"
                        required
                        minLength={8}
                        autoComplete="new-password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="At least 8 characters"
                        className="h-12 w-full rounded-[10px] border border-border bg-input-bg px-4 text-sm text-foreground"
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold text-foreground">
                        Confirm password
                      </span>
                      <input
                        type="password"
                        required
                        minLength={8}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter your password"
                        className="h-12 w-full rounded-[10px] border border-border bg-input-bg px-4 text-sm text-foreground"
                      />
                    </label>
                    <PrimaryButton type="submit" disabled={inviteSubmitting}>
                      {inviteSubmitting
                        ? "Creating password..."
                        : "Create password & open Admin Portal"}
                    </PrimaryButton>
                  </form>
                )}
              </GroupCard>

              <div className="text-center">
                <button
                  type="button"
                  onClick={() => navigate({ to: "/admin/login", search: {}, replace: true })}
                  className="text-xs font-medium text-muted-foreground hover:text-foreground hover:underline"
                >
                  Use standard staff sign in instead
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-background px-5 py-7 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-10">
      <div className="mx-auto w-full max-w-[440px] space-y-4">
        <BackHeader title="Admin sign in" subtitle="For Daraven platform staff only." backTo="/" />
        {renderConfigDiagnosticBanner()}
        <form onSubmit={handleLogin} className="space-y-4">
          <GroupCard className="space-y-4 p-5 sm:p-6">
            <div className="mx-auto grid size-14 place-items-center rounded-[12px] bg-navy text-gold">
              <Shield className="size-6" />
            </div>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Staff email"
              className="h-12 w-full rounded-[10px] border border-border bg-input-bg px-4 text-sm text-foreground"
            />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              className="h-12 w-full rounded-[10px] border border-border bg-input-bg px-4 text-sm text-foreground"
            />
          </GroupCard>
          <PrimaryButton type="submit" disabled={loading}>
            {loading ? "Signing in..." : "Open Admin"}
          </PrimaryButton>
        </form>
      </div>
    </div>
  );
}

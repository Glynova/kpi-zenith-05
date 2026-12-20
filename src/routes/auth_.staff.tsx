import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Building2,
  Eye,
  EyeOff,
  KeyRound,
  WifiOff,
} from "lucide-react";
import { toast } from "sonner";

import { BackHeader, PrimaryButton } from "@/components/shop-ui";
import { supabase } from "@/integrations/supabase/client";
import { loadOfflineAuthUser, type OfflineAuthUser } from "@/lib/offline-store";
import { postAuthDestination } from "@/lib/post-auth";
import { useOnlineStatus } from "@/lib/pwa";
import { isSupabaseConfigured } from "@/lib/shop-store";
import { buildPublicPageHead } from "@/lib/seo";
import {
  formatAppRoleLabel,
  normalizeStaffLoginEmail,
  verifyPreviewStaffEmailPin,
  type StaffLoginResult,
  type StaffWorkspaceOption,
} from "@/lib/staff-auth";
import { staffPinSignIn } from "@/lib/staff-auth.functions";
import { sanitizeStaffPinInput, saveActivePosCashier, validateStaffPin } from "@/lib/staff-pins";
import { loadLocalPreviewShop, signInLocalPreviewUser } from "@/lib/tax/local-fallback";
import { broadcastBusinessSwitch, evictTenantCaches } from "@/lib/tenant-isolation";

const PREVIEW_ATTEMPT_KEY = "daraven:preview:staff-login-attempts";

export const Route = createFileRoute("/auth_/staff")({
  head: () =>
    buildPublicPageHead({
      title: "Staff PIN Sign In — Daraven ERP & POS",
      description:
        "Sign in directly to your assigned store register or time clock using your work email and staff PIN.",
      path: "/auth/staff",
    }),
  component: StaffLoginPage,
});

function readPreviewAttempts(): Record<
  string,
  { failedAttempts: number; lockedUntil: string | null }
> {
  try {
    const raw = window.localStorage.getItem(PREVIEW_ATTEMPT_KEY);
    return raw
      ? (JSON.parse(raw) as Record<string, { failedAttempts: number; lockedUntil: string | null }>)
      : {};
  } catch {
    return {};
  }
}

function writePreviewAttempt(
  emailKey: string,
  next: { failedAttempts: number; lockedUntil: string | null },
) {
  try {
    const all = readPreviewAttempts();
    all[emailKey] = next;
    window.localStorage.setItem(PREVIEW_ATTEMPT_KEY, JSON.stringify(all));
  } catch {
    // ignore storage errors
  }
}

function StaffLoginPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const configured = isSupabaseConfigured();

  const [email, setEmail] = useState("");
  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [workspaces, setWorkspaces] = useState<StaffWorkspaceOption[] | null>(null);
  const [cachedUser, setCachedUser] = useState<OfflineAuthUser | null>(null);
  const isOnline = useOnlineStatus();

  useEffect(() => {
    let active = true;
    void loadOfflineAuthUser().then(async (u) => {
      if (!active) return;
      setCachedUser(u);
      if (u?.id && configured && !isOnline) {
        const dest = await postAuthDestination();
        if (active) {
          void navigate({ to: dest, replace: true });
        }
      }
    });
    return () => {
      active = false;
    };
  }, [configured, isOnline, navigate]);

  async function finalizeStaffSession(
    result: Extract<StaffLoginResult, { status: "authenticated" }>,
  ) {
    if (configured) {
      if (!result.session?.access_token || !result.session?.refresh_token) {
        throw new Error("Could not establish staff sign-in session.");
      }
      const { error: sessionErr } = await supabase.auth.setSession({
        access_token: result.session.access_token,
        refresh_token: result.session.refresh_token,
      });
      if (sessionErr) {
        throw new Error(sessionErr.message || "Could not establish staff sign-in session.");
      }
    } else {
      signInLocalPreviewUser({
        email: normalizeStaffLoginEmail(email),
        name: result.fullName,
        role: result.role,
        userId: `preview-staff-${result.employeeId}`,
        forceCompleted: true,
      });
    }

    saveActivePosCashier(result.businessId, {
      employeeId: result.employeeId,
      name: result.fullName,
      role: result.staffRole,
      switchedAt: new Date().toISOString(),
    });
    evictTenantCaches(queryClient, result.businessId);
    broadcastBusinessSwitch(result.businessId);
    await queryClient.invalidateQueries({ queryKey: ["memberships"] });

    if (result.redirectTo === "/time-clock") {
      toast.success(`Signed in as ${result.fullName}. Ready to clock in or out.`);
      await navigate({
        to: "/time-clock",
        replace: true,
      });
      return;
    }

    toast.success(`Signed in as ${result.fullName}. Ready for Time-in.`);
    await navigate({
      to: "/time-clock",
      search: { next: result.redirectTo },
      replace: true,
    });
  }

  async function submitCredentials(selectedBusinessId?: string) {
    setAuthError(null);
    const cleanEmail = normalizeStaffLoginEmail(email);
    const cleanPin = sanitizeStaffPinInput(pin);

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      const msg = "Please enter your work email address.";
      setAuthError(msg);
      toast.error(msg);
      return;
    }

    const pinErr = validateStaffPin(cleanPin, { required: true });
    if (pinErr) {
      setAuthError(pinErr);
      toast.error(pinErr);
      return;
    }

    setSubmitting(true);
    try {
      let result: StaffLoginResult;
      if (!configured) {
        const localShop = loadLocalPreviewShop();
        const attempts = readPreviewAttempts();
        const outcome = verifyPreviewStaffEmailPin({
          email: cleanEmail,
          pin: cleanPin,
          businessId: selectedBusinessId,
          attempt: attempts[cleanEmail],
          shops: [
            {
              businessId: localShop.businessId,
              shopName: localShop.shopName,
              staff: localShop.staff ?? [],
              credentials: localShop.staffPinCredentials ?? [],
            },
          ],
        });
        writePreviewAttempt(cleanEmail, outcome.nextAttempt);
        result = outcome.result;
      } else {
        result = await staffPinSignIn({
          data: {
            email: cleanEmail,
            pin: cleanPin,
            ...(selectedBusinessId ? { businessId: selectedBusinessId } : {}),
          },
        });
      }

      if (result.status === "error") {
        setAuthError(result.message);
        toast.error(result.message);
        return;
      }

      if (result.status === "choose_workspace") {
        setWorkspaces(result.workspaces);
        return;
      }

      await finalizeStaffSession(result);
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : "Could not sign in with your staff PIN. Please try again.";
      setAuthError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }

  function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    void submitCredentials();
  }

  return (
    <div className="public-jakarta min-h-dvh bg-background px-5 pb-[max(1.75rem,env(safe-area-inset-bottom))] pt-7 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-10">
      <div className="mx-auto w-full max-w-[440px]">
        <BackHeader
          title={workspaces ? "Choose workspace" : "Staff sign in"}
          subtitle={
            workspaces
              ? "Select the business you are clocking into."
              : "Enter your work email and PIN to open your assigned workspace."
          }
          backTo="/auth"
        />

        {!isOnline && configured && (
          <div className="mb-4 space-y-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs font-medium text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-200">
            <div className="flex items-start gap-3">
              <WifiOff className="mt-0.5 size-4 shrink-0" />
              <span>
                {cachedUser
                  ? `You're offline. Open the saved workspace for ${cachedUser.name || cachedUser.email} on this device, or reconnect to verify a new PIN.`
                  : "You're offline. Connect to WiFi or mobile data to verify your staff PIN."}
              </span>
            </div>
            {cachedUser && (
              <PrimaryButton
                type="button"
                onClick={() => {
                  void postAuthDestination().then((dest) => {
                    void navigate({ to: dest, replace: true });
                  });
                }}
              >
                Open saved workspace offline
              </PrimaryButton>
            )}
          </div>
        )}

        {!configured && (
          <div className="mb-4 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs font-medium text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <span>
              Local preview mode is active. Staff added with an email and PIN in Staff settings can
              sign in here.
            </span>
          </div>
        )}

        {workspaces ? (
          <div className="space-y-4 rounded-[24px] bg-card p-5 shadow-xs ring-1 ring-border sm:p-6">
            {authError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-2xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs font-medium text-destructive"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <span>{authError}</span>
              </div>
            )}

            <div className="space-y-2.5">
              {workspaces.map((ws) => (
                <button
                  key={ws.businessId}
                  type="button"
                  disabled={submitting}
                  onClick={() => void submitCredentials(ws.businessId)}
                  className="flex w-full items-center justify-between gap-3 rounded-2xl border border-border bg-background px-4 py-3.5 text-left transition-colors hover:border-primary/60 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-secondary text-primary">
                      <Building2 className="size-5" />
                    </div>
                    <div className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-foreground">
                        {ws.businessName}
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                        {ws.fullName} · {formatAppRoleLabel(ws.role)}
                      </span>
                    </div>
                  </div>
                  <ArrowRight className="size-4 shrink-0 text-muted-foreground" />
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={submitting}
              onClick={() => {
                setWorkspaces(null);
                setAuthError(null);
              }}
              className="block w-full pt-1 text-center text-xs font-semibold text-primary hover:underline dark:text-blue-400"
            >
              Use another email or PIN
            </button>
          </div>
        ) : (
          <form
            onSubmit={handleFormSubmit}
            className="space-y-4 rounded-[24px] bg-card p-5 shadow-xs ring-1 ring-border sm:p-6"
          >
            {authError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-2xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs font-medium text-destructive"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <span>{authError}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="staff-login-email" className="text-sm font-semibold text-foreground">
                Work email
              </label>
              <input
                id="staff-login-email"
                type="email"
                autoComplete="email"
                autoFocus
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (authError) setAuthError(null);
                }}
                placeholder="staff@company.com"
                className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-base text-foreground focus:border-primary focus:bg-card focus:outline-none sm:text-[15px]"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="staff-login-pin" className="text-sm font-semibold text-foreground">
                Staff PIN (4–6 digits)
              </label>
              <div className="relative">
                <input
                  id="staff-login-pin"
                  type={showPin ? "text" : "password"}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={pin}
                  onChange={(e) => {
                    setPin(sanitizeStaffPinInput(e.target.value));
                    if (authError) setAuthError(null);
                  }}
                  placeholder="Enter your 4 to 6 digit PIN"
                  className="h-12 w-full rounded-2xl border border-border bg-input-bg pl-4 pr-12 text-base font-bold tracking-[0.25em] tabular-nums text-foreground placeholder:font-normal placeholder:tracking-normal focus:border-primary focus:bg-card focus:outline-none sm:text-[15px]"
                />
                <button
                  type="button"
                  onClick={() => setShowPin((v) => !v)}
                  aria-label={showPin ? "Hide PIN" : "Show PIN"}
                  className="absolute right-1 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-xl text-muted-foreground hover:text-foreground"
                >
                  {showPin ? <EyeOff className="size-4.5" /> : <Eye className="size-4.5" />}
                </button>
              </div>
            </div>

            <PrimaryButton type="submit" disabled={submitting}>
              <KeyRound className="mr-1.5 size-4" />
              {submitting ? "Opening workspace..." : "Open my workspace"}
            </PrimaryButton>

            <div className="border-t border-border pt-3 text-center">
              <span className="text-xs text-muted-foreground">
                Business owner or manager?{" "}
                <Link
                  to="/auth"
                  className="font-semibold text-primary hover:underline dark:text-blue-400"
                >
                  Sign in with password
                </Link>
              </span>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

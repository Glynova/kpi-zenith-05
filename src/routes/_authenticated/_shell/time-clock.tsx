import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  RotateCcw,
  ScanBarcode,
  Volume2,
  VolumeX,
} from "lucide-react";
import { toast } from "sonner";

import {
  BackHeader,
  GroupCard,
  PageStage,
  PrimaryButton,
  ShopLoadingState,
} from "@/components/shop-ui";
import { StaffAvatar } from "@/components/staff-avatar";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import {
  DEFAULT_SCANNER_CONFIG,
  playScanTone,
  useHardwareBarcodeScanner,
} from "@/lib/barcode-scanner";
import {
  type AttendanceShiftRecord,
  canonicalEmployeeIdKey,
  computeShiftDurationMs,
  formatShiftClockTime,
  formatShiftDuration,
  normalizeEmployeeId,
  resolveCurrentStaffMember,
} from "@/lib/employee-id";
import { useBusiness } from "@/lib/business-context";
import { canAccessRoute } from "@/lib/permissions";
import { useShopStore, type StaffMember } from "@/lib/shop-store";
import { useLiveClockMs } from "@/lib/use-live-clock";
import {
  isManagementWorkspaceRole,
  isRegularTimeClockOnly,
  resolveStaffHomeRoute,
  shouldAutoRedirectAfterTimeIn,
} from "@/lib/staff-auth";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { cn } from "@/lib/utils";

type ShiftFilter = "all" | "on_shift" | "off_today";

type LastScanBanner = {
  employeeId: string;
  employeeCode: string;
  fullName: string;
  role: string;
  action: "time_in" | "time_out";
  timestampIso: string;
  shiftId?: string;
  durationMs?: number;
  source: "manual" | "scanner";
};

function sanitizeInternalNextRoute(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return undefined;
  }
  return trimmed;
}

function labelForWorkspaceRoute(path: string): string {
  if (path.startsWith("/cashier-home")) return "Cashier Home";
  if (path.startsWith("/pos")) return "POS";
  if (path.startsWith("/stock")) return "Stock";
  if (path.startsWith("/employees")) return "Staff";
  if (path.startsWith("/attendance")) return "Employee Payslips";
  if (path.startsWith("/dashboard")) return "Home";
  return "workspace";
}

export const Route = createFileRoute("/_authenticated/_shell/time-clock")({
  validateSearch: (search: Record<string, unknown>): { next?: string } => {
    const next = sanitizeInternalNextRoute(search.next);
    return next ? { next } : {};
  },
  component: TimeClockPage,
});

function TimeClockPage() {
  const navigate = useNavigate();
  const { next: requestedNext } = Route.useSearch();
  const { role: bizRole, userId } = useBusiness();
  const { state, loading, clockByEmployeeId, toggleClockIn, undoAttendanceScan } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();

  const activeRole = bizRole ?? state.businessRole;
  const showManagementControls = isManagementWorkspaceRole(activeRole);

  const [employeeIdInput, setEmployeeIdInput] = useState("");
  const [scannerEnabled, setScannerEnabled] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [busy, setBusy] = useState(false);
  const [undoBusy, setUndoBusy] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [lastScan, setLastScan] = useState<LastScanBanner | null>(null);
  const [shiftFilter, setShiftFilter] = useState<ShiftFilter>("all");
  const nowMs = useLiveClockMs(1000, true);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const busyRef = useRef(false);
  const lastInputKeyMsRef = useRef<number | null>(null);
  const redirectTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current !== null) {
        window.clearTimeout(redirectTimerRef.current);
        redirectTimerRef.current = null;
      }
    };
  }, []);

  const continueRoute = useMemo(() => {
    const role = activeRole ?? "employee";
    if (requestedNext && canAccessRoute(role, requestedNext)) {
      return requestedNext;
    }
    return resolveStaffHomeRoute(role);
  }, [activeRole, requestedNext]);

  const workspaceLabel = useMemo(() => labelForWorkspaceRoute(continueRoute), [continueRoute]);

  const signedInStaff = useMemo(
    () =>
      resolveCurrentStaffMember({
        staff: state.staff,
        activeCashierEmployeeId: state.activePosCashier?.employeeId,
        userEmail: state.userEmail,
        userId,
      }),
    [state.activePosCashier?.employeeId, state.staff, state.userEmail, userId],
  );

  const isRegularOnly = isRegularTimeClockOnly({
    workspaceRole: activeRole,
    staffRole: signedInStaff?.role ?? state.activePosCashier?.role,
  });

  const handleClockSubmission = useCallback(
    async (rawCode: string, source: "manual" | "scanner") => {
      if (busyRef.current) return;
      if (isReadOnly) {
        setScanError(SUBSCRIPTION_READ_ONLY_ERROR);
        if (soundEnabled) playScanTone("error");
        toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
        return;
      }

      const cleanCode = normalizeEmployeeId(rawCode);
      if (!cleanCode) {
        const msg = "Scan a barcode or enter an Employee ID number.";
        setScanError(msg);
        if (soundEnabled) playScanTone("error");
        return;
      }

      if (isRegularOnly) {
        const ownKey = canonicalEmployeeIdKey(signedInStaff?.employeeCode);
        if (!signedInStaff || !ownKey || canonicalEmployeeIdKey(cleanCode) !== ownKey) {
          const msg = "Regular accounts can only clock in or out for their own profile.";
          setScanError(msg);
          if (soundEnabled) playScanTone("error");
          toast.error(msg);
          return;
        }
      }

      busyRef.current = true;
      setBusy(true);
      setScanError(null);
      let redirectingToCashierHome = false;
      try {
        const res = await clockByEmployeeId(cleanCode, source);
        if (soundEnabled) playScanTone("success");
        setLastScan({
          employeeId: res.staff.id,
          employeeCode: res.staff.employeeCode || cleanCode,
          fullName: res.staff.name,
          role: res.staff.role,
          action: res.action,
          timestampIso: res.timestampIso,
          shiftId: res.shiftId,
          durationMs: res.durationMs,
          source,
        });
        setEmployeeIdInput("");
        toast.success(
          res.action === "time_in"
            ? `${res.staff.name} timed in at ${formatShiftClockTime(res.timestampIso)}`
            : `${res.staff.name} timed out (${formatShiftDuration(res.durationMs ?? 0)})`,
        );

        if (shouldAutoRedirectAfterTimeIn(activeRole, res.action)) {
          redirectingToCashierHome = true;
          if (redirectTimerRef.current !== null) {
            window.clearTimeout(redirectTimerRef.current);
          }
          const cashierHome = resolveStaffHomeRoute("cashier");
          redirectTimerRef.current = window.setTimeout(() => {
            redirectTimerRef.current = null;
            void navigate({ to: cashierHome as never, replace: true });
          }, 600);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Could not record Employee ID scan.";
        setScanError(msg);
        if (soundEnabled) playScanTone("error");
        toast.error(msg);
      } finally {
        busyRef.current = false;
        setBusy(false);
        if (!redirectingToCashierHome) {
          window.setTimeout(() => {
            inputRef.current?.focus();
          }, 40);
        }
      }
    },
    [
      activeRole,
      clockByEmployeeId,
      isReadOnly,
      isRegularOnly,
      navigate,
      signedInStaff,
      soundEnabled,
    ],
  );

  const handleOwnAccountToggle = useCallback(async () => {
    if (busyRef.current || !signedInStaff) return;
    if (isReadOnly) {
      setScanError(SUBSCRIPTION_READ_ONLY_ERROR);
      if (soundEnabled) playScanTone("error");
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }

    busyRef.current = true;
    setBusy(true);
    setScanError(null);
    try {
      const outcome = await toggleClockIn(signedInStaff.id, { source: "manual" });
      if (soundEnabled) playScanTone("success");
      setLastScan({
        employeeId: signedInStaff.id,
        employeeCode: signedInStaff.employeeCode || "Self",
        fullName: signedInStaff.name,
        role: signedInStaff.role,
        action: outcome.action,
        timestampIso: outcome.timestampIso,
        shiftId: outcome.shiftId,
        durationMs: outcome.durationMs,
        source: "manual",
      });
      toast.success(
        outcome.action === "time_in"
          ? `${signedInStaff.name} timed in at ${formatShiftClockTime(outcome.timestampIso)}`
          : `${signedInStaff.name} timed out (${formatShiftDuration(outcome.durationMs ?? 0)})`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not update your shift.";
      setScanError(msg);
      if (soundEnabled) playScanTone("error");
      toast.error(msg);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [isReadOnly, signedInStaff, soundEnabled, toggleClockIn]);

  useHardwareBarcodeScanner({
    enabled: scannerEnabled && !loading,
    allowInsideInputs: false,
    config: {
      ...DEFAULT_SCANNER_CONFIG,
      enabled: scannerEnabled,
      suffix: "both",
      maxInterKeyMs: 75,
      minLength: 2,
      soundEnabled,
    },
    onScan: (result) => {
      void handleClockSubmission(result.code, "scanner");
    },
  });

  async function handleUndoLastScan() {
    if (!lastScan || undoBusy) return;
    setUndoBusy(true);
    try {
      await undoAttendanceScan({
        employeeId: lastScan.employeeId,
        action: lastScan.action,
        shiftId: lastScan.shiftId,
      });
      toast.success(
        `Undid ${lastScan.action === "time_in" ? "Time-in" : "Time-out"} for ${lastScan.fullName}.`,
      );
      setLastScan(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not undo scan.");
    } finally {
      setUndoBusy(false);
      inputRef.current?.focus();
    }
  }

  const todayStr = new Date(nowMs).toISOString().slice(0, 10);

  const shiftSummaries = useMemo(() => {
    const byEmp = new Map<
      string,
      {
        openShift: AttendanceShiftRecord | null;
        todayCompletedMs: number;
        todayShiftsCount: number;
        lastTimeIn: string | null;
        lastTimeOut: string | null;
      }
    >();

    for (const log of state.attendanceLogs) {
      const existing = byEmp.get(log.employeeId) ?? {
        openShift: null,
        todayCompletedMs: 0,
        todayShiftsCount: 0,
        lastTimeIn: null,
        lastTimeOut: null,
      };
      if (log.timeIn && !log.timeOut && !existing.openShift) {
        existing.openShift = log;
      }
      if (log.workDate === todayStr && log.timeIn) {
        existing.todayShiftsCount += 1;
        if (!existing.lastTimeIn) existing.lastTimeIn = log.timeIn;
        if (!existing.lastTimeOut && log.timeOut) existing.lastTimeOut = log.timeOut;
        if (log.timeOut) {
          existing.todayCompletedMs += computeShiftDurationMs(log.timeIn, log.timeOut, nowMs);
        }
      }
      byEmp.set(log.employeeId, existing);
    }
    return byEmp;
  }, [state.attendanceLogs, todayStr, nowMs]);

  const onShiftCount = state.staff.filter((s) => s.status === "On shift").length;
  const completedTodayCount = state.staff.filter((s) => {
    const summary = shiftSummaries.get(s.id);
    return Boolean(summary && summary.todayCompletedMs > 0 && s.status !== "On shift");
  }).length;
  const staffWithIdCount = state.staff.filter((s) => Boolean(s.employeeCode)).length;

  const filteredStaff = useMemo(() => {
    return state.staff.filter((st) => {
      if (shiftFilter === "on_shift") return st.status === "On shift";
      if (shiftFilter === "off_today") return st.status !== "On shift";
      return true;
    });
  }, [shiftFilter, state.staff]);

  if (loading) {
    return (
      <PageStage size="wide">
        <BackHeader title="Time clock" backTo={continueRoute} />
        <ShopLoadingState />
      </PageStage>
    );
  }

  const nowDate = new Date(nowMs);
  const clockFormatted = nowDate.toLocaleTimeString("en-PH", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const dateFormatted = nowDate.toLocaleDateString("en-PH", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });

  function renderShiftSubtitle(st: StaffMember) {
    const summary = shiftSummaries.get(st.id);
    const activeStart = summary?.openShift?.timeIn ?? null;
    const elapsedMs = activeStart ? computeShiftDurationMs(activeStart, null, nowMs) : 0;

    return (
      <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
        <span>{st.role}</span>
        {st.employeeCode ? (
          <>
            <span aria-hidden="true">·</span>
            <span className="font-mono font-semibold tabular-nums text-foreground">
              {st.employeeCode}
            </span>
          </>
        ) : (
          <>
            <span aria-hidden="true">·</span>
            <span>No ID assigned</span>
          </>
        )}
        {st.status === "On shift" && activeStart ? (
          <>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums text-foreground">
              In {formatShiftClockTime(activeStart)} ({formatShiftDuration(elapsedMs)})
            </span>
          </>
        ) : summary?.todayCompletedMs ? (
          <>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              Today {formatShiftDuration(summary.todayCompletedMs)}
            </span>
          </>
        ) : null}
      </span>
    );
  }

  const signedInSummary = signedInStaff ? shiftSummaries.get(signedInStaff.id) : undefined;
  const signedInActiveStart = signedInSummary?.openShift?.timeIn ?? null;
  const signedInElapsedMs = signedInActiveStart
    ? computeShiftDurationMs(signedInActiveStart, null, nowMs)
    : 0;

  return (
    <PageStage size={isRegularOnly ? "balanced" : "wide"}>
      <BackHeader
        title="Time clock"
        subtitle={state.shopName || "Staff shift terminal"}
        backTo={isRegularOnly ? undefined : continueRoute}
        hideBack={isRegularOnly}
        right={
          showManagementControls ? (
            <PrimaryButton inline onClick={() => void navigate({ to: continueRoute as never })}>
              <span>Continue to {workspaceLabel}</span>
              <ArrowRight className="ml-1.5 size-4" />
            </PrimaryButton>
          ) : undefined
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="record staff time in or time out" />

      {(showManagementControls || isRegularOnly) && signedInStaff && (
        <GroupCard className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <StaffAvatar
              name={signedInStaff.name}
              avatarUrl={signedInStaff.avatarUrl}
              defaultAvatar={signedInStaff.defaultAvatar}
              seed={signedInStaff.id}
              size="md"
              className={
                signedInStaff.status === "On shift"
                  ? "ring-2 ring-emerald-500/70 ring-offset-2 ring-offset-card"
                  : undefined
              }
            />
            <div>
              <div className="text-sm font-bold text-foreground">
                Signed in as {signedInStaff.name}
              </div>
              <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                <span>{signedInStaff.role}</span>
                {signedInStaff.employeeCode ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono font-semibold tabular-nums text-foreground">
                      {signedInStaff.employeeCode}
                    </span>
                  </>
                ) : null}
                <span aria-hidden="true">·</span>
                <span
                  className={cn(
                    "font-semibold",
                    signedInStaff.status === "On shift" ? "text-[#16A34A]" : "text-[#D97706]",
                  )}
                >
                  {signedInStaff.status === "On shift" ? "Currently on shift" : "Off shift"}
                </span>
                {signedInStaff.status === "On shift" && signedInActiveStart ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums text-foreground">
                      In {formatShiftClockTime(signedInActiveStart)} (
                      {formatShiftDuration(signedInElapsedMs)})
                    </span>
                  </>
                ) : signedInSummary?.todayCompletedMs ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      Today {formatShiftDuration(signedInSummary.todayCompletedMs)}
                    </span>
                  </>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isReadOnly && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleOwnAccountToggle()}
                className={cn(
                  "inline-flex h-10 shrink-0 items-center justify-center rounded-xl px-4 text-xs font-bold whitespace-nowrap transition disabled:opacity-50",
                  signedInStaff.status === "On shift"
                    ? "border border-border bg-card text-foreground hover:bg-muted"
                    : "bg-[#16A34A] text-white hover:bg-[#15803D]",
                )}
              >
                {signedInStaff.status === "On shift" ? "Time out my shift" : "Time in my shift"}
              </button>
            )}
            {showManagementControls && (
              <button
                type="button"
                onClick={() => void navigate({ to: continueRoute as never })}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-border bg-card px-4 text-xs font-bold text-foreground whitespace-nowrap transition hover:bg-muted"
              >
                <span>Open {workspaceLabel}</span>
                <ArrowRight className="size-3.5" />
              </button>
            )}
          </div>
        </GroupCard>
      )}

      <div
        className={cn(
          "grid gap-5 lg:items-start",
          !isRegularOnly && "lg:grid-cols-[1.05fr_0.95fr]",
        )}
      >
        {/* Left: ID & Barcode Scanner Terminal */}
        <div className="space-y-4">
          <GroupCard className="p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-divider pb-4">
              <div>
                <div className="text-xs font-semibold text-muted-foreground">{dateFormatted}</div>
                <div className="mt-1 font-mono text-3xl font-extrabold tracking-tight tabular-nums text-foreground sm:text-4xl">
                  {clockFormatted}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setScannerEnabled((v) => !v)}
                  className={cn(
                    "inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-bold whitespace-nowrap transition",
                    scannerEnabled
                      ? "border-primary/40 bg-primary/10 text-primary dark:text-blue-300"
                      : "border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  <ScanBarcode className="size-3.5" />
                  {scannerEnabled ? "Scanner active" : "Scanner paused"}
                </button>
                <button
                  type="button"
                  aria-label={soundEnabled ? "Mute scan beep" : "Unmute scan beep"}
                  onClick={() => setSoundEnabled((v) => !v)}
                  className="grid size-9 place-items-center rounded-lg border border-border bg-card text-muted-foreground transition hover:bg-muted hover:text-foreground"
                >
                  {soundEnabled ? (
                    <Volume2 className="size-4 text-primary" />
                  ) : (
                    <VolumeX className="size-4" />
                  )}
                </button>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleClockSubmission(employeeIdInput, "manual");
              }}
              className="mt-5 space-y-3"
            >
              <label
                htmlFor="time-clock-employee-id"
                className="block text-sm font-bold text-foreground"
              >
                Scan barcode or enter Employee ID
              </label>
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <div className="relative flex-1">
                  <ScanBarcode className="pointer-events-none absolute left-3.5 top-1/2 size-4.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    ref={inputRef}
                    id="time-clock-employee-id"
                    type="text"
                    autoFocus
                    autoComplete="off"
                    disabled={busy || isReadOnly}
                    value={employeeIdInput}
                    onChange={(e) => {
                      setEmployeeIdInput(e.target.value);
                      if (scanError) setScanError(null);
                    }}
                    onKeyDown={(e) => {
                      const now = performance.now();
                      if (e.key === "Tab") {
                        const prev = lastInputKeyMsRef.current;
                        const isRapidScan = prev !== null && now - prev <= 120;
                        if (isRapidScan && normalizeEmployeeId(employeeIdInput)) {
                          e.preventDefault();
                          lastInputKeyMsRef.current = null;
                          void handleClockSubmission(employeeIdInput, "scanner");
                        }
                        return;
                      }
                      if (e.key.length === 1) {
                        lastInputKeyMsRef.current = now;
                      }
                    }}
                    placeholder="e.g. EMP-0001"
                    className="h-12 w-full rounded-xl border border-border bg-input-bg pl-10 pr-3.5 font-mono text-base font-bold tracking-wide tabular-nums text-foreground placeholder:font-sans placeholder:text-sm placeholder:font-normal placeholder:tracking-normal focus:border-primary focus:bg-card focus:outline-none"
                  />
                </div>
                <PrimaryButton
                  inline
                  type="submit"
                  disabled={busy || isReadOnly || !normalizeEmployeeId(employeeIdInput)}
                  className="h-12 shrink-0 px-5"
                >
                  {busy ? "Recording..." : "Time in / out"}
                </PrimaryButton>
              </div>
              <p className="text-xs text-muted-foreground">
                USB and Bluetooth barcode scanners automatically detect your Employee ID badge on
                this screen.
              </p>
            </form>

            {scanError && (
              <div
                role="alert"
                className="mt-4 flex items-start gap-2.5 rounded-xl border border-[#DC2626]/30 bg-[#DC2626]/10 px-3.5 py-2.5 text-xs font-semibold text-[#DC2626]"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <span>{scanError}</span>
              </div>
            )}

            {lastScan && (
              <div
                className={cn(
                  "mt-4 flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between",
                  lastScan.action === "time_in"
                    ? "border-[#16A34A]/35 bg-[#16A34A]/8"
                    : "border-[#D97706]/35 bg-[#D97706]/8",
                )}
              >
                <div className="flex items-start gap-3">
                  <CheckCircle2
                    className={cn(
                      "mt-0.5 size-5 shrink-0",
                      lastScan.action === "time_in" ? "text-[#16A34A]" : "text-[#D97706]",
                    )}
                  />
                  <div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-sm font-bold text-foreground">{lastScan.fullName}</span>
                      <span className="font-mono text-xs font-bold tabular-nums text-muted-foreground">
                        {lastScan.employeeCode}
                      </span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                      <span
                        className={cn(
                          "font-bold",
                          lastScan.action === "time_in" ? "text-[#16A34A]" : "text-[#D97706]",
                        )}
                      >
                        {lastScan.action === "time_in" ? "Timed in" : "Timed out"}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {formatShiftClockTime(lastScan.timestampIso)}
                      </span>
                      {lastScan.action === "time_out" && lastScan.durationMs !== undefined ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold tabular-nums text-foreground">
                            Shift {formatShiftDuration(lastScan.durationMs)}
                          </span>
                        </>
                      ) : null}
                      <span aria-hidden="true">·</span>
                      <span>{lastScan.source === "scanner" ? "Barcode scan" : "Manual ID"}</span>
                    </div>
                  </div>
                </div>

                {lastScan.shiftId && !isReadOnly && (
                  <button
                    type="button"
                    disabled={undoBusy}
                    onClick={() => void handleUndoLastScan()}
                    className="inline-flex h-8 shrink-0 items-center gap-1 self-start rounded-lg border border-border bg-card px-2.5 text-xs font-bold text-foreground whitespace-nowrap transition hover:bg-muted disabled:opacity-50 sm:self-center"
                  >
                    <RotateCcw className="size-3.5" />
                    {undoBusy ? "Undoing..." : "Undo"}
                  </button>
                )}
              </div>
            )}
          </GroupCard>

          {!isRegularOnly && staffWithIdCount === 0 && state.staff.length > 0 && (
            <GroupCard className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  No Employee IDs are assigned yet. Add ID numbers in Staff so team members can scan
                  in.
                </span>
                {canAccessRoute(state.businessRole, "/employees") && (
                  <Link
                    to="/employees"
                    className="font-bold text-primary hover:underline dark:text-blue-400"
                  >
                    Go to Staff
                  </Link>
                )}
              </div>
            </GroupCard>
          )}
        </div>

        {/* Right: Today's Shift Board (hidden for Regular self-only staff) */}
        {!isRegularOnly && (
          <GroupCard className="overflow-hidden">
            <div className="grid grid-cols-3 divide-x divide-divider border-b border-divider">
              <div className="p-3.5">
                <div className="text-[11px] font-semibold text-muted-foreground">On shift</div>
                <div className="mt-0.5 font-display text-xl font-extrabold tabular-nums text-[#16A34A]">
                  {onShiftCount}
                </div>
              </div>
              <div className="p-3.5">
                <div className="text-[11px] font-semibold text-muted-foreground">Completed</div>
                <div className="mt-0.5 font-display text-xl font-extrabold tabular-nums text-foreground">
                  {completedTodayCount}
                </div>
              </div>
              <div className="p-3.5">
                <div className="text-[11px] font-semibold text-muted-foreground">Total staff</div>
                <div className="mt-0.5 font-display text-xl font-extrabold tabular-nums text-foreground">
                  {state.staff.length}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 border-b border-divider px-4 py-2.5">
              <span className="text-xs font-bold text-foreground">Today&apos;s shifts</span>
              <div className="flex items-center gap-1 rounded-lg bg-muted p-1">
                {(
                  [
                    { id: "all", label: "All" },
                    { id: "on_shift", label: "On shift" },
                    { id: "off_today", label: "Off today" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setShiftFilter(opt.id)}
                    className={cn(
                      "rounded-md px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors",
                      shiftFilter === opt.id
                        ? "bg-card text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredStaff.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground">
                <Clock className="mx-auto mb-2 size-5 opacity-60" />
                {state.staff.length === 0
                  ? "No staff members added to this workspace yet."
                  : "No staff members match this shift filter."}
              </div>
            ) : (
              <div className="divide-y divide-divider">
                {filteredStaff.map((st) => {
                  return (
                    <div key={st.id} className="flex items-center justify-between gap-3 px-4 py-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <StaffAvatar
                          name={st.name}
                          avatarUrl={st.avatarUrl}
                          defaultAvatar={st.defaultAvatar}
                          seed={st.id}
                          size="md"
                        />
                        <div className="min-w-0">
                          <div className="truncate text-sm font-bold text-foreground">
                            {st.name}
                          </div>
                          {renderShiftSubtitle(st)}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <span
                          className={cn(
                            "text-xs font-bold whitespace-nowrap",
                            st.status === "On shift" ? "text-[#16A34A]" : "text-muted-foreground",
                          )}
                        >
                          {st.status === "On shift" ? "On shift" : "Off shift"}
                        </span>
                        {st.employeeCode && !isReadOnly && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleClockSubmission(st.employeeCode, "manual")}
                            className={cn(
                              "inline-flex h-8 shrink-0 items-center rounded-lg border px-2.5 text-[11px] font-bold whitespace-nowrap transition disabled:opacity-50",
                              st.status === "On shift"
                                ? "border-border bg-card text-foreground hover:bg-muted"
                                : "border-primary/30 bg-primary/10 text-primary hover:bg-primary/15 dark:text-blue-300",
                            )}
                          >
                            {st.status === "On shift" ? "Time out" : "Time in"}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </GroupCard>
        )}
      </div>
    </PageStage>
  );
}

import { useCallback, useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { KeyRound, ScanBarcode } from "lucide-react";
import { toast } from "sonner";

import { LedgerSurface, SegmentedBar } from "@/components/financial-ui";
import {
  ActionBar,
  BackHeader,
  GroupCard,
  IconTile,
  ListRow,
  ManagerPinModal,
  PageStage,
  PrimaryButton,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { ShiftOvertimeDialog, type ShiftOvertimeTarget } from "@/components/shift-overtime-dialog";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { TimeHistoryPayslipsPanel } from "@/components/time-history-payslips";
import { useBusiness } from "@/lib/business-context";
import {
  computePayrollBreakdown,
  computeShiftDurationMs,
  formatExactPayCurrency,
  formatOvertimeMultiplierLabel,
  formatShiftClockTime,
  formatShiftDuration,
  resolveDailyShiftOvertimeAllocations,
  resolveStaffRegularAndOvertimeMinutes,
  STANDARD_WORKDAY_HOURS,
} from "@/lib/employee-id";
import {
  canAdjustShiftOvertime,
  canViewTimeHistoryAndPayslips,
  ROLE_LABEL,
} from "@/lib/permissions";
import { useShopStore, type StaffMember } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";

type AttendanceTab = "shifts" | "pay" | "history";

export const Route = createFileRoute("/_authenticated/_shell/attendance")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { tab?: AttendanceTab; from?: string; to?: string; staffId?: string } => ({
    ...(search.tab === "shifts" || search.tab === "pay" || search.tab === "history"
      ? { tab: search.tab }
      : {}),
    ...(typeof search.from === "string" && /^\d{4}-\d{2}-\d{2}$/.test(search.from)
      ? { from: search.from }
      : {}),
    ...(typeof search.to === "string" && /^\d{4}-\d{2}-\d{2}$/.test(search.to)
      ? { to: search.to }
      : {}),
    ...(typeof search.staffId === "string" && search.staffId.trim()
      ? { staffId: search.staffId.trim() }
      : {}),
  }),
  component: TimeAndPayPage,
});

function TimeAndPayPage() {
  const navigate = useNavigate();
  const { tab: routeTab, from: routeFrom, to: routeTo, staffId: routeStaffId } = Route.useSearch();
  const { role } = useBusiness();
  const { state, loading, toggleClockIn, verifyStaffPin } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const canViewHistory = canViewTimeHistoryAndPayslips(role);
  const canAdjustOt = canAdjustShiftOvertime(role);
  const resolvedInitialTab: AttendanceTab =
    routeTab === "history" && !canViewHistory
      ? "shifts"
      : (routeTab ?? (role === "accountant" ? "history" : "shifts"));
  const [tab, setTab] = useState<AttendanceTab>(resolvedInitialTab);
  const [pinTargetStaff, setPinTargetStaff] = useState<StaffMember | null>(null);
  const [quickPinOpen, setQuickPinOpen] = useState(false);
  const [overtimeTarget, setOvertimeTarget] = useState<ShiftOvertimeTarget | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (routeTab) {
      if (routeTab === "history" && !canViewHistory) {
        setTab("shifts");
      } else {
        setTab(routeTab);
      }
    }
  }, [routeTab, canViewHistory]);

  const hasOpenShift = state.staff.some((s) => s.status === "On shift");
  useEffect(() => {
    if (!hasOpenShift) return;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 15_000);
    return () => window.clearInterval(id);
  }, [hasOpenShift]);

  function handleTabChange(next: AttendanceTab) {
    if (next === "history" && !canViewHistory) return;
    setTab(next);
    navigate({
      to: "/attendance",
      search: next === "shifts" ? {} : { tab: next },
      replace: true,
    });
  }

  const handleHistoryFilterChange = useCallback(
    (next: { from: string; to: string; staffId: string }) => {
      if (tab !== "history") return;
      navigate({
        to: "/attendance",
        search: {
          tab: "history",
          from: next.from,
          to: next.to,
          ...(next.staffId !== "all" ? { staffId: next.staffId } : {}),
        },
        replace: true,
      });
    },
    [navigate, tab],
  );

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Time and pay" backTo="/more" />
        <ShopLoadingState />
      </PageStage>
    );
  }

  const hasAnyPin = state.staff.some((s) => s.hasPin);
  const shiftAllocations = resolveDailyShiftOvertimeAllocations(state.attendanceLogs, nowMs);
  const rows = state.staff.map((st) => {
    const { workedMinutes, overtimeMinutes } = resolveStaffRegularAndOvertimeMinutes({
      employeeId: st.id,
      attendanceLogs: state.attendanceLogs,
      allocations: shiftAllocations,
      fallbackHours: st.hoursThisPeriod,
      nowMs,
    });
    const breakdown = computePayrollBreakdown({
      dailyRate: st.dailyRate,
      workedMinutes,
      overtimeMinutes,
      overtimeMode: st.overtimeMode,
      overtimeMultiplier: st.overtimeMultiplier,
      overtimeHourlyRate: st.overtimeHourlyRate,
    });
    return {
      ...st,
      ...breakdown,
    };
  });
  const totalRegularPayroll =
    Math.round((rows.reduce((sum, s) => sum + s.regularPay, 0) + Number.EPSILON) * 100) / 100;
  const totalOvertimePayroll =
    Math.round((rows.reduce((sum, s) => sum + s.overtimePay, 0) + Number.EPSILON) * 100) / 100;
  const totalPayroll =
    Math.round((rows.reduce((sum, s) => sum + s.pay, 0) + Number.EPSILON) * 100) / 100;

  async function performClockToggle(st: StaffMember) {
    try {
      const outcome = await toggleClockIn(st.id);
      toast.success(
        outcome.action === "time_out" ? `Clocked out ${st.name}` : `Clocked in ${st.name}`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update shift.");
    }
  }

  const tabOptions: Array<{ id: AttendanceTab; label: string }> = canViewHistory
    ? [
        { id: "shifts", label: "Shifts" },
        { id: "pay", label: "Pay Review" },
        { id: "history", label: "History & Payslips" },
      ]
    : [
        { id: "shifts", label: "Shifts" },
        { id: "pay", label: "Pay Review" },
      ];

  return (
    <PageStage size={tab === "history" ? "wide" : "balanced"}>
      <BackHeader
        title="Time and pay"
        backTo="/more"
        right={
          <div className="flex flex-wrap items-center gap-2">
            {tab === "shifts" && (
              <Link
                to="/time-clock"
                className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-secondary px-3.5 text-xs font-semibold text-primary hover:bg-secondary/80 dark:text-blue-300"
              >
                <ScanBarcode className="size-3.5" />
                ID scanner
              </Link>
            )}
            {tab === "shifts" && hasAnyPin && !isReadOnly && (
              <button
                type="button"
                onClick={() => setQuickPinOpen(true)}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-primary px-3.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
              >
                <KeyRound className="size-3.5" />
                Clock in with PIN
              </button>
            )}
            {tab !== "history" && <StatusPill tone="blue">Current period</StatusPill>}
          </div>
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="clock staff in or out or confirm pay" />

      <SegmentedBar
        variant="underline"
        value={tab}
        onChange={handleTabChange}
        options={tabOptions}
      />

      {state.staff.length === 0 ? (
        <GroupCard className="p-8 text-center">
          <h3 className="font-display text-lg font-bold text-foreground">
            No staff on your roster
          </h3>
          <div className="mt-5 flex justify-center">
            <PrimaryButton inline onClick={() => navigate({ to: "/employees" })}>
              Go to Staff
            </PrimaryButton>
          </div>
        </GroupCard>
      ) : tab === "history" ? (
        canViewHistory ? (
          <TimeHistoryPayslipsPanel
            initialStartDate={routeFrom}
            initialEndDate={routeTo}
            initialStaffId={routeStaffId}
            preparedByRoleLabel={(role && ROLE_LABEL[role]) || "Management"}
            nowMs={nowMs}
            onFilterChange={handleHistoryFilterChange}
          />
        ) : (
          <LedgerSurface className="p-6 text-center">
            <h3 className="font-display text-base font-bold text-foreground">
              Time history &amp; payslips are restricted
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Only business owners, admins, managers, HR, and accountants can access custom-date
              time history and payslips.
            </p>
          </LedgerSurface>
        )
      ) : tab === "shifts" ? (
        <div className="grid gap-5 md:grid-cols-[1.15fr_0.85fr] md:items-start">
          <div className="space-y-4">
            <GroupCard>
              <div className="border-b border-divider px-4 py-2.5 text-xs font-semibold text-muted-foreground">
                {isReadOnly
                  ? "Today · View-only mode"
                  : hasAnyPin
                    ? "Today · Staff with a PIN must verify their 4–6 digit passcode"
                    : "Today · Tap a person to clock in or out"}
              </div>
              {rows.map((st, idx) => {
                const initials = st.name
                  .split(" ")
                  .slice(0, 2)
                  .map((w) => w[0])
                  .join("")
                  .toUpperCase();
                const latestShift = state.attendanceLogs.find((a) => a.employeeId === st.id);
                const latestDuration = latestShift?.timeIn
                  ? formatShiftDuration(
                      computeShiftDurationMs(latestShift.timeIn, latestShift.timeOut, nowMs),
                    )
                  : null;
                return (
                  <ListRow
                    key={st.id}
                    disabled={isReadOnly}
                    onClick={
                      isReadOnly
                        ? undefined
                        : () => {
                            if (st.hasPin) {
                              setPinTargetStaff(st);
                              return;
                            }
                            void performClockToggle(st);
                          }
                    }
                    leading={
                      <IconTile
                        tone={idx % 3 === 0 ? "blue" : idx % 3 === 1 ? "green" : "amber"}
                        rounded="full"
                      >
                        {initials || "ST"}
                      </IconTile>
                    }
                    title={st.name}
                    subtitle={
                      <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
                        {st.employeeCode ? (
                          <>
                            <span className="font-mono font-semibold tabular-nums text-foreground">
                              {st.employeeCode}
                            </span>
                            <span aria-hidden="true">·</span>
                          </>
                        ) : null}
                        <span>
                          {st.status === "On shift"
                            ? `In ${latestShift?.timeIn ? formatShiftClockTime(latestShift.timeIn) : (st.clockedInAt ?? "Today")}${latestDuration ? ` (${latestDuration})` : ""}`
                            : latestShift?.timeIn && latestShift.timeOut
                              ? `Last ${formatShiftClockTime(latestShift.timeIn)}–${formatShiftClockTime(latestShift.timeOut)} (${latestDuration})`
                              : "Off shift"}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          {formatShiftDuration(st.workedMinutes * 60_000)} ({st.workedMinutes} min)
                        </span>
                        {st.overtimeMinutes > 0 ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                              {formatShiftDuration(st.overtimeMinutes * 60_000)} OT
                            </span>
                          </>
                        ) : null}
                        {st.hasPin ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>PIN required</span>
                          </>
                        ) : null}
                      </span>
                    }
                    trailing={
                      <div className="flex items-center gap-2">
                        {st.hasPin && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary dark:text-blue-300">
                            <KeyRound className="size-3" />
                            PIN
                          </span>
                        )}
                        <StatusPill tone={st.status === "On shift" ? "green" : "slate"}>
                          {st.status}
                        </StatusPill>
                      </div>
                    }
                  />
                );
              })}
            </GroupCard>

            {state.attendanceLogs.length > 0 && (
              <GroupCard>
                <div className="border-b border-divider px-4 py-2.5 text-xs font-semibold text-muted-foreground">
                  Recent time-in &amp; time-out shifts
                </div>
                {state.attendanceLogs.slice(0, 10).map((log) => {
                  const emp = state.staff.find((s) => s.id === log.employeeId);
                  const durMs = computeShiftDurationMs(log.timeIn, log.timeOut, nowMs);
                  const alloc = shiftAllocations.get(log.id);
                  const otMinutes = alloc?.overtimeMinutes ?? 0;
                  const otSource = alloc?.overtimeSource ?? "auto";
                  const workedMinutes = alloc?.workedMinutes ?? Math.floor(durMs / 60_000);
                  const showOtMeta = otMinutes > 0 || otSource === "manual";
                  return (
                    <ListRow
                      key={log.id}
                      title={emp?.name || "Staff member"}
                      subtitle={
                        <span className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground tabular-nums">
                          {emp?.employeeCode ? (
                            <>
                              <span className="font-mono font-semibold text-foreground">
                                {emp.employeeCode}
                              </span>
                              <span aria-hidden="true">·</span>
                            </>
                          ) : null}
                          <span>{log.workDate}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            In {formatShiftClockTime(log.timeIn)}
                            {log.timeOut ? ` · Out ${formatShiftClockTime(log.timeOut)}` : ""}
                          </span>
                          {showOtMeta ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span
                                className={
                                  otMinutes > 0
                                    ? "font-mono font-semibold text-amber-600 dark:text-amber-400"
                                    : "font-mono font-medium text-muted-foreground"
                                }
                              >
                                {otMinutes > 0
                                  ? `${formatShiftDuration(otMinutes * 60_000)} OT`
                                  : "0m OT"}{" "}
                                · {otSource === "manual" ? "Manual" : "Auto"}
                              </span>
                            </>
                          ) : null}
                        </span>
                      }
                      trailing={
                        <div className="flex items-center gap-2">
                          <span
                            className={
                              log.timeOut
                                ? "font-mono text-xs font-bold tabular-nums text-foreground"
                                : "font-mono text-xs font-bold tabular-nums text-[#16A34A]"
                            }
                          >
                            {log.timeOut ? formatShiftDuration(durMs) : "On shift"}
                          </span>
                          {canAdjustOt && !isReadOnly ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOvertimeTarget({
                                  shiftId: log.id,
                                  employeeName: emp?.name || "Staff member",
                                  workDate: log.workDate,
                                  clockInLabel: formatShiftClockTime(log.timeIn),
                                  clockOutLabel: log.timeOut
                                    ? formatShiftClockTime(log.timeOut)
                                    : "On shift",
                                  workedMinutes,
                                  currentOvertimeMinutes: otMinutes,
                                  overtimeSource: otSource,
                                });
                              }}
                              className="inline-flex h-7 shrink-0 items-center rounded-md border border-border bg-background px-2 text-[11px] font-semibold text-foreground hover:bg-muted/60"
                            >
                              Adjust OT
                            </button>
                          ) : null}
                        </div>
                      }
                    />
                  );
                })}
              </GroupCard>
            )}
          </div>

          <GroupCard className="space-y-4 p-5">
            <dl>
              <dt className="text-xs font-medium text-muted-foreground">Current pay period</dt>
              <dd className="mt-1 font-display text-3xl font-extrabold tabular-nums text-foreground">
                {formatExactPayCurrency(totalPayroll, state.currency)}
              </dd>
              <dd className="text-xs text-muted-foreground">
                For {state.staff.length} {state.staff.length === 1 ? "person" : "people"} ·{" "}
                {STANDARD_WORKDAY_HOURS}h standard workday
              </dd>
              {totalOvertimePayroll > 0 ? (
                <dd className="mt-1 font-mono text-[11px] text-muted-foreground tabular-nums">
                  Reg {formatExactPayCurrency(totalRegularPayroll, state.currency)} · OT{" "}
                  {formatExactPayCurrency(totalOvertimePayroll, state.currency)}
                </dd>
              ) : null}
            </dl>

            <PrimaryButton variant="white" onClick={() => handleTabChange("pay")}>
              Review pay
            </PrimaryButton>
          </GroupCard>
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-[0.82fr_1.18fr] md:items-start">
          <div className="space-y-4">
            <dl className="shop-navy-card p-6">
              <dt className="text-xs text-white/75">
                Total pay for {rows.length} {rows.length === 1 ? "person" : "people"}
              </dt>
              <dd className="mt-1 font-display text-3xl font-extrabold tabular-nums">
                {formatExactPayCurrency(totalPayroll, state.currency)}
              </dd>
              <dd className="mt-1 text-xs text-white/70">
                Based on {STANDARD_WORKDAY_HOURS}h/day regular + overtime calculation
              </dd>
              <dd className="mt-1.5 font-mono text-xs text-white/80 tabular-nums">
                Regular {formatExactPayCurrency(totalRegularPayroll, state.currency)} · Overtime{" "}
                {formatExactPayCurrency(totalOvertimePayroll, state.currency)}
              </dd>
            </dl>

            <ActionBar align="start">
              <PrimaryButton
                inline
                disabled={isReadOnly}
                title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                onClick={() => {
                  if (isReadOnly) {
                    toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
                    return;
                  }
                  toast.success(
                    `Pay reviewed for ${rows.length} staff (${formatExactPayCurrency(totalPayroll, state.currency)}).`,
                  );
                  handleTabChange("shifts");
                }}
              >
                Confirm pay · {formatExactPayCurrency(totalPayroll, state.currency)}
              </PrimaryButton>
            </ActionBar>
          </div>

          <GroupCard>
            {rows.map((r, idx) => {
              const otRule =
                r.overtimeMode === "fixed_hourly"
                  ? `Fixed ${formatExactPayCurrency(r.overtimeHourlyRate, state.currency)}/hr`
                  : formatOvertimeMultiplierLabel(r.overtimeMultiplier);
              return (
                <ListRow
                  key={r.id}
                  leading={
                    <IconTile tone={idx % 2 === 0 ? "blue" : "green"} rounded="full">
                      {r.name
                        .split(" ")
                        .slice(0, 2)
                        .map((w) => w[0])
                        .join("")
                        .toUpperCase()}
                    </IconTile>
                  }
                  title={r.name}
                  subtitle={
                    <span className="flex flex-col gap-0.5 text-xs text-muted-foreground tabular-nums">
                      <span className="flex flex-wrap items-center gap-x-1.5">
                        {r.employeeCode ? (
                          <>
                            <span className="font-mono font-semibold text-foreground">
                              {r.employeeCode}
                            </span>
                            <span aria-hidden="true">·</span>
                          </>
                        ) : null}
                        <span>
                          {r.workedMinutes} min ({formatShiftDuration(r.workedMinutes * 60_000)})
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{formatExactPayCurrency(r.dailyRate, state.currency)}/day</span>
                        {r.overtimeMinutes > 0 ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono font-semibold text-amber-600 dark:text-amber-400">
                              {formatShiftDuration(r.overtimeMinutes * 60_000)} OT
                            </span>
                          </>
                        ) : null}
                      </span>
                      <span className="text-[11px] text-muted-foreground/90">
                        Regular: {r.regularMinutes}m ×{" "}
                        {formatExactPayCurrency(r.perMinuteRate, state.currency)}/min ={" "}
                        {formatExactPayCurrency(r.regularPay, state.currency)}
                      </span>
                      {r.overtimeMinutes > 0 ? (
                        <span className="text-[11px] text-amber-700 dark:text-amber-400">
                          OT ({otRule}): {r.overtimeMinutes}m ×{" "}
                          {formatExactPayCurrency(r.overtimePerMinuteRate, state.currency)}/min ={" "}
                          {formatExactPayCurrency(r.overtimePay, state.currency)}
                        </span>
                      ) : (
                        <span className="text-[11px] text-muted-foreground/80">
                          OT rate: {otRule} (
                          {formatExactPayCurrency(r.overtimeHourlyRate, state.currency)}/hr)
                        </span>
                      )}
                    </span>
                  }
                  trailing={
                    <div className="text-right">
                      <span className="font-display text-base font-bold tabular-nums text-foreground">
                        {formatExactPayCurrency(r.pay, state.currency)}
                      </span>
                      {r.overtimePay > 0 ? (
                        <div className="font-mono text-[10px] tabular-nums text-muted-foreground">
                          Reg + OT
                        </div>
                      ) : null}
                    </div>
                  }
                />
              );
            })}
          </GroupCard>
        </div>
      )}

      {/* Individual staff PIN verification for row tap */}
      <ManagerPinModal
        open={Boolean(pinTargetStaff)}
        title={pinTargetStaff?.status === "On shift" ? "Clock out" : "Clock in"}
        reason={
          pinTargetStaff ? `Enter ${pinTargetStaff.name}'s 4 to 6 digit PIN` : "Enter staff PIN"
        }
        confirmLabel={
          pinTargetStaff?.status === "On shift" ? "Confirm clock out" : "Confirm clock in"
        }
        onClose={() => setPinTargetStaff(null)}
        onVerifyPin={async (enteredPin) => {
          if (!pinTargetStaff) return false;
          const res = await verifyStaffPin({
            pin: enteredPin,
            employeeId: pinTargetStaff.id,
          });
          return res.verified ? true : res.message || "Incorrect PIN for this staff member.";
        }}
        onApproved={() => {
          const target = pinTargetStaff;
          setPinTargetStaff(null);
          if (target) {
            void performClockToggle(target);
          }
        }}
      />

      {/* Quick PIN clock-in/out across any team member */}
      <ManagerPinModal
        open={quickPinOpen}
        title="Quick PIN clock-in / out"
        reason="Enter any team member's unique 4 to 6 digit PIN"
        confirmLabel="Clock in / out"
        onClose={() => setQuickPinOpen(false)}
        onVerifyPin={async (enteredPin) => {
          const res = await verifyStaffPin({ pin: enteredPin });
          if (!res.verified || !res.employeeId) {
            return res.message || "Invalid staff PIN.";
          }
          const matched = state.staff.find((s) => s.id === res.employeeId);
          if (!matched) {
            return "Staff member not found in roster.";
          }
          await toggleClockIn(matched.id);
          toast.success(
            matched.status === "On shift"
              ? `Clocked out ${matched.name}`
              : `Clocked in ${matched.name}`,
          );
          return true;
        }}
        onApproved={() => {
          setQuickPinOpen(false);
        }}
      />

      <ShiftOvertimeDialog target={overtimeTarget} onClose={() => setOvertimeTarget(null)} />
    </PageStage>
  );
}

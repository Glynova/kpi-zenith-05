import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { KeyRound, ScanBarcode } from "lucide-react";
import { toast } from "sonner";

import { SegmentedBar } from "@/components/financial-ui";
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
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import {
  computeShiftDurationMs,
  formatShiftClockTime,
  formatShiftDuration,
} from "@/lib/employee-id";
import { useShopStore, type StaffMember } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";

type AttendanceTab = "shifts" | "pay";

export const Route = createFileRoute("/_authenticated/_shell/attendance")({
  validateSearch: (search: Record<string, unknown>): { tab?: AttendanceTab } =>
    search.tab === "shifts" || search.tab === "pay" ? { tab: search.tab } : {},
  component: TimeAndPayPage,
});

function TimeAndPayPage() {
  const navigate = useNavigate();
  const { tab: routeTab } = Route.useSearch();
  const { state, loading, toggleClockIn, verifyStaffPin, formatPhp } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const [tab, setTab] = useState<AttendanceTab>(routeTab ?? "shifts");
  const [pinTargetStaff, setPinTargetStaff] = useState<StaffMember | null>(null);
  const [quickPinOpen, setQuickPinOpen] = useState(false);

  useEffect(() => {
    if (routeTab) {
      setTab(routeTab);
    }
  }, [routeTab]);

  function handleTabChange(next: AttendanceTab) {
    setTab(next);
    navigate({
      to: "/attendance",
      search: next === "pay" ? { tab: "pay" } : {},
      replace: true,
    });
  }

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Time and pay" backTo="/more" />
        <ShopLoadingState />
      </PageStage>
    );
  }

  const hasAnyPin = state.staff.some((s) => s.hasPin);
  const rows = state.staff.map((st) => ({
    ...st,
    pay: Math.round((st.hoursThisPeriod / 8) * st.dailyRate),
  }));
  const totalPayroll = rows.reduce((sum, s) => sum + s.pay, 0);

  async function performClockToggle(st: StaffMember) {
    try {
      await toggleClockIn(st.id);
      toast.success(st.status === "On shift" ? `Clocked out ${st.name}` : `Clocked in ${st.name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update shift.");
    }
  }

  return (
    <PageStage size="balanced">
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
            <StatusPill tone="blue">Current period</StatusPill>
          </div>
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="clock staff in or out or confirm pay" />

      <SegmentedBar
        variant="underline"
        value={tab}
        onChange={handleTabChange}
        options={[
          { id: "shifts", label: "Shifts" },
          { id: "pay", label: "Pay Review" },
        ]}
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
              {state.staff.map((st, idx) => {
                const initials = st.name
                  .split(" ")
                  .slice(0, 2)
                  .map((w) => w[0])
                  .join("")
                  .toUpperCase();
                const latestShift = state.attendanceLogs.find((a) => a.employeeId === st.id);
                const latestDuration = latestShift?.timeIn
                  ? formatShiftDuration(
                      computeShiftDurationMs(latestShift.timeIn, latestShift.timeOut),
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
                        <span className="tabular-nums">{st.hoursThisPeriod.toFixed(1)} hrs</span>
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
                  const durMs = computeShiftDurationMs(log.timeIn, log.timeOut);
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
                        </span>
                      }
                      trailing={
                        <span
                          className={
                            log.timeOut
                              ? "font-mono text-xs font-bold tabular-nums text-foreground"
                              : "font-mono text-xs font-bold tabular-nums text-[#16A34A]"
                          }
                        >
                          {log.timeOut ? formatShiftDuration(durMs) : "On shift"}
                        </span>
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
                {formatPhp(totalPayroll)}
              </dd>
              <dd className="text-xs text-muted-foreground">
                For {state.staff.length} {state.staff.length === 1 ? "person" : "people"}
              </dd>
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
                {formatPhp(totalPayroll)}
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
                    `Pay reviewed for ${rows.length} staff (${formatPhp(totalPayroll)}).`,
                  );
                  handleTabChange("shifts");
                }}
              >
                Confirm pay · {formatPhp(totalPayroll)}
              </PrimaryButton>
            </ActionBar>
          </div>

          <GroupCard>
            {rows.map((r, idx) => (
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
                subtitle={`${r.employeeCode ? `${r.employeeCode} · ` : ""}${r.hoursThisPeriod.toFixed(1)} hrs · ${formatPhp(r.dailyRate)}/day`}
                trailing={
                  <span className="font-display text-base font-bold tabular-nums text-foreground">
                    {formatPhp(r.pay)}
                  </span>
                }
              />
            ))}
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
    </PageStage>
  );
}

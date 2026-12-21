import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, Calendar, CheckSquare, Square } from "lucide-react";
import { toast } from "sonner";

import { LedgerSurface } from "@/components/financial-ui";
import {
  PayrollPayoutDialog,
  type PayrollDuplicateNotice,
} from "@/components/payroll-payout-dialog";
import {
  PayslipAdjustmentDialog,
  type PayslipAdjustmentTarget,
} from "@/components/payslip-adjustment-dialog";
import { ActionBar, GroupCard, IconTile, PrimaryButton } from "@/components/shop-ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useBusiness } from "@/lib/business-context";
import {
  buildPayslipAdjustmentKey,
  computePayrollBreakdown,
  formatExactPayCurrency,
  formatOvertimeMultiplierLabel,
  formatShiftDuration,
  resolvePayslipPayAdjustments,
  STANDARD_WORKDAY_HOURS,
  type AttendanceShiftRecord,
} from "@/lib/employee-id";
import {
  buildTimeHistoryReport,
  findOverlappingPayrollPayouts,
  formatDateRangeLabel,
  formatIsoDateDisplay,
  formatPayrollPaymentMethodLabel,
  getAttendanceDatePresets,
  toLocalIsoDate,
  type AttendanceDatePresetId,
  type PayrollPayoutRecord,
  type StaffPayslipData,
} from "@/lib/payslip";
import { canAdjustPayslipPay, canConfirmPayrollPayout } from "@/lib/permissions";
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { cn } from "@/lib/utils";

export function PayReviewPanel({
  initialStartDate,
  initialEndDate,
  nowMs,
  onPeriodChange,
}: {
  initialStartDate?: string;
  initialEndDate?: string;
  nowMs: number;
  onPeriodChange?: (next: { from: string; to: string }) => void;
}) {
  const { role } = useBusiness();
  const { state, fetchAttendanceHistory, voidPayrollPayout } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const canConfirmPay = canConfirmPayrollPayout(role);
  const canAdjustPay = canAdjustPayslipPay(role);

  const presets = useMemo(() => getAttendanceDatePresets(), []);
  const defaultPreset = presets.find((p) => p.id === "last14") ?? presets[0]!;

  const [startDate, setStartDate] = useState(initialStartDate || defaultPreset.startDate);
  const [endDate, setEndDate] = useState(initialEndDate || defaultPreset.endDate);
  const [historyRows, setHistoryRows] = useState<AttendanceShiftRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedStaffIds, setSelectedStaffIds] = useState<string[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [lastConfirmedPayoutId, setLastConfirmedPayoutId] = useState<string | null>(null);
  const [voidTarget, setVoidTarget] = useState<PayrollPayoutRecord | null>(null);
  const [voidBusy, setVoidBusy] = useState(false);
  const [payAdjustmentTarget, setPayAdjustmentTarget] = useState<PayslipAdjustmentTarget | null>(
    null,
  );
  const selectionPeriodRef = useRef<string>("");

  const isInvalidRange = Boolean(startDate && endDate && startDate > endDate);

  const activePresetId = useMemo<AttendanceDatePresetId | null>(() => {
    const matched = presets.find((p) => p.startDate === startDate && p.endDate === endDate);
    return matched?.id ?? null;
  }, [presets, startDate, endDate]);

  const loadHistory = useCallback(async () => {
    if (!startDate || !endDate || startDate > endDate) {
      setHistoryRows([]);
      setLoadingHistory(false);
      return;
    }
    setLoadingHistory(true);
    setLoadError(null);
    try {
      const fetched = await fetchAttendanceHistory({
        startDate,
        endDate,
        employeeId: null,
      });
      setHistoryRows(fetched);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load period shifts.");
    } finally {
      setLoadingHistory(false);
    }
  }, [fetchAttendanceHistory, startDate, endDate]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory, state.attendanceLogs.length]);

  useEffect(() => {
    onPeriodChange?.({ from: startDate, to: endDate });
  }, [startDate, endDate, onPeriodChange]);

  const mergedLogs = useMemo(() => {
    const byId = new Map<string, AttendanceShiftRecord>();
    for (const row of historyRows) {
      byId.set(row.id, row);
    }
    for (const row of state.attendanceLogs) {
      if (!row.workDate) continue;
      if (row.workDate < startDate || row.workDate > endDate) continue;
      byId.set(row.id, row);
    }
    return Array.from(byId.values());
  }, [historyRows, state.attendanceLogs, startDate, endDate]);

  const report = useMemo(
    () =>
      buildTimeHistoryReport({
        staff: state.staff,
        attendanceLogs: mergedLogs,
        payslipAdjustments: state.payslipAdjustments,
        startDate,
        endDate,
        employeeId: "all",
        nowMs,
      }),
    [state.staff, mergedLogs, state.payslipAdjustments, startDate, endDate, nowMs],
  );

  // Include every active staff member in Pay Review (even those with 0 shifts in the selected dates)
  const allRows = useMemo<StaffPayslipData[]>(() => {
    const existingById = new Map(report.payslips.map((p) => [p.staffId, p]));
    const rows: StaffPayslipData[] = [...report.payslips];
    for (const member of state.staff) {
      if (existingById.has(member.id)) continue;
      const breakdown = computePayrollBreakdown({
        dailyRate: member.dailyRate,
        workedMinutes: 0,
        overtimeMinutes: 0,
        overtimeMode: member.overtimeMode,
        overtimeMultiplier: member.overtimeMultiplier,
        overtimeHourlyRate: member.overtimeHourlyRate,
      });
      const periodKey = buildPayslipAdjustmentKey({
        staffId: member.id,
        startDate,
        endDate,
      });
      const adj = resolvePayslipPayAdjustments({
        regularPay: 0,
        overtimePay: 0,
        recurring: member,
        periodAdjustment: state.payslipAdjustments[periodKey] ?? null,
      });
      rows.push({
        staffId: member.id,
        name: member.name,
        employeeCode: member.employeeCode ?? "",
        role: member.role,
        dailyRate: breakdown.dailyRate,
        hourlyRate: breakdown.hourlyRate,
        perMinuteRate: breakdown.perMinuteRate,
        overtimeMode: breakdown.overtimeMode,
        overtimeMultiplier: breakdown.overtimeMultiplier,
        overtimeHourlyRate: breakdown.overtimeHourlyRate,
        overtimePerMinuteRate: breakdown.overtimePerMinuteRate,
        workedMinutes: 0,
        regularMinutes: 0,
        overtimeMinutes: 0,
        durationLabel: "0m",
        overtimeDurationLabel: "0m",
        shiftCount: 0,
        workingDays: 0,
        openShiftCount: 0,
        regularPay: 0,
        overtimePay: 0,
        calculatedPay: adj.calculatedPay,
        basePayOverride: adj.basePayOverride,
        effectiveBasePay: adj.effectiveBasePay,
        isBasePayOverridden: adj.isBasePayOverridden,
        defaultAddition: adj.defaultAddition,
        defaultDeduction: adj.defaultDeduction,
        periodAdditionOverride: adj.periodAdditionOverride,
        periodDeductionOverride: adj.periodDeductionOverride,
        additionAmount: adj.additionAmount,
        additionSource: adj.additionSource,
        deductionAmount: adj.deductionAmount,
        deductionSource: adj.deductionSource,
        adjustmentNote: adj.adjustmentNote,
        netPayBeforeClamp: adj.netPayBeforeClamp,
        netPay: adj.netPay,
        shifts: [],
      });
    }
    return rows;
  }, [report.payslips, state.staff, state.payslipAdjustments, startDate, endDate]);

  const overlapsByStaffId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof findOverlappingPayrollPayouts>>();
    for (const row of allRows) {
      map.set(
        row.staffId,
        findOverlappingPayrollPayouts({
          payouts: state.payrollPayouts,
          staffId: row.staffId,
          startDate,
          endDate,
        }),
      );
    }
    return map;
  }, [allRows, state.payrollPayouts, startDate, endDate]);

  // Reset default selection whenever the date range changes and finishes loading
  useEffect(() => {
    if (loadingHistory || isInvalidRange) return;
    const periodSignature = `${startDate}::${endDate}`;
    if (selectionPeriodRef.current === periodSignature) return;
    selectionPeriodRef.current = periodSignature;
    const unpaidPayable = allRows
      .filter((r) => r.netPay > 0 && (overlapsByStaffId.get(r.staffId)?.length ?? 0) === 0)
      .map((r) => r.staffId);
    setSelectedStaffIds(unpaidPayable);
  }, [loadingHistory, isInvalidRange, startDate, endDate, allRows, overlapsByStaffId]);

  const selectedSet = useMemo(() => new Set(selectedStaffIds), [selectedStaffIds]);
  const selectedPayslips = useMemo(
    () => allRows.filter((r) => selectedSet.has(r.staffId) && r.netPay > 0),
    [allRows, selectedSet],
  );

  const selectedTotals = useMemo(() => {
    const round = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
    return {
      count: selectedPayslips.length,
      regularPay: round(selectedPayslips.reduce((s, r) => s + r.regularPay, 0)),
      overtimePay: round(selectedPayslips.reduce((s, r) => s + r.overtimePay, 0)),
      effectiveBasePay: round(selectedPayslips.reduce((s, r) => s + r.effectiveBasePay, 0)),
      additions: round(selectedPayslips.reduce((s, r) => s + r.additionAmount, 0)),
      deductions: round(selectedPayslips.reduce((s, r) => s + r.deductionAmount, 0)),
      netPay: round(selectedPayslips.reduce((s, r) => s + r.netPay, 0)),
    };
  }, [selectedPayslips]);

  const duplicateMatches = useMemo<PayrollDuplicateNotice[]>(() => {
    const list: PayrollDuplicateNotice[] = [];
    for (const row of selectedPayslips) {
      const hits = overlapsByStaffId.get(row.staffId) ?? [];
      if (hits.length === 0) continue;
      const latest = hits[0]!;
      list.push({
        staffId: row.staffId,
        staffName: row.name,
        priorPeriodLabel: formatDateRangeLabel(latest.payout.startDate, latest.payout.endDate),
        priorMethod: formatPayrollPaymentMethodLabel(
          latest.payout.paymentMethod,
          latest.payout.walletAccountName,
        ),
        isExactMatch: latest.isExactMatch,
      });
    }
    return list;
  }, [selectedPayslips, overlapsByStaffId]);

  const payableRowsCount = allRows.filter((r) => r.netPay > 0).length;
  const unpaidPayableIds = allRows
    .filter((r) => r.netPay > 0 && (overlapsByStaffId.get(r.staffId)?.length ?? 0) === 0)
    .map((r) => r.staffId);

  function toggleStaffSelection(staffId: string) {
    setSelectedStaffIds((prev) =>
      prev.includes(staffId) ? prev.filter((id) => id !== staffId) : [...prev, staffId],
    );
  }

  return (
    <div className="space-y-4">
      <LedgerSurface className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
            <Calendar className="size-3.5 text-muted-foreground" />
            <span>Pay period</span>
            <span className="font-normal text-muted-foreground">
              · {formatDateRangeLabel(startDate, endDate)}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {presets.map((preset) => {
              const active = activePresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setStartDate(preset.startDate);
                    setEndDate(preset.endDate);
                  }}
                  className={cn(
                    "rounded-md border px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition-colors",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background text-muted-foreground hover:text-foreground",
                  )}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="text-[11px] font-semibold text-muted-foreground">From</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="h-9 w-full rounded-lg border border-border bg-input-bg px-3 font-mono text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] font-semibold text-muted-foreground">To</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="h-9 w-full rounded-lg border border-border bg-input-bg px-3 font-mono text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </label>
        </div>

        {isInvalidRange ? (
          <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
            Start date must be on or before end date.
          </p>
        ) : loadError ? (
          <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{loadError}</p>
        ) : null}
      </LedgerSurface>

      <div className="grid gap-5 md:grid-cols-[0.84fr_1.16fr] md:items-start">
        <div className="space-y-4">
          <dl className="shop-navy-card p-6">
            <dt className="text-xs text-white/75">
              Total payout for {selectedTotals.count}{" "}
              {selectedTotals.count === 1 ? "person" : "people"}
            </dt>
            <dd className="mt-1 font-display text-3xl font-extrabold tabular-nums">
              {formatExactPayCurrency(selectedTotals.netPay, state.currency)}
            </dd>
            <dd className="mt-1 text-xs text-white/70">
              {formatDateRangeLabel(startDate, endDate)} · {STANDARD_WORKDAY_HOURS}h workday +
              payslip adjustments
            </dd>
            <dd className="mt-2 space-y-0.5 font-mono text-xs text-white/85 tabular-nums">
              <div>
                Base {formatExactPayCurrency(selectedTotals.effectiveBasePay, state.currency)} (Reg{" "}
                {formatExactPayCurrency(selectedTotals.regularPay, state.currency)} · OT{" "}
                {formatExactPayCurrency(selectedTotals.overtimePay, state.currency)})
              </div>
              {selectedTotals.additions > 0 || selectedTotals.deductions > 0 ? (
                <div>
                  Adjustments: +{formatExactPayCurrency(selectedTotals.additions, state.currency)} /
                  -{formatExactPayCurrency(selectedTotals.deductions, state.currency)}
                </div>
              ) : null}
            </dd>
          </dl>

          <ActionBar align="start">
            <PrimaryButton
              inline
              disabled={
                isReadOnly ||
                !canConfirmPay ||
                isInvalidRange ||
                loadingHistory ||
                selectedTotals.count === 0 ||
                selectedTotals.netPay <= 0
              }
              title={
                isReadOnly
                  ? SUBSCRIPTION_READ_ONLY_ERROR
                  : !canConfirmPay
                    ? "Only owners, admins, managers, HR, or accountants can confirm payroll."
                    : undefined
              }
              onClick={() => setConfirmOpen(true)}
            >
              Confirm pay · {formatExactPayCurrency(selectedTotals.netPay, state.currency)}
            </PrimaryButton>
          </ActionBar>

          {lastConfirmedPayoutId ? (
            <LedgerSurface className="flex items-center justify-between gap-3 p-3.5 text-xs">
              <span className="font-medium text-foreground">
                Payout recorded to Cashflow, Finance Cards &amp; Expenses.
              </span>
              <Link
                to="/money"
                className="inline-flex shrink-0 items-center gap-1 font-semibold text-primary hover:underline dark:text-blue-300"
              >
                Open Money
                <ArrowUpRight className="size-3.5" />
              </Link>
            </LedgerSurface>
          ) : null}

          {state.payrollPayouts.length > 0 ? (
            <LedgerSurface className="overflow-hidden">
              <div className="flex items-center justify-between border-b border-divider px-4 py-2.5">
                <span className="text-xs font-semibold text-foreground">
                  Recent payroll payouts
                </span>
                <Link
                  to="/money"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline dark:text-blue-300"
                >
                  Cashflow ledger
                  <ArrowUpRight className="size-3" />
                </Link>
              </div>
              <div className="divide-y divide-divider">
                {state.payrollPayouts.slice(0, 5).map((payout) => (
                  <div
                    key={payout.id}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-foreground">
                        {formatDateRangeLabel(payout.startDate, payout.endDate)}
                      </div>
                      <div className="truncate text-[11px] text-muted-foreground tabular-nums">
                        Paid {formatIsoDateDisplay(payout.payoutDate)} ·{" "}
                        {formatPayrollPaymentMethodLabel(
                          payout.paymentMethod,
                          payout.walletAccountName,
                        )}{" "}
                        · {payout.staffCount} {payout.staffCount === 1 ? "staff" : "staff"} ·{" "}
                        {payout.entryMode === "per_staff" ? "Per-staff entries" : "Combined entry"}
                        {payout.cashDrawerDeducted ? " · Drawer deducted" : ""}
                      </div>
                      {payout.note ? (
                        <div className="truncate text-[11px] text-muted-foreground/85">
                          Note: {payout.note}
                        </div>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-2.5">
                      <span className="font-mono font-bold tabular-nums text-foreground">
                        {formatExactPayCurrency(payout.totalAmount, state.currency)}
                      </span>
                      {canConfirmPay && !isReadOnly ? (
                        <button
                          type="button"
                          onClick={() => setVoidTarget(payout)}
                          className="rounded-md border border-border px-2 py-1 text-[11px] font-semibold text-muted-foreground transition-colors hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-700 dark:hover:text-rose-300"
                        >
                          Void
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </LedgerSurface>
          ) : null}
        </div>

        <GroupCard>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-divider px-4 py-2.5">
            <span className="text-xs font-semibold text-muted-foreground">
              {loadingHistory
                ? "Calculating shifts..."
                : `${selectedTotals.count} of ${payableRowsCount} payable staff selected`}
            </span>
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
              {unpaidPayableIds.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setSelectedStaffIds(unpaidPayableIds)}
                  className="text-primary hover:underline dark:text-blue-300"
                >
                  Select unpaid ({unpaidPayableIds.length})
                </button>
              ) : null}
              <button
                type="button"
                onClick={() =>
                  setSelectedStaffIds(allRows.filter((r) => r.netPay > 0).map((r) => r.staffId))
                }
                className="text-foreground hover:underline"
              >
                Select all
              </button>
              <button
                type="button"
                onClick={() => setSelectedStaffIds([])}
                className="text-muted-foreground hover:underline"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="divide-y divide-divider">
            {allRows.map((r, idx) => {
              const otRule =
                r.overtimeMode === "fixed_hourly"
                  ? `Fixed ${formatExactPayCurrency(r.overtimeHourlyRate, state.currency)}/hr`
                  : formatOvertimeMultiplierLabel(r.overtimeMultiplier);
              const isChecked = selectedSet.has(r.staffId) && r.netPay > 0;
              const overlaps = overlapsByStaffId.get(r.staffId) ?? [];
              const latestOverlap = overlaps[0];
              const staffMember = state.staff.find((s) => s.id === r.staffId);
              const initials = r.name
                .split(" ")
                .slice(0, 2)
                .map((w) => w[0])
                .join("")
                .toUpperCase();

              return (
                <div
                  key={r.staffId}
                  className={cn(
                    "flex items-start gap-3 px-4 py-3 transition-colors",
                    r.netPay > 0 ? "hover:bg-muted/30" : "opacity-70",
                  )}
                >
                  <button
                    type="button"
                    aria-label={`Select ${r.name} for payout`}
                    disabled={r.netPay <= 0}
                    onClick={() => toggleStaffSelection(r.staffId)}
                    className="mt-1 shrink-0 text-primary disabled:cursor-not-allowed disabled:text-muted-foreground/40 dark:text-blue-300"
                  >
                    {isChecked ? (
                      <CheckSquare className="size-4.5" />
                    ) : (
                      <Square className="size-4.5" />
                    )}
                  </button>

                  <IconTile tone={idx % 2 === 0 ? "blue" : "green"} rounded="full">
                    {initials || "ST"}
                  </IconTile>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-semibold text-sm text-foreground">{r.name}</span>
                      {latestOverlap ? (
                        <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                          · Paid (
                          {formatDateRangeLabel(
                            latestOverlap.payout.startDate,
                            latestOverlap.payout.endDate,
                          )}{" "}
                          via{" "}
                          {formatPayrollPaymentMethodLabel(
                            latestOverlap.payout.paymentMethod,
                            latestOverlap.payout.walletAccountName,
                          )}
                          )
                        </span>
                      ) : null}
                    </div>

                    <div className="mt-0.5 flex flex-col gap-0.5 text-xs text-muted-foreground tabular-nums">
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
                          {r.workingDays} {r.workingDays === 1 ? "working day" : "working days"} ·{" "}
                          {r.shiftCount} {r.shiftCount === 1 ? "shift" : "shifts"} ·{" "}
                          {formatShiftDuration(r.workedMinutes * 60_000)} ({r.workedMinutes}m)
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
                        {r.overtimeMinutes > 0
                          ? ` · OT (${otRule}): ${r.overtimeMinutes}m = ${formatExactPayCurrency(r.overtimePay, state.currency)}`
                          : ""}
                      </span>

                      {r.isBasePayOverridden ||
                      r.additionAmount > 0 ||
                      r.deductionAmount > 0 ||
                      r.adjustmentNote ? (
                        <span className="text-[11px] font-medium text-foreground/85">
                          {r.isBasePayOverridden
                            ? `Base override ${formatExactPayCurrency(r.effectiveBasePay, state.currency)} (calc ${formatExactPayCurrency(r.calculatedPay, state.currency)})`
                            : "Adjustments"}
                          {r.additionAmount > 0
                            ? `${r.isBasePayOverridden ? " · " : ": "}+${formatExactPayCurrency(r.additionAmount, state.currency)} add`
                            : ""}
                          {r.deductionAmount > 0
                            ? `${r.isBasePayOverridden || r.additionAmount > 0 ? " · " : ": "}-${formatExactPayCurrency(r.deductionAmount, state.currency)} ded`
                            : ""}
                          {r.adjustmentNote ? ` · ${r.adjustmentNote}` : ""}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-col items-end gap-1.5 text-right">
                    <span className="font-display text-base font-bold tabular-nums text-foreground">
                      {formatExactPayCurrency(r.netPay, state.currency)}
                    </span>
                    {canAdjustPay && !isReadOnly ? (
                      <button
                        type="button"
                        onClick={() => {
                          const periodKey = buildPayslipAdjustmentKey({
                            staffId: r.staffId,
                            startDate,
                            endDate,
                          });
                          setPayAdjustmentTarget({
                            staffId: r.staffId,
                            staffName: r.name,
                            startDate,
                            endDate,
                            regularPay: r.regularPay,
                            overtimePay: r.overtimePay,
                            calculatedPay: r.calculatedPay,
                            defaultAddition: staffMember?.defaultAddition ?? 0,
                            defaultDeduction: staffMember?.defaultDeduction ?? 0,
                            defaultAdjustmentNote: staffMember?.defaultAdjustmentNote ?? null,
                            periodAdjustment: state.payslipAdjustments[periodKey] ?? null,
                          });
                        }}
                        className="inline-flex h-7 items-center rounded-md border border-border bg-background px-2 text-[11px] font-semibold text-foreground hover:bg-muted/60"
                      >
                        Adjust pay
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </GroupCard>
      </div>

      <PayrollPayoutDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirmed={(record) => {
          setLastConfirmedPayoutId(record.id);
          setSelectedStaffIds((prev) =>
            prev.filter((id) => !record.items.some((item) => item.staffId === id)),
          );
        }}
        startDate={startDate}
        endDate={endDate}
        currency={state.currency}
        selectedPayslips={selectedPayslips}
        duplicateMatches={duplicateMatches}
      />

      <PayslipAdjustmentDialog
        target={payAdjustmentTarget}
        currency={state.currency}
        onClose={() => setPayAdjustmentTarget(null)}
      />

      <Dialog
        open={Boolean(voidTarget)}
        onOpenChange={(next) => (!next ? setVoidTarget(null) : undefined)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-lg font-bold">
              Void payroll payout
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {voidTarget
                ? `${formatDateRangeLabel(voidTarget.startDate, voidTarget.endDate)} · Paid ${formatIsoDateDisplay(voidTarget.payoutDate)} via ${formatPayrollPaymentMethodLabel(voidTarget.paymentMethod, voidTarget.walletAccountName)}`
                : ""}
            </DialogDescription>
          </DialogHeader>

          {voidTarget ? (
            <div className="space-y-4 text-xs">
              <div className="rounded-lg border border-border bg-muted/30 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">
                    Payout to reverse ({voidTarget.staffCount} staff)
                  </span>
                  <span className="font-mono text-sm font-bold tabular-nums text-foreground">
                    {formatExactPayCurrency(voidTarget.totalAmount, state.currency)}
                  </span>
                </div>
                <ul className="mt-2.5 list-disc space-y-1 pl-4 text-[11px] text-muted-foreground">
                  <li>
                    Removes linked Payroll entries from Money &amp; Cashflow, Finance Cards, and
                    Expenses.
                  </li>
                  <li>Returns affected staff to unpaid status in Pay Review.</li>
                  {voidTarget.cashDrawerDeducted &&
                  Number(voidTarget.cashDrawerAmount ?? 0) > 0 &&
                  voidTarget.payoutDate === toLocalIsoDate() &&
                  state.cashDrawerOpen ? (
                    <li>
                      Restores{" "}
                      <span className="font-mono font-semibold text-foreground">
                        {formatExactPayCurrency(
                          Number(voidTarget.cashDrawerAmount),
                          state.currency,
                        )}
                      </span>{" "}
                      back to today’s open cash register drawer.
                    </li>
                  ) : null}
                </ul>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={voidBusy}
                  onClick={() => setVoidTarget(null)}
                  className="h-9 rounded-lg border border-border bg-background px-3.5 text-xs font-semibold text-foreground hover:bg-muted/60"
                >
                  Keep payout
                </button>
                <button
                  type="button"
                  disabled={voidBusy}
                  onClick={async () => {
                    setVoidBusy(true);
                    try {
                      const voided = await voidPayrollPayout(voidTarget.id);
                      if (lastConfirmedPayoutId === voided.id) {
                        setLastConfirmedPayoutId(null);
                      }
                      toast.success(
                        `Voided ${formatExactPayCurrency(voided.totalAmount, state.currency)} payroll payout and reversed linked entries.`,
                      );
                      setVoidTarget(null);
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : "Could not void payout.");
                    } finally {
                      setVoidBusy(false);
                    }
                  }}
                  className="h-9 rounded-lg bg-rose-600 px-3.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                >
                  {voidBusy ? "Voiding..." : "Void payout"}
                </button>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

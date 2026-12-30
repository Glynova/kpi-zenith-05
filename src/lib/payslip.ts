import { csvCell } from "@/lib/csv";
import {
  buildPayslipAdjustmentKey,
  computePayrollBreakdown,
  formatExactPayCurrency,
  formatOvertimeMultiplierLabel,
  formatShiftClockTime,
  formatShiftDuration,
  resolveAttendanceShiftMinutes,
  resolveDailyShiftOvertimeAllocations,
  resolvePayslipPayAdjustments,
  STANDARD_WORKDAY_HOURS,
  type AttendanceBreakPolicy,
  type AttendanceEvaluationOptions,
  type AttendanceRowMinutesResult,
  type AttendanceShiftRecord,
  type OvertimeRateMode,
  type PayslipPeriodAdjustment,
  type StaffOvertimeConfig,
  type StaffRecurringPayConfig,
} from "@/lib/employee-id";

export type PayslipStaffInput = {
  id: string;
  name: string;
  employeeCode?: string | null;
  role: string;
  dailyRate: number;
} & StaffOvertimeConfig &
  StaffRecurringPayConfig;

export type AttendanceDatePresetId = "today" | "last7" | "last14" | "thisMonth" | "lastMonth";

export type AttendanceDatePreset = {
  id: AttendanceDatePresetId;
  label: string;
  startDate: string;
  endDate: string;
};

export type TimeHistoryShiftItem = {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  role: string;
  workDate: string;
  timeIn: string | null;
  timeOut: string | null;
  clockInLabel: string;
  clockOutLabel: string;
  isOpenShift: boolean;
  isMissingClockOut?: boolean;
  isLegacyCredit: boolean;
  workedMinutes: number;
  grossMinutes?: number;
  breakMinutes?: number;
  breakSource?: "auto" | "manual" | "none";
  unpaidBreakMinutes?: number | null;
  regularMinutes: number;
  overtimeMinutes: number;
  overtimeSource: "auto" | "manual";
  overtimeDurationLabel: string;
  durationLabel: string;
  dailyRate: number;
  overtimeMode: OvertimeRateMode;
  overtimeMultiplier: number;
  overtimeHourlyRate: number;
  regularPay: number;
  overtimePay: number;
  shiftPay: number;
  statusLabel: "On shift" | "Completed" | "Missing clock-out";
  notes: string | null;
};

export type StaffPayslipData = {
  staffId: string;
  name: string;
  employeeCode: string;
  role: string;
  dailyRate: number;
  hourlyRate: number;
  perMinuteRate: number;
  overtimeMode: OvertimeRateMode;
  overtimeMultiplier: number;
  overtimeHourlyRate: number;
  overtimePerMinuteRate: number;
  workedMinutes: number;
  regularMinutes: number;
  overtimeMinutes: number;
  totalBreakMinutes?: number;
  durationLabel: string;
  overtimeDurationLabel: string;
  shiftCount: number;
  workingDays: number;
  openShiftCount: number;
  missingClockOutCount?: number;
  regularPay: number;
  overtimePay: number;
  calculatedPay: number;
  basePayOverride: number | null;
  effectiveBasePay: number;
  isBasePayOverridden: boolean;
  defaultAddition: number;
  defaultDeduction: number;
  periodAdditionOverride: number | null;
  periodDeductionOverride: number | null;
  additionAmount: number;
  additionSource: "period" | "default" | "none";
  deductionAmount: number;
  deductionSource: "period" | "default" | "none";
  adjustmentNote: string | null;
  netPayBeforeClamp: number;
  netPay: number;
  shifts: TimeHistoryShiftItem[];
};

export type TimeHistoryReport = {
  startDate: string;
  endDate: string;
  staffCount: number;
  totalShifts: number;
  totalMinutes: number;
  totalBreakMinutes?: number;
  totalOpenShifts?: number;
  totalMissingClockOuts?: number;
  totalRegularMinutes: number;
  totalOvertimeMinutes: number;
  totalDurationLabel: string;
  totalOvertimeDurationLabel: string;
  totalRegularPay: number;
  totalOvertimePay: number;
  totalCalculatedPay: number;
  totalEffectiveBasePay: number;
  totalAdditions: number;
  totalDeductions: number;
  totalNetPay: number;
  payslips: StaffPayslipData[];
  shifts: TimeHistoryShiftItem[];
};

export type PayslipBusinessInfo = {
  shopName: string;
  address?: string | null;
  tin?: string | null;
  currency: string;
  preparedByName?: string | null;
  preparedByRole?: string | null;
  generatedAtIso?: string;
};

function roundToCentavos(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatOvertimeRuleLabel(params: {
  overtimeMode: OvertimeRateMode;
  overtimeMultiplier: number;
  overtimeHourlyRate: number;
  currency: string;
}): string {
  if (params.overtimeMode === "fixed_hourly") {
    return `Fixed ${formatExactPayCurrency(params.overtimeHourlyRate, params.currency)}/hr`;
  }
  return `${formatOvertimeMultiplierLabel(params.overtimeMultiplier)} (${formatExactPayCurrency(
    params.overtimeHourlyRate,
    params.currency,
  )}/hr)`;
}

export function toLocalIsoDate(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function shiftLocalDate(base: Date, deltaDays: number): Date {
  const copy = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  copy.setDate(copy.getDate() + deltaDays);
  return copy;
}

export function getAttendanceDatePresets(refDate = new Date()): AttendanceDatePreset[] {
  const todayStr = toLocalIsoDate(refDate);
  const last7Start = toLocalIsoDate(shiftLocalDate(refDate, -6));
  const last14Start = toLocalIsoDate(shiftLocalDate(refDate, -13));
  const thisMonthStart = toLocalIsoDate(new Date(refDate.getFullYear(), refDate.getMonth(), 1));
  const prevMonthStart = toLocalIsoDate(new Date(refDate.getFullYear(), refDate.getMonth() - 1, 1));
  const prevMonthEnd = toLocalIsoDate(new Date(refDate.getFullYear(), refDate.getMonth(), 0));

  return [
    { id: "today", label: "Today", startDate: todayStr, endDate: todayStr },
    { id: "last7", label: "Last 7 days", startDate: last7Start, endDate: todayStr },
    { id: "last14", label: "Last 14 days", startDate: last14Start, endDate: todayStr },
    { id: "thisMonth", label: "This month", startDate: thisMonthStart, endDate: todayStr },
    { id: "lastMonth", label: "Last month", startDate: prevMonthStart, endDate: prevMonthEnd },
  ];
}

export function formatIsoDateDisplay(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(y!, m! - 1, d!);
  if (Number.isNaN(dt.getTime())) return isoDate;
  return dt.toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function formatDateRangeLabel(startDate: string, endDate: string): string {
  if (!startDate && !endDate) return "Custom period";
  if (startDate === endDate) return formatIsoDateDisplay(startDate);
  return `${formatIsoDateDisplay(startDate)} – ${formatIsoDateDisplay(endDate)}`;
}

export function computeAttendanceRowMinutes(
  row: AttendanceShiftRecord,
  nowMs = Date.now(),
  options?: AttendanceEvaluationOptions,
): AttendanceRowMinutesResult {
  return resolveAttendanceShiftMinutes(row, nowMs, options);
}

export function buildTimeHistoryReport(params: {
  staff: readonly PayslipStaffInput[];
  attendanceLogs: readonly AttendanceShiftRecord[];
  payslipAdjustments?: Record<string, PayslipPeriodAdjustment>;
  startDate: string;
  endDate: string;
  employeeId?: string | null;
  nowMs?: number;
  timeZone?: string | null;
  breakPolicy?: Partial<AttendanceBreakPolicy> | null;
}): TimeHistoryReport {
  const startDate = params.startDate.trim();
  const endDate = params.endDate.trim();
  const nowMs = params.nowMs ?? Date.now();
  const evalOptions: AttendanceEvaluationOptions = {
    timeZone: params.timeZone,
    breakPolicy: params.breakPolicy,
  };
  const targetEmployeeId =
    params.employeeId && params.employeeId !== "all" ? params.employeeId : null;
  const adjustmentsMap = params.payslipAdjustments ?? {};

  const staffById = new Map(params.staff.map((member) => [member.id, member]));

  const filteredLogs = params.attendanceLogs
    .filter((row) => {
      if (!row.workDate) return false;
      if (startDate && row.workDate < startDate) return false;
      if (endDate && row.workDate > endDate) return false;
      if (targetEmployeeId && row.employeeId !== targetEmployeeId) return false;
      return true;
    })
    .sort((a, b) => {
      const byDate = b.workDate.localeCompare(a.workDate);
      if (byDate !== 0) return byDate;
      return (b.timeIn ?? "").localeCompare(a.timeIn ?? "");
    });

  const allocations = resolveDailyShiftOvertimeAllocations(filteredLogs, nowMs, evalOptions);
  const shiftsByStaff = new Map<string, TimeHistoryShiftItem[]>();
  const allShifts: TimeHistoryShiftItem[] = [];

  for (const row of filteredLogs) {
    const member = staffById.get(row.employeeId);
    const employeeName = member?.name ?? "Former staff";
    const employeeCode = String(member?.employeeCode ?? "").trim();
    const role = member?.role ?? "Staff";
    const dailyRate = member?.dailyRate ?? 0;

    const alloc = allocations.get(row.id);
    const fallbackMins = alloc ? null : resolveAttendanceShiftMinutes(row, nowMs, evalOptions);
    const workedMinutes = alloc ? alloc.workedMinutes : (fallbackMins?.workedMinutes ?? 0);
    const grossMinutes = alloc ? alloc.grossMinutes : (fallbackMins?.grossMinutes ?? workedMinutes);
    const breakMinutes = alloc ? alloc.breakMinutes : (fallbackMins?.breakMinutes ?? 0);
    const breakSource = alloc ? alloc.breakSource : (fallbackMins?.breakSource ?? "none");
    const regularMinutes = alloc ? alloc.regularMinutes : workedMinutes;
    const overtimeMinutes = alloc ? alloc.overtimeMinutes : 0;
    const overtimeSource: "auto" | "manual" = alloc?.overtimeSource ?? "auto";
    const isOpenShift = alloc ? alloc.isOpenShift : (fallbackMins?.isOpenShift ?? false);
    const isMissingClockOut = alloc
      ? alloc.isMissingClockOut
      : (fallbackMins?.isMissingClockOut ?? false);
    const isLegacyCredit = false;

    const rowBreakdown = computePayrollBreakdown({
      dailyRate,
      workedMinutes: isOpenShift || isMissingClockOut ? 0 : workedMinutes,
      overtimeMinutes: isOpenShift || isMissingClockOut ? 0 : overtimeMinutes,
      overtimeMode: member?.overtimeMode,
      overtimeMultiplier: member?.overtimeMultiplier,
      overtimeHourlyRate: member?.overtimeHourlyRate,
    });
    const statusLabel: TimeHistoryShiftItem["statusLabel"] = isOpenShift
      ? "On shift"
      : isMissingClockOut
        ? "Missing clock-out"
        : "Completed";

    const item: TimeHistoryShiftItem = {
      id: row.id,
      employeeId: row.employeeId,
      employeeName,
      employeeCode,
      role,
      workDate: row.workDate,
      timeIn: row.timeIn,
      timeOut: row.timeOut,
      clockInLabel: formatShiftClockTime(row.timeIn),
      clockOutLabel: isOpenShift
        ? "On shift"
        : isMissingClockOut
          ? "Missing"
          : formatShiftClockTime(row.timeOut),
      isOpenShift,
      isMissingClockOut,
      isLegacyCredit,
      workedMinutes,
      grossMinutes,
      breakMinutes,
      breakSource,
      unpaidBreakMinutes: row.unpaidBreakMinutes ?? null,
      regularMinutes,
      overtimeMinutes,
      overtimeSource,
      overtimeDurationLabel: formatShiftDuration(overtimeMinutes * 60_000),
      durationLabel: formatShiftDuration(workedMinutes * 60_000),
      dailyRate,
      overtimeMode: rowBreakdown.overtimeMode,
      overtimeMultiplier: rowBreakdown.overtimeMultiplier,
      overtimeHourlyRate: rowBreakdown.overtimeHourlyRate,
      regularPay: rowBreakdown.regularPay,
      overtimePay: rowBreakdown.overtimePay,
      shiftPay: rowBreakdown.pay,
      statusLabel,
      notes: row.notes ?? null,
    };

    allShifts.push(item);
    const list = shiftsByStaff.get(row.employeeId);
    if (list) {
      list.push(item);
    } else {
      shiftsByStaff.set(row.employeeId, [item]);
    }
  }

  const payslips: StaffPayslipData[] = [];
  const includedStaffIds = new Set<string>();

  const buildPayslipForStaff = (
    staffId: string,
    member: PayslipStaffInput | undefined,
    staffShifts: TimeHistoryShiftItem[],
  ): StaffPayslipData => {
    const dailyRate = member?.dailyRate ?? 0;
    const workedMinutes = staffShifts.reduce((sum, s) => sum + s.workedMinutes, 0);
    const regularMinutes = staffShifts.reduce((sum, s) => sum + s.regularMinutes, 0);
    const overtimeMinutes = staffShifts.reduce((sum, s) => sum + s.overtimeMinutes, 0);
    const totalBreakMinutes = staffShifts.reduce((sum, s) => sum + (s.breakMinutes ?? 0), 0);
    // Sum rounded per-shift pay directly so period totals always match closed shift rows (zero centavo drift)
    const summedRegularPay = roundToCentavos(staffShifts.reduce((sum, s) => sum + s.regularPay, 0));
    const summedOvertimePay = roundToCentavos(
      staffShifts.reduce((sum, s) => sum + s.overtimePay, 0),
    );
    const rateInfo = computePayrollBreakdown({
      dailyRate,
      workedMinutes,
      overtimeMinutes,
      overtimeMode: member?.overtimeMode,
      overtimeMultiplier: member?.overtimeMultiplier,
      overtimeHourlyRate: member?.overtimeHourlyRate,
    });
    const periodKey = buildPayslipAdjustmentKey({
      staffId,
      startDate,
      endDate,
    });
    const periodAdjustment = adjustmentsMap[periodKey] ?? null;
    const adj = resolvePayslipPayAdjustments({
      regularPay: summedRegularPay,
      overtimePay: summedOvertimePay,
      recurring: member,
      periodAdjustment,
    });

    return {
      staffId,
      name: member?.name ?? staffShifts[0]?.employeeName ?? "Staff member",
      employeeCode: String(member?.employeeCode ?? staffShifts[0]?.employeeCode ?? "").trim(),
      role: member?.role ?? staffShifts[0]?.role ?? "Staff",
      dailyRate: rateInfo.dailyRate,
      hourlyRate: rateInfo.hourlyRate,
      perMinuteRate: rateInfo.perMinuteRate,
      overtimeMode: rateInfo.overtimeMode,
      overtimeMultiplier: rateInfo.overtimeMultiplier,
      overtimeHourlyRate: rateInfo.overtimeHourlyRate,
      overtimePerMinuteRate: rateInfo.overtimePerMinuteRate,
      workedMinutes,
      regularMinutes,
      overtimeMinutes,
      totalBreakMinutes,
      durationLabel: formatShiftDuration(workedMinutes * 60_000),
      overtimeDurationLabel: formatShiftDuration(overtimeMinutes * 60_000),
      shiftCount: staffShifts.length,
      workingDays: new Set(
        staffShifts.filter((s) => !s.isOpenShift && !s.isMissingClockOut).map((s) => s.workDate),
      ).size,
      openShiftCount: staffShifts.filter((s) => s.isOpenShift).length,
      missingClockOutCount: staffShifts.filter((s) => s.isMissingClockOut).length,
      regularPay: summedRegularPay,
      overtimePay: summedOvertimePay,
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
      shifts: staffShifts,
    };
  };

  if (targetEmployeeId) {
    const member = staffById.get(targetEmployeeId);
    const staffShifts = shiftsByStaff.get(targetEmployeeId) ?? [];
    if (member || staffShifts.length > 0) {
      payslips.push(buildPayslipForStaff(targetEmployeeId, member, staffShifts));
    }
  } else {
    for (const member of params.staff) {
      const staffShifts = shiftsByStaff.get(member.id) ?? [];
      const periodKey = buildPayslipAdjustmentKey({
        staffId: member.id,
        startDate,
        endDate,
      });
      if (staffShifts.length === 0 && !adjustmentsMap[periodKey]) continue;
      includedStaffIds.add(member.id);
      payslips.push(buildPayslipForStaff(member.id, member, staffShifts));
    }
    for (const [staffId, staffShifts] of shiftsByStaff.entries()) {
      if (includedStaffIds.has(staffId)) continue;
      payslips.push(buildPayslipForStaff(staffId, staffById.get(staffId), staffShifts));
    }
    payslips.sort((a, b) => b.netPay - a.netPay || a.name.localeCompare(b.name));
  }

  const totalMinutes = payslips.reduce((sum, p) => sum + p.workedMinutes, 0);
  const totalBreakMinutes = payslips.reduce((sum, p) => sum + (p.totalBreakMinutes ?? 0), 0);
  const totalOpenShifts = payslips.reduce((sum, p) => sum + p.openShiftCount, 0);
  const totalMissingClockOuts = payslips.reduce((sum, p) => sum + (p.missingClockOutCount ?? 0), 0);
  const totalRegularMinutes = payslips.reduce((sum, p) => sum + p.regularMinutes, 0);
  const totalOvertimeMinutes = payslips.reduce((sum, p) => sum + p.overtimeMinutes, 0);
  const totalRegularPay = roundToCentavos(payslips.reduce((sum, p) => sum + p.regularPay, 0));
  const totalOvertimePay = roundToCentavos(payslips.reduce((sum, p) => sum + p.overtimePay, 0));
  const totalCalculatedPay = roundToCentavos(payslips.reduce((sum, p) => sum + p.calculatedPay, 0));
  const totalEffectiveBasePay = roundToCentavos(
    payslips.reduce((sum, p) => sum + p.effectiveBasePay, 0),
  );
  const totalAdditions = roundToCentavos(payslips.reduce((sum, p) => sum + p.additionAmount, 0));
  const totalDeductions = roundToCentavos(payslips.reduce((sum, p) => sum + p.deductionAmount, 0));
  const totalNetPay = roundToCentavos(payslips.reduce((sum, p) => sum + p.netPay, 0));

  return {
    startDate,
    endDate,
    staffCount: payslips.length,
    totalShifts: allShifts.length,
    totalMinutes,
    totalBreakMinutes,
    totalOpenShifts,
    totalMissingClockOuts,
    totalRegularMinutes,
    totalOvertimeMinutes,
    totalDurationLabel: formatShiftDuration(totalMinutes * 60_000),
    totalOvertimeDurationLabel: formatShiftDuration(totalOvertimeMinutes * 60_000),
    totalRegularPay,
    totalOvertimePay,
    totalCalculatedPay,
    totalEffectiveBasePay,
    totalAdditions,
    totalDeductions,
    totalNetPay,
    payslips,
    shifts: allShifts,
  };
}

export function buildTimeHistoryCsv(params: {
  report: TimeHistoryReport;
  currency: string;
}): string {
  const { report, currency } = params;
  const payslipByStaffId = new Map(report.payslips.map((p) => [p.staffId, p]));

  const headers = [
    "Period Start",
    "Period End",
    "Staff Name",
    "Employee ID",
    "Role",
    "Work Date",
    "Clock In",
    "Clock Out",
    "Status",
    "Duration",
    "Gross Minutes",
    "Unpaid Break Minutes",
    "Worked Minutes",
    "Regular Minutes",
    "Overtime Minutes",
    "Overtime Source",
    "Daily Rate",
    "Hourly Rate",
    "Per-Minute Rate",
    "Overtime Rate Rule",
    "Overtime Hourly Rate",
    "Regular Pay",
    "Overtime Pay",
    "Shift Pay",
    "Period Calculated Pay",
    "Period Base Override",
    "Period Additions",
    "Period Deductions",
    "Adjustment Note",
    "Period Net Pay",
    "Currency",
  ];

  const rows: string[] = [headers.map((h) => csvCell(h)).join(",")];

  if (report.shifts.length === 0) {
    for (const p of report.payslips) {
      const rule =
        p.overtimeMode === "fixed_hourly"
          ? "Fixed hourly"
          : formatOvertimeMultiplierLabel(p.overtimeMultiplier);
      rows.push(
        [
          report.startDate,
          report.endDate,
          p.name,
          p.employeeCode,
          p.role,
          "",
          "",
          "",
          "No shifts",
          p.durationLabel,
          p.workedMinutes + (p.totalBreakMinutes ?? 0),
          p.totalBreakMinutes ?? 0,
          p.workedMinutes,
          p.regularMinutes,
          p.overtimeMinutes,
          "auto",
          p.dailyRate.toFixed(2),
          p.hourlyRate.toFixed(2),
          p.perMinuteRate.toFixed(2),
          rule,
          p.overtimeHourlyRate.toFixed(2),
          p.regularPay.toFixed(2),
          p.overtimePay.toFixed(2),
          "0.00",
          p.calculatedPay.toFixed(2),
          p.basePayOverride !== null ? p.basePayOverride.toFixed(2) : "",
          p.additionAmount.toFixed(2),
          p.deductionAmount.toFixed(2),
          p.adjustmentNote ?? "",
          p.netPay.toFixed(2),
          currency,
        ]
          .map((cell) => csvCell(cell))
          .join(","),
      );
    }
    return rows.join("\n");
  }

  for (const shift of report.shifts) {
    const payslip = payslipByStaffId.get(shift.employeeId);
    const breakdown = computePayrollBreakdown({
      dailyRate: shift.dailyRate,
      workedMinutes: shift.workedMinutes,
      overtimeMinutes: shift.overtimeMinutes,
      overtimeMode: shift.overtimeMode,
      overtimeMultiplier: shift.overtimeMultiplier,
      overtimeHourlyRate: shift.overtimeHourlyRate,
    });
    const rule =
      shift.overtimeMode === "fixed_hourly"
        ? "Fixed hourly"
        : formatOvertimeMultiplierLabel(shift.overtimeMultiplier);
    rows.push(
      [
        report.startDate,
        report.endDate,
        shift.employeeName,
        shift.employeeCode,
        shift.role,
        shift.workDate,
        shift.clockInLabel,
        shift.clockOutLabel,
        shift.statusLabel,
        shift.durationLabel,
        shift.grossMinutes ?? shift.workedMinutes,
        shift.breakMinutes ?? 0,
        shift.workedMinutes,
        shift.regularMinutes,
        shift.overtimeMinutes,
        shift.overtimeSource,
        breakdown.dailyRate.toFixed(2),
        breakdown.hourlyRate.toFixed(2),
        breakdown.perMinuteRate.toFixed(2),
        rule,
        breakdown.overtimeHourlyRate.toFixed(2),
        shift.regularPay.toFixed(2),
        shift.overtimePay.toFixed(2),
        shift.shiftPay.toFixed(2),
        (payslip?.calculatedPay ?? shift.shiftPay).toFixed(2),
        payslip && payslip.basePayOverride !== null ? payslip.basePayOverride.toFixed(2) : "",
        (payslip?.additionAmount ?? 0).toFixed(2),
        (payslip?.deductionAmount ?? 0).toFixed(2),
        payslip?.adjustmentNote ?? "",
        (payslip?.netPay ?? shift.shiftPay).toFixed(2),
        currency,
      ]
        .map((cell) => csvCell(cell))
        .join(","),
    );
  }

  return rows.join("\n");
}

export function buildStaffPayslipCsv(params: {
  payslip: StaffPayslipData;
  businessName: string;
  currency: string;
  startDate: string;
  endDate: string;
}): string {
  const { payslip, businessName, currency, startDate, endDate } = params;
  const otRule =
    payslip.overtimeMode === "fixed_hourly"
      ? "Fixed hourly"
      : formatOvertimeMultiplierLabel(payslip.overtimeMultiplier);

  const lines: string[] = [
    [
      "Business",
      "Pay Period Start",
      "Pay Period End",
      "Staff Name",
      "Employee ID",
      "Role",
      "Daily Rate",
      "Hourly Rate",
      "Per-Minute Rate",
      "Overtime Rate Rule",
      "Overtime Hourly Rate",
      "Overtime Per-Minute Rate",
      "Worked Minutes",
      "Regular Minutes",
      "Overtime Minutes",
      "Total Duration",
      "Regular Pay",
      "Overtime Pay",
      "Calculated Shift Pay",
      "Base Pay Override",
      "Effective Base Pay",
      "Addition / Increase",
      "Addition Source",
      "Deduction",
      "Deduction Source",
      "Adjustment Note",
      "Net Pay",
      "Currency",
    ]
      .map((h) => csvCell(h))
      .join(","),
    [
      businessName,
      startDate,
      endDate,
      payslip.name,
      payslip.employeeCode,
      payslip.role,
      payslip.dailyRate.toFixed(2),
      payslip.hourlyRate.toFixed(2),
      payslip.perMinuteRate.toFixed(2),
      otRule,
      payslip.overtimeHourlyRate.toFixed(2),
      payslip.overtimePerMinuteRate.toFixed(2),
      payslip.workedMinutes,
      payslip.regularMinutes,
      payslip.overtimeMinutes,
      payslip.durationLabel,
      payslip.regularPay.toFixed(2),
      payslip.overtimePay.toFixed(2),
      payslip.calculatedPay.toFixed(2),
      payslip.basePayOverride !== null ? payslip.basePayOverride.toFixed(2) : "",
      payslip.effectiveBasePay.toFixed(2),
      payslip.additionAmount.toFixed(2),
      payslip.additionSource,
      payslip.deductionAmount.toFixed(2),
      payslip.deductionSource,
      payslip.adjustmentNote ?? "",
      payslip.netPay.toFixed(2),
      currency,
    ]
      .map((v) => csvCell(v))
      .join(","),
    "",
    [
      "Work Date",
      "Clock In",
      "Clock Out",
      "Status",
      "Duration",
      "Gross Minutes",
      "Unpaid Break Minutes",
      "Worked Minutes",
      "Regular Minutes",
      "Overtime Minutes",
      "OT Source",
      "Regular Pay",
      "Overtime Pay",
      "Shift Pay",
      "Notes",
    ]
      .map((h) => csvCell(h))
      .join(","),
  ];

  for (const s of payslip.shifts) {
    lines.push(
      [
        s.workDate,
        s.clockInLabel,
        s.clockOutLabel,
        s.statusLabel,
        s.durationLabel,
        s.grossMinutes ?? s.workedMinutes,
        s.breakMinutes ?? 0,
        s.workedMinutes,
        s.regularMinutes,
        s.overtimeMinutes,
        s.overtimeSource,
        s.regularPay.toFixed(2),
        s.overtimePay.toFixed(2),
        s.shiftPay.toFixed(2),
        s.notes ?? "",
      ]
        .map((v) => csvCell(v))
        .join(","),
    );
  }

  return lines.join("\n");
}

function escapeHtml(raw: string | null | undefined): string {
  return String(raw ?? "").replace(/[&<>"]/g, (ch) => {
    switch (ch) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return ch;
    }
  });
}

function formatGeneratedStamp(iso?: string): string {
  const dt = iso ? new Date(iso) : new Date();
  if (Number.isNaN(dt.getTime())) return new Date().toLocaleString("en-PH");
  return dt.toLocaleString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

const PAYSLIP_PRINT_STYLES = `
  @page { size: auto; margin: 14mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 20px;
    font-family: 'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif;
    background: #FFFFFF;
    color: #0F172A;
    font-size: 13px;
    line-height: 1.45;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  h1, h2, h3, h4 {
    font-family: 'Montserrat', ui-sans-serif, system-ui, sans-serif;
  }
  .mono {
    font-family: 'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif;
    font-variant-numeric: tabular-nums;
  }
  .num {
    font-variant-numeric: tabular-nums;
    text-align: right;
  }
  .sheet {
    max-width: 780px;
    margin: 0 auto 24px;
    border: 1px solid #CBD5E1;
    border-radius: 10px;
    padding: 24px 26px;
    background: #FFFFFF;
  }
  .page-break {
    page-break-after: always;
    break-after: page;
  }
  .header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 16px;
    padding-bottom: 16px;
    border-bottom: 1.5px solid #0F172A;
  }
  .biz-name {
    font-size: 18px;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: #0F172A;
  }
  .biz-meta {
    margin-top: 3px;
    font-size: 11px;
    color: #475569;
  }
  .doc-tag {
    text-align: right;
  }
  .doc-title {
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: #1E3A8A;
  }
  .doc-period {
    margin-top: 4px;
    font-size: 12px;
    font-weight: 600;
    color: #0F172A;
  }
  .doc-generated {
    margin-top: 2px;
    font-size: 11px;
    color: #64748B;
  }
  .meta-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 12px;
    padding: 14px 0;
    border-bottom: 1px solid #E2E8F0;
  }
  .meta-label {
    font-size: 11px;
    color: #64748B;
    font-weight: 600;
  }
  .meta-val {
    margin-top: 2px;
    font-size: 13px;
    font-weight: 700;
    color: #0F172A;
  }
  .section-title {
    margin: 18px 0 8px;
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    color: #334155;
  }
  .breakdown-grid {
    display: grid;
    grid-template-columns: 1fr auto;
    border: 1px solid #E2E8F0;
    border-radius: 8px;
    overflow: hidden;
  }
  .breakdown-row {
    display: contents;
  }
  .breakdown-row > div {
    padding: 8px 12px;
    border-bottom: 1px solid #E2E8F0;
    font-size: 12px;
  }
  .breakdown-row:last-child > div {
    border-bottom: 0;
  }
  .breakdown-label {
    color: #334155;
  }
  .breakdown-sub {
    color: #64748B;
    font-size: 11px;
    margin-left: 6px;
  }
  .net-pay-box {
    margin-top: 12px;
    padding: 14px 16px;
    border: 1.5px solid #0F172A;
    border-radius: 8px;
    background: #F8FAFC;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
  }
  .net-pay-label {
    font-size: 12px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: #0F172A;
  }
  .net-pay-formula {
    margin-top: 2px;
    font-size: 11px;
    color: #475569;
  }
  .net-pay-amount {
    font-size: 22px;
    font-weight: 700;
    color: #0F172A;
    font-variant-numeric: tabular-nums;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    border: 1px solid #E2E8F0;
    border-radius: 8px;
    overflow: hidden;
  }
  th {
    background: #F8FAFC;
    border-bottom: 1px solid #CBD5E1;
    padding: 8px 10px;
    font-size: 11px;
    font-weight: 700;
    color: #475569;
    text-align: left;
  }
  th.num { text-align: right; }
  td {
    padding: 7px 10px;
    border-bottom: 1px solid #F1F5F9;
    font-size: 12px;
    color: #0F172A;
  }
  tr:last-child td { border-bottom: 0; }
  tfoot td {
    background: #F8FAFC;
    border-top: 1.5px solid #CBD5E1;
    font-weight: 700;
  }
  .ot-cell {
    color: #B45309;
    font-weight: 700;
  }
  .ot-source {
    color: #64748B;
    font-weight: 500;
    font-size: 10px;
  }
  .empty-note {
    padding: 16px;
    text-align: center;
    color: #64748B;
    border: 1px dashed #CBD5E1;
    border-radius: 8px;
    font-size: 12px;
  }
  .signatures {
    margin-top: 26px;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 28px;
  }
  .sig-block {
    padding-top: 28px;
  }
  .sig-line {
    border-top: 1px solid #475569;
    padding-top: 6px;
    font-size: 11px;
    font-weight: 700;
    color: #0F172A;
  }
  .sig-sub {
    margin-top: 2px;
    font-size: 11px;
    color: #64748B;
  }
  .kpi-row {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 10px;
    margin: 14px 0 18px;
  }
  .kpi-box {
    border: 1px solid #E2E8F0;
    border-radius: 8px;
    padding: 10px 12px;
    background: #F8FAFC;
  }
  .kpi-label { font-size: 11px; color: #64748B; font-weight: 600; }
  .kpi-value { margin-top: 2px; font-size: 16px; font-weight: 700; color: #0F172A; font-variant-numeric: tabular-nums; }
  .kpi-sub { margin-top: 2px; font-size: 10px; color: #64748B; font-variant-numeric: tabular-nums; }
  @media print {
    body { padding: 0; }
    .sheet { border: 1px solid #CBD5E1; margin: 0 auto; }
  }
`;

function formatShiftOtCellHtml(shift: TimeHistoryShiftItem): string {
  if (shift.overtimeMinutes <= 0 && shift.overtimeSource !== "manual") {
    return `<span style="color:#64748B;">—</span>`;
  }
  const srcLabel = shift.overtimeSource === "manual" ? "Manual" : "Auto";
  const label = shift.overtimeMinutes > 0 ? `${shift.overtimeDurationLabel}` : "0m";
  return `<span class="ot-cell">${escapeHtml(label)}</span> <span class="ot-source">· ${srcLabel}</span>`;
}

function renderSinglePayslipCardHtml(params: {
  payslip: StaffPayslipData;
  business: PayslipBusinessInfo;
  startDate: string;
  endDate: string;
  addPageBreak?: boolean;
}): string {
  const { payslip, business, startDate, endDate, addPageBreak } = params;
  const currency = business.currency || "₱";
  const periodLabel = formatDateRangeLabel(startDate, endDate);
  const generatedLabel = formatGeneratedStamp(business.generatedAtIso);
  const preparedName = business.preparedByName?.trim() || "Authorized Signatory";
  const preparedRole = business.preparedByRole?.trim() || "Management";
  const otRuleLabel = formatOvertimeRuleLabel({
    overtimeMode: payslip.overtimeMode,
    overtimeMultiplier: payslip.overtimeMultiplier,
    overtimeHourlyRate: payslip.overtimeHourlyRate,
    currency,
  });

  const hasBreakMinutes = (payslip.totalBreakMinutes ?? 0) > 0;
  const shiftRowsHtml =
    payslip.shifts.length > 0
      ? `<table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Clock In</th>
              <th>Clock Out</th>
              <th>Status</th>
              ${hasBreakMinutes ? `<th class="num">Break</th>` : ""}
              <th class="num">Paid Time</th>
              <th class="num">OT</th>
              <th class="num">Paid Min</th>
              <th class="num">Shift Pay</th>
            </tr>
          </thead>
          <tbody>
            ${payslip.shifts
              .map(
                (s) => `<tr>
                  <td class="mono">${escapeHtml(s.workDate)}</td>
                  <td class="mono">${escapeHtml(s.clockInLabel)}</td>
                  <td class="mono">${escapeHtml(s.clockOutLabel)}</td>
                  <td${s.isMissingClockOut ? ` style="color:#B45309;font-weight:700;"` : ""}>${escapeHtml(s.statusLabel)}</td>
                  ${hasBreakMinutes ? `<td class="mono num">${(s.breakMinutes ?? 0) > 0 ? `${s.breakMinutes}m` : "—"}</td>` : ""}
                  <td class="mono num">${s.isOpenShift || s.isMissingClockOut ? "—" : escapeHtml(s.durationLabel)}</td>
                  <td class="mono num">${s.isOpenShift || s.isMissingClockOut ? "—" : formatShiftOtCellHtml(s)}</td>
                  <td class="mono num">${s.workedMinutes}</td>
                  <td class="mono num">${escapeHtml(formatExactPayCurrency(s.shiftPay, currency))}</td>
                </tr>`,
              )
              .join("")}
          </tbody>
          <tfoot>
            <tr>
              <td colspan="4">Total (${payslip.shiftCount} ${payslip.shiftCount === 1 ? "shift" : "shifts"})</td>
              ${hasBreakMinutes ? `<td class="mono num">${payslip.totalBreakMinutes ?? 0}m</td>` : ""}
              <td class="mono num">${escapeHtml(payslip.durationLabel)}</td>
              <td class="mono num">${payslip.overtimeMinutes > 0 ? escapeHtml(payslip.overtimeDurationLabel) : "—"}</td>
              <td class="mono num">${payslip.workedMinutes}</td>
              <td class="mono num">${escapeHtml(formatExactPayCurrency(payslip.calculatedPay, currency))}</td>
            </tr>
          </tfoot>
        </table>`
      : `<div class="empty-note">No attendance shifts recorded for this employee between ${escapeHtml(periodLabel)}.</div>`;

  const baseFormulaPart = payslip.isBasePayOverridden
    ? `Override Base ${escapeHtml(formatExactPayCurrency(payslip.effectiveBasePay, currency))}`
    : payslip.overtimeMinutes > 0
      ? `Regular ${escapeHtml(formatExactPayCurrency(payslip.regularPay, currency))} (${payslip.regularMinutes}m) + Overtime ${escapeHtml(formatExactPayCurrency(payslip.overtimePay, currency))} (${payslip.overtimeMinutes}m @ ${escapeHtml(formatExactPayCurrency(payslip.overtimePerMinuteRate, currency))}/min)`
      : `${escapeHtml(formatExactPayCurrency(payslip.perMinuteRate, currency))}/min × ${payslip.regularMinutes} completed min`;
  const adjParts: string[] = [baseFormulaPart];
  if (payslip.additionAmount > 0) {
    adjParts.push(`+ ${escapeHtml(formatExactPayCurrency(payslip.additionAmount, currency))} add`);
  }
  if (payslip.deductionAmount > 0) {
    adjParts.push(`- ${escapeHtml(formatExactPayCurrency(payslip.deductionAmount, currency))} ded`);
  }
  const formulaHtml =
    payslip.netPayBeforeClamp < 0
      ? `${adjParts.join(" ")} (clamped at ${escapeHtml(formatExactPayCurrency(0, currency))})`
      : adjParts.join(" ");

  const overrideRowHtml = payslip.isBasePayOverridden
    ? `<div class="breakdown-row">
        <div class="breakdown-label">Calculated Shift Pay <span class="breakdown-sub">(Regular + Overtime before override)</span></div>
        <div class="mono num">${escapeHtml(formatExactPayCurrency(payslip.calculatedPay, currency))}</div>
      </div>
      <div class="breakdown-row">
        <div class="breakdown-label">Base Pay Override <span class="breakdown-sub">(Replaces calculated shift pay)</span></div>
        <div class="mono num" style="font-weight:700;">${escapeHtml(formatExactPayCurrency(payslip.effectiveBasePay, currency))}</div>
      </div>`
    : "";

  const additionRowHtml =
    payslip.additionAmount > 0 || payslip.additionSource === "period"
      ? `<div class="breakdown-row">
          <div class="breakdown-label">Addition / Increase <span class="breakdown-sub">(${payslip.additionSource === "default" ? "Recurring default" : "Period adjustment"})</span></div>
          <div class="mono num" style="color:#15803D;font-weight:700;">+${escapeHtml(formatExactPayCurrency(payslip.additionAmount, currency))}</div>
        </div>`
      : "";

  const deductionRowHtml =
    payslip.deductionAmount > 0 || payslip.deductionSource === "period"
      ? `<div class="breakdown-row">
          <div class="breakdown-label">Deduction <span class="breakdown-sub">(${payslip.deductionSource === "default" ? "Recurring default" : "Period adjustment"})</span></div>
          <div class="mono num" style="color:#BE123C;font-weight:700;">-${escapeHtml(formatExactPayCurrency(payslip.deductionAmount, currency))}</div>
        </div>`
      : "";

  const noteRowHtml = payslip.adjustmentNote
    ? `<div class="breakdown-row">
        <div class="breakdown-label">Adjustment Note</div>
        <div class="num">${escapeHtml(payslip.adjustmentNote)}</div>
      </div>`
    : "";

  return `<section class="sheet${addPageBreak ? " page-break" : ""}">
    <header class="header">
      <div>
        <div class="biz-name">${escapeHtml(business.shopName || "Business Workspace")}</div>
        ${business.address ? `<div class="biz-meta">${escapeHtml(business.address)}</div>` : ""}
        ${business.tin ? `<div class="biz-meta mono">TIN: ${escapeHtml(business.tin)}</div>` : ""}
      </div>
      <div class="doc-tag">
        <div class="doc-title">Employee Payslip</div>
        <div class="doc-period">${escapeHtml(periodLabel)}</div>
        <div class="doc-generated">Generated ${escapeHtml(generatedLabel)}</div>
      </div>
    </header>

    <div class="meta-grid">
      <div>
        <div class="meta-label">Employee Name</div>
        <div class="meta-val">${escapeHtml(payslip.name)}</div>
      </div>
      <div>
        <div class="meta-label">Employee ID</div>
        <div class="meta-val mono">${escapeHtml(payslip.employeeCode || "—")}</div>
      </div>
      <div>
        <div class="meta-label">Role</div>
        <div class="meta-val">${escapeHtml(payslip.role)}</div>
      </div>
      <div>
        <div class="meta-label">Daily Rate</div>
        <div class="meta-val mono">${escapeHtml(formatExactPayCurrency(payslip.dailyRate, currency))}</div>
      </div>
    </div>

    <div class="section-title">Rate &amp; Net Pay Breakdown (${STANDARD_WORKDAY_HOURS}h Standard Workday)</div>
    <div class="breakdown-grid">
      <div class="breakdown-row">
        <div class="breakdown-label">Daily Rate <span class="breakdown-sub">(Standard ${STANDARD_WORKDAY_HOURS}-hour shift)</span></div>
        <div class="mono num">${escapeHtml(formatExactPayCurrency(payslip.dailyRate, currency))}</div>
      </div>
      <div class="breakdown-row">
        <div class="breakdown-label">Hourly Rate <span class="breakdown-sub">(${escapeHtml(formatExactPayCurrency(payslip.dailyRate, currency))} ÷ ${STANDARD_WORKDAY_HOURS}h)</span></div>
        <div class="mono num">${escapeHtml(formatExactPayCurrency(payslip.hourlyRate, currency))} / hr</div>
      </div>
      <div class="breakdown-row">
        <div class="breakdown-label">Per-Minute Rate <span class="breakdown-sub">(${escapeHtml(formatExactPayCurrency(payslip.hourlyRate, currency))} ÷ 60m)</span></div>
        <div class="mono num">${escapeHtml(formatExactPayCurrency(payslip.perMinuteRate, currency))} / min</div>
      </div>
      <div class="breakdown-row">
        <div class="breakdown-label">Overtime Rate <span class="breakdown-sub">(${escapeHtml(otRuleLabel)})</span></div>
        <div class="mono num">${escapeHtml(formatExactPayCurrency(payslip.overtimePerMinuteRate, currency))} / min</div>
      </div>
      <div class="breakdown-row">
        <div class="breakdown-label">Regular Pay <span class="breakdown-sub">(${payslip.regularMinutes} regular min)</span></div>
        <div class="mono num">${escapeHtml(formatExactPayCurrency(payslip.regularPay, currency))}</div>
      </div>
      <div class="breakdown-row">
        <div class="breakdown-label">Overtime Pay <span class="breakdown-sub">(${payslip.overtimeMinutes} OT min · ${escapeHtml(payslip.overtimeDurationLabel)})</span></div>
        <div class="mono num">${escapeHtml(formatExactPayCurrency(payslip.overtimePay, currency))}</div>
      </div>
      ${overrideRowHtml}
      ${additionRowHtml}
      ${deductionRowHtml}
      ${noteRowHtml}
      <div class="breakdown-row">
        <div class="breakdown-label">Total Paid Time <span class="breakdown-sub">(${payslip.workingDays} ${payslip.workingDays === 1 ? "working day" : "working days"} · ${payslip.shiftCount} ${payslip.shiftCount === 1 ? "shift" : "shifts"} · ${escapeHtml(payslip.durationLabel)}${hasBreakMinutes ? ` · ${payslip.totalBreakMinutes}m unpaid break deducted` : ""})</span></div>
        <div class="mono num">${payslip.workedMinutes} min</div>
      </div>
      ${
        (payslip.missingClockOutCount ?? 0) > 0 || payslip.openShiftCount > 0
          ? `<div class="breakdown-row">
              <div class="breakdown-label" style="color:#B45309;font-weight:700;">Excluded Unclosed Shifts <span class="breakdown-sub" style="color:#92400E;">(${payslip.missingClockOutCount ?? 0} missing clock-out · ${payslip.openShiftCount} ongoing — excluded until clocked out)</span></div>
              <div class="mono num" style="color:#B45309;">₱0.00</div>
            </div>`
          : ""
      }
    </div>

    <div class="net-pay-box">
      <div>
        <div class="net-pay-label">Net Pay</div>
        <div class="net-pay-formula mono">${formulaHtml}</div>
      </div>
      <div class="net-pay-amount mono">${escapeHtml(formatExactPayCurrency(payslip.netPay, currency))}</div>
    </div>

    <div class="section-title">Time History &amp; Shift Log</div>
    ${shiftRowsHtml}

    <div class="signatures">
      <div class="sig-block">
        <div class="sig-line">Prepared / Approved By</div>
        <div class="sig-sub">${escapeHtml(preparedName)} · ${escapeHtml(preparedRole)}</div>
      </div>
      <div class="sig-block">
        <div class="sig-line">Received By (Employee Signature &amp; Date)</div>
        <div class="sig-sub">${escapeHtml(payslip.name)}${payslip.employeeCode ? ` · ${escapeHtml(payslip.employeeCode)}` : ""}</div>
      </div>
    </div>
  </section>`;
}

function wrapPrintableDocument(title: string, bodyHtml: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;600;700&family=Plus+Jakarta+Sans:wght@400;600;700&display=swap" />
  <style>${PAYSLIP_PRINT_STYLES}</style>
</head>
<body>${bodyHtml}</body>
</html>`;
}

export function buildIndividualPayslipHtml(params: {
  payslip: StaffPayslipData;
  business: PayslipBusinessInfo;
  startDate: string;
  endDate: string;
}): string {
  const title = `Payslip - ${params.payslip.name} (${params.startDate} to ${params.endDate})`;
  return wrapPrintableDocument(
    title,
    renderSinglePayslipCardHtml({
      ...params,
      addPageBreak: false,
    }),
  );
}

export function buildBatchPayslipsHtml(params: {
  payslips: readonly StaffPayslipData[];
  business: PayslipBusinessInfo;
  startDate: string;
  endDate: string;
}): string {
  const title = `Staff Payslips Batch (${params.startDate} to ${params.endDate})`;
  const cards = params.payslips
    .map((payslip, idx) =>
      renderSinglePayslipCardHtml({
        payslip,
        business: params.business,
        startDate: params.startDate,
        endDate: params.endDate,
        addPageBreak: idx < params.payslips.length - 1,
      }),
    )
    .join("");
  return wrapPrintableDocument(title, cards);
}

export function buildCombinedPayrollSheetHtml(params: {
  report: TimeHistoryReport;
  business: PayslipBusinessInfo;
}): string {
  const { report, business } = params;
  const currency = business.currency || "₱";
  const periodLabel = formatDateRangeLabel(report.startDate, report.endDate);
  const generatedLabel = formatGeneratedStamp(business.generatedAtIso);
  const preparedName = business.preparedByName?.trim() || "Authorized Signatory";
  const preparedRole = business.preparedByRole?.trim() || "Management";

  const hasAnyPayAdjustment =
    report.totalAdditions > 0 ||
    report.totalDeductions > 0 ||
    report.payslips.some((p) => p.isBasePayOverridden);

  const rowsHtml =
    report.payslips.length > 0
      ? report.payslips
          .map((p) => {
            const otRule =
              p.overtimeMode === "fixed_hourly"
                ? `${formatExactPayCurrency(p.overtimeHourlyRate, currency)}/hr`
                : formatOvertimeMultiplierLabel(p.overtimeMultiplier);
            const baseSub = p.isBasePayOverridden
              ? `Override (calc ${escapeHtml(formatExactPayCurrency(p.calculatedPay, currency))})`
              : `Reg ${escapeHtml(formatExactPayCurrency(p.regularPay, currency))} · OT ${escapeHtml(formatExactPayCurrency(p.overtimePay, currency))}`;
            return `<tr>
              <td><strong>${escapeHtml(p.name)}</strong><div style="font-size:11px;color:#64748B;">${escapeHtml(p.role)} · ${escapeHtml(formatExactPayCurrency(p.dailyRate, currency))}/day · OT ${escapeHtml(otRule)}</div>${p.adjustmentNote ? `<div style="font-size:10px;color:#475569;">Note: ${escapeHtml(p.adjustmentNote)}</div>` : ""}</td>
              <td class="mono">${escapeHtml(p.employeeCode || "—")}</td>
              <td class="mono num">${p.shiftCount}</td>
              <td class="mono num">${p.regularMinutes}m</td>
              <td class="mono num">${p.overtimeMinutes > 0 ? `${escapeHtml(p.overtimeDurationLabel)} (${p.overtimeMinutes}m)` : "—"}</td>
              <td class="mono num">${escapeHtml(formatExactPayCurrency(p.effectiveBasePay, currency))}<div style="font-size:10px;color:#64748B;">${baseSub}</div></td>
              <td class="mono num" style="${p.additionAmount > 0 ? "color:#15803D;font-weight:700;" : "color:#64748B;"}">${p.additionAmount > 0 ? `+${escapeHtml(formatExactPayCurrency(p.additionAmount, currency))}` : "—"}</td>
              <td class="mono num" style="${p.deductionAmount > 0 ? "color:#BE123C;font-weight:700;" : "color:#64748B;"}">${p.deductionAmount > 0 ? `-${escapeHtml(formatExactPayCurrency(p.deductionAmount, currency))}` : "—"}</td>
              <td class="mono num" style="font-weight:700;">${escapeHtml(formatExactPayCurrency(p.netPay, currency))}</td>
            </tr>`;
          })
          .join("")
      : `<tr><td colspan="9" style="text-align:center;color:#64748B;padding:18px;">No shifts found in this date range.</td></tr>`;

  const netPayKpiSub = hasAnyPayAdjustment
    ? `Base ${escapeHtml(formatExactPayCurrency(report.totalEffectiveBasePay, currency))} · +${escapeHtml(formatExactPayCurrency(report.totalAdditions, currency))} · -${escapeHtml(formatExactPayCurrency(report.totalDeductions, currency))}`
    : `Reg ${escapeHtml(formatExactPayCurrency(report.totalRegularPay, currency))} · OT ${escapeHtml(formatExactPayCurrency(report.totalOvertimePay, currency))}`;

  const body = `<section class="sheet">
    <header class="header">
      <div>
        <div class="biz-name">${escapeHtml(business.shopName || "Business Workspace")}</div>
        ${business.address ? `<div class="biz-meta">${escapeHtml(business.address)}</div>` : ""}
        ${business.tin ? `<div class="biz-meta mono">TIN: ${escapeHtml(business.tin)}</div>` : ""}
      </div>
      <div class="doc-tag">
        <div class="doc-title">Combined Payroll Sheet</div>
        <div class="doc-period">${escapeHtml(periodLabel)}</div>
        <div class="doc-generated">Generated ${escapeHtml(generatedLabel)}</div>
      </div>
    </header>

    <div class="kpi-row">
      <div class="kpi-box">
        <div class="kpi-label">Staff Included</div>
        <div class="kpi-value mono">${report.staffCount}</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-label">Shifts Logged</div>
        <div class="kpi-value mono">${report.totalShifts}</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-label">Paid Work Time</div>
        <div class="kpi-value mono">${escapeHtml(report.totalDurationLabel)}</div>
        ${
          report.totalOvertimeMinutes > 0 || (report.totalBreakMinutes ?? 0) > 0
            ? `<div class="kpi-sub mono">${report.totalOvertimeMinutes > 0 ? `${escapeHtml(report.totalOvertimeDurationLabel)} OT` : ""}${report.totalOvertimeMinutes > 0 && (report.totalBreakMinutes ?? 0) > 0 ? " · " : ""}${(report.totalBreakMinutes ?? 0) > 0 ? `${report.totalBreakMinutes}m unpaid break` : ""}</div>`
            : ""
        }
      </div>
      <div class="kpi-box">
        <div class="kpi-label">Total Net Pay</div>
        <div class="kpi-value mono">${escapeHtml(formatExactPayCurrency(report.totalNetPay, currency))}</div>
        <div class="kpi-sub mono">${netPayKpiSub}</div>
      </div>
    </div>
    ${
      (report.totalMissingClockOuts ?? 0) > 0 || (report.totalOpenShifts ?? 0) > 0
        ? `<div style="margin-bottom:14px;padding:10px 12px;border:1px solid #F59E0B;border-radius:8px;background:#FFFBEB;color:#92400E;font-size:12px;">
            <strong>Excluded from totals:</strong> ${report.totalMissingClockOuts ?? 0} missing clock-out and ${report.totalOpenShifts ?? 0} ongoing shift(s). Resolve unclosed shifts before releasing pay.
          </div>`
        : ""
    }

    <div class="section-title">Staff Payroll Breakdown (${STANDARD_WORKDAY_HOURS}h Standard Workday)</div>
    <table>
      <thead>
        <tr>
          <th>Staff</th>
          <th>ID</th>
          <th class="num">Shifts</th>
          <th class="num">Regular</th>
          <th class="num">Overtime</th>
          <th class="num">Base Pay</th>
          <th class="num">Additions</th>
          <th class="num">Deductions</th>
          <th class="num">Net Pay</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
      <tfoot>
        <tr>
          <td colspan="2">Total</td>
          <td class="mono num">${report.totalShifts}</td>
          <td class="mono num">${report.totalRegularMinutes}m</td>
          <td class="mono num">${report.totalOvertimeMinutes > 0 ? `${escapeHtml(report.totalOvertimeDurationLabel)} (${report.totalOvertimeMinutes}m)` : "—"}</td>
          <td class="mono num">${escapeHtml(formatExactPayCurrency(report.totalEffectiveBasePay, currency))}</td>
          <td class="mono num" style="${report.totalAdditions > 0 ? "color:#15803D;" : ""}">${report.totalAdditions > 0 ? `+${escapeHtml(formatExactPayCurrency(report.totalAdditions, currency))}` : "—"}</td>
          <td class="mono num" style="${report.totalDeductions > 0 ? "color:#BE123C;" : ""}">${report.totalDeductions > 0 ? `-${escapeHtml(formatExactPayCurrency(report.totalDeductions, currency))}` : "—"}</td>
          <td class="mono num">${escapeHtml(formatExactPayCurrency(report.totalNetPay, currency))}</td>
        </tr>
      </tfoot>
    </table>

    <div class="signatures">
      <div class="sig-block">
        <div class="sig-line">Prepared By</div>
        <div class="sig-sub">${escapeHtml(preparedName)} · ${escapeHtml(preparedRole)}</div>
      </div>
      <div class="sig-block">
        <div class="sig-line">Approved By (Owner / Manager)</div>
        <div class="sig-sub">Signature &amp; Date</div>
      </div>
    </div>
  </section>`;

  return wrapPrintableDocument(
    `Combined Payroll Sheet (${report.startDate} to ${report.endDate})`,
    body,
  );
}

export function triggerFileDownload(params: {
  content: string;
  filename: string;
  mimeType: string;
}): void {
  if (typeof document === "undefined") return;
  const blob = new Blob([params.content], { type: params.mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = params.filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export type PayrollPaymentMethod = "Cash" | "GCash" | "Bank" | "Credit card";

export type PayrollEntryMode = "combined" | "per_staff";

export type PayrollPayoutItem = {
  staffId: string;
  staffName: string;
  employeeCode: string;
  workedMinutes: number;
  regularMinutes: number;
  overtimeMinutes: number;
  regularPay: number;
  overtimePay: number;
  effectiveBasePay: number;
  additionAmount: number;
  deductionAmount: number;
  netPay: number;
};

export type PayrollPayoutRecord = {
  id: string;
  startDate: string;
  endDate: string;
  payoutDate: string;
  paymentMethod: PayrollPaymentMethod;
  walletAccountId?: string | null;
  walletAccountName?: string | null;
  entryMode: PayrollEntryMode;
  totalAmount: number;
  staffCount: number;
  note: string | null;
  expenseIds: string[];
  createdAt: string;
  createdBy: string | null;
  cashDrawerDeducted?: boolean;
  cashDrawerAmount?: number;
  items: PayrollPayoutItem[];
};

export function normalizePayrollPaymentMethod(raw: unknown): PayrollPaymentMethod {
  const s = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (s === "gcash" || s === "digital_wallet" || s === "e-wallet" || s === "ewallet") {
    return "GCash";
  }
  if (s === "bank" || s === "bank_transfer" || s === "bank transfer") {
    return "Bank";
  }
  if (s === "credit card" || s === "card" || s === "credit_card") {
    return "Credit card";
  }
  return "Cash";
}

export function getPayrollPaymentMethodChannel(
  method: PayrollPaymentMethod,
): "cash" | "ewallet" | "bank" {
  if (method === "GCash") return "ewallet";
  if (method === "Bank" || method === "Credit card") return "bank";
  return "cash";
}

export function formatPayrollPaymentMethodLabel(
  method: PayrollPaymentMethod,
  walletAccountName?: string | null,
): string {
  if (method === "GCash") {
    const cleanWallet = walletAccountName?.trim();
    return cleanWallet ? `E-wallet · ${cleanWallet}` : "E-wallet / GCash";
  }
  if (method === "Bank") return "Bank transfer";
  return method;
}

export function normalizePayrollPayoutRecord(raw: unknown): PayrollPayoutRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const id = String(obj.id ?? "").trim();
  const startDate = String(obj.startDate ?? "").trim();
  const endDate = String(obj.endDate ?? "").trim();
  const payoutDate = String(obj.payoutDate ?? "").trim() || toLocalIsoDate();
  if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    return null;
  }

  const rawItems = Array.isArray(obj.items) ? obj.items : [];
  const items: PayrollPayoutItem[] = [];
  for (const item of rawItems) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const staffId = String(row.staffId ?? "").trim();
    if (!staffId) continue;
    items.push({
      staffId,
      staffName: String(row.staffName ?? "Staff member").trim() || "Staff member",
      employeeCode: String(row.employeeCode ?? "").trim(),
      workedMinutes: Math.max(0, Math.floor(Number(row.workedMinutes) || 0)),
      regularMinutes: Math.max(0, Math.floor(Number(row.regularMinutes) || 0)),
      overtimeMinutes: Math.max(0, Math.floor(Number(row.overtimeMinutes) || 0)),
      regularPay: roundToCentavos(Math.max(0, Number(row.regularPay) || 0)),
      overtimePay: roundToCentavos(Math.max(0, Number(row.overtimePay) || 0)),
      effectiveBasePay: roundToCentavos(Math.max(0, Number(row.effectiveBasePay) || 0)),
      additionAmount: roundToCentavos(Math.max(0, Number(row.additionAmount) || 0)),
      deductionAmount: roundToCentavos(Math.max(0, Number(row.deductionAmount) || 0)),
      netPay: roundToCentavos(Math.max(0, Number(row.netPay) || 0)),
    });
  }

  const paymentMethod = normalizePayrollPaymentMethod(obj.paymentMethod);
  const entryMode: PayrollEntryMode = obj.entryMode === "per_staff" ? "per_staff" : "combined";
  const expenseIds = Array.isArray(obj.expenseIds)
    ? obj.expenseIds.map((v) => String(v ?? "").trim()).filter(Boolean)
    : [];
  const totalFromItems = roundToCentavos(items.reduce((sum, it) => sum + it.netPay, 0));
  const rawTotal = Number(obj.totalAmount);
  const totalAmount =
    Number.isFinite(rawTotal) && rawTotal >= 0 ? roundToCentavos(rawTotal) : totalFromItems;
  const cashDrawerDeducted = paymentMethod === "Cash" && Boolean(obj.cashDrawerDeducted);
  const rawDrawerAmount = Number(obj.cashDrawerAmount);
  const cashDrawerAmount = cashDrawerDeducted
    ? Number.isFinite(rawDrawerAmount) && rawDrawerAmount > 0
      ? roundToCentavos(rawDrawerAmount)
      : totalAmount
    : 0;

  const walletAccountId =
    paymentMethod === "GCash" &&
    typeof obj.walletAccountId === "string" &&
    obj.walletAccountId.trim()
      ? obj.walletAccountId.trim()
      : null;
  const walletAccountName =
    paymentMethod === "GCash" &&
    typeof obj.walletAccountName === "string" &&
    obj.walletAccountName.trim()
      ? obj.walletAccountName.trim().slice(0, 80)
      : null;

  return {
    id,
    startDate,
    endDate,
    payoutDate: /^\d{4}-\d{2}-\d{2}$/.test(payoutDate) ? payoutDate : toLocalIsoDate(),
    paymentMethod,
    ...(walletAccountId ? { walletAccountId } : {}),
    ...(walletAccountName ? { walletAccountName } : {}),
    entryMode,
    totalAmount,
    staffCount: Math.max(items.length, Math.floor(Number(obj.staffCount) || 0)),
    note: typeof obj.note === "string" && obj.note.trim() ? obj.note.trim().slice(0, 200) : null,
    expenseIds,
    createdAt:
      typeof obj.createdAt === "string" && obj.createdAt ? obj.createdAt : new Date().toISOString(),
    createdBy:
      typeof obj.createdBy === "string" && obj.createdBy.trim() ? obj.createdBy.trim() : null,
    cashDrawerDeducted,
    cashDrawerAmount,
    items,
  };
}

export function findOverlappingPayrollPayouts(params: {
  payouts: readonly PayrollPayoutRecord[];
  staffId: string;
  startDate: string;
  endDate: string;
}): Array<{ payout: PayrollPayoutRecord; isExactMatch: boolean }> {
  const { payouts, staffId, startDate, endDate } = params;
  if (!staffId || !startDate || !endDate || startDate > endDate) return [];

  const matches: Array<{ payout: PayrollPayoutRecord; isExactMatch: boolean }> = [];
  for (const payout of payouts) {
    const hasStaff = payout.items.some((item) => item.staffId === staffId && item.netPay > 0);
    if (!hasStaff) continue;
    const overlaps = payout.startDate <= endDate && payout.endDate >= startDate;
    if (!overlaps) continue;
    matches.push({
      payout,
      isExactMatch: payout.startDate === startDate && payout.endDate === endDate,
    });
  }
  return matches.sort((a, b) => b.payout.createdAt.localeCompare(a.payout.createdAt));
}

export function buildPayrollExpenseTitle(params: {
  entryMode: PayrollEntryMode;
  startDate: string;
  endDate: string;
  staffCount: number;
  staffName?: string;
}): string {
  const rangeLabel = formatDateRangeLabel(params.startDate, params.endDate);
  if (params.entryMode === "per_staff") {
    const name = (params.staffName ?? "Staff member").trim() || "Staff member";
    return `Payroll — ${name} (${rangeLabel})`;
  }
  const count = Math.max(1, Math.floor(params.staffCount));
  return `Payroll (${rangeLabel}) · ${count} ${count === 1 ? "staff" : "staff"}`;
}

export function buildPayrollExpenseNote(params: {
  startDate: string;
  endDate: string;
  payoutDate: string;
  staffNames: readonly string[];
  walletAccountName?: string | null;
  userNote?: string | null;
}): string {
  const rangeLabel = formatDateRangeLabel(params.startDate, params.endDate);
  const cleanNames = params.staffNames.map((n) => n.trim()).filter(Boolean);
  const namesSummary =
    cleanNames.length <= 3
      ? cleanNames.join(", ")
      : `${cleanNames.slice(0, 3).join(", ")} +${cleanNames.length - 3} more`;
  const parts = [
    `Pay period: ${rangeLabel}`,
    `Paid: ${formatIsoDateDisplay(params.payoutDate)}`,
    ...(params.walletAccountName?.trim() ? [`Account: ${params.walletAccountName.trim()}`] : []),
    ...(namesSummary ? [`Staff: ${namesSummary}`] : []),
    ...(params.userNote?.trim() ? [`Ref: ${params.userNote.trim()}`] : []),
  ];
  return parts.join(" · ");
}

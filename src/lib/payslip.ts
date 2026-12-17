import { csvCell } from "@/lib/csv";
import {
  computePayrollBreakdown,
  computeShiftDurationMs,
  formatExactPayCurrency,
  formatShiftClockTime,
  formatShiftDuration,
  MINUTES_PER_WORKDAY,
  STANDARD_WORKDAY_HOURS,
  type AttendanceShiftRecord,
} from "@/lib/employee-id";

export type PayslipStaffInput = {
  id: string;
  name: string;
  employeeCode?: string | null;
  role: string;
  dailyRate: number;
};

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
  isLegacyCredit: boolean;
  workedMinutes: number;
  durationLabel: string;
  dailyRate: number;
  shiftPay: number;
  statusLabel: "On shift" | "Completed" | "Legacy 8h";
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
  workedMinutes: number;
  durationLabel: string;
  shiftCount: number;
  openShiftCount: number;
  netPay: number;
  shifts: TimeHistoryShiftItem[];
};

export type TimeHistoryReport = {
  startDate: string;
  endDate: string;
  staffCount: number;
  totalShifts: number;
  totalMinutes: number;
  totalDurationLabel: string;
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
): { workedMinutes: number; isOpenShift: boolean; isLegacyCredit: boolean } {
  if (!row.timeIn) {
    return { workedMinutes: 0, isOpenShift: false, isLegacyCredit: false };
  }
  const todayStr = new Date(nowMs).toISOString().slice(0, 10);
  if (row.timeOut) {
    const mins = Math.floor(computeShiftDurationMs(row.timeIn, row.timeOut, nowMs) / 60_000);
    return { workedMinutes: Math.max(0, mins), isOpenShift: false, isLegacyCredit: false };
  }
  if (row.workDate && row.workDate < todayStr) {
    return { workedMinutes: MINUTES_PER_WORKDAY, isOpenShift: false, isLegacyCredit: true };
  }
  const mins = Math.floor(computeShiftDurationMs(row.timeIn, null, nowMs) / 60_000);
  return { workedMinutes: Math.max(0, mins), isOpenShift: true, isLegacyCredit: false };
}

export function buildTimeHistoryReport(params: {
  staff: readonly PayslipStaffInput[];
  attendanceLogs: readonly AttendanceShiftRecord[];
  startDate: string;
  endDate: string;
  employeeId?: string | null;
  nowMs?: number;
}): TimeHistoryReport {
  const startDate = params.startDate.trim();
  const endDate = params.endDate.trim();
  const nowMs = params.nowMs ?? Date.now();
  const targetEmployeeId =
    params.employeeId && params.employeeId !== "all" ? params.employeeId : null;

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

  const shiftsByStaff = new Map<string, TimeHistoryShiftItem[]>();
  const allShifts: TimeHistoryShiftItem[] = [];

  for (const row of filteredLogs) {
    const member = staffById.get(row.employeeId);
    const employeeName = member?.name ?? "Former staff";
    const employeeCode = String(member?.employeeCode ?? "").trim();
    const role = member?.role ?? "Staff";
    const dailyRate = member?.dailyRate ?? 0;

    const { workedMinutes, isOpenShift, isLegacyCredit } = computeAttendanceRowMinutes(row, nowMs);
    const rowBreakdown = computePayrollBreakdown({ dailyRate, workedMinutes });
    const statusLabel: TimeHistoryShiftItem["statusLabel"] = isOpenShift
      ? "On shift"
      : isLegacyCredit
        ? "Legacy 8h"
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
        : isLegacyCredit
          ? "Auto 8h"
          : formatShiftClockTime(row.timeOut),
      isOpenShift,
      isLegacyCredit,
      workedMinutes,
      durationLabel: formatShiftDuration(workedMinutes * 60_000),
      dailyRate,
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
    const breakdown = computePayrollBreakdown({ dailyRate, workedMinutes });
    return {
      staffId,
      name: member?.name ?? staffShifts[0]?.employeeName ?? "Staff member",
      employeeCode: String(member?.employeeCode ?? staffShifts[0]?.employeeCode ?? "").trim(),
      role: member?.role ?? staffShifts[0]?.role ?? "Staff",
      dailyRate: breakdown.dailyRate,
      hourlyRate: breakdown.hourlyRate,
      perMinuteRate: breakdown.perMinuteRate,
      workedMinutes: breakdown.workedMinutes,
      durationLabel: formatShiftDuration(breakdown.workedMinutes * 60_000),
      shiftCount: staffShifts.length,
      openShiftCount: staffShifts.filter((s) => s.isOpenShift).length,
      netPay: breakdown.pay,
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
      if (staffShifts.length === 0) continue;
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
  const totalNetPay = roundToCentavos(payslips.reduce((sum, p) => sum + p.netPay, 0));

  return {
    startDate,
    endDate,
    staffCount: payslips.length,
    totalShifts: allShifts.length,
    totalMinutes,
    totalDurationLabel: formatShiftDuration(totalMinutes * 60_000),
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
    "Worked Minutes",
    "Daily Rate",
    "Hourly Rate",
    "Per-Minute Rate",
    "Shift Pay",
    "Period Net Pay",
    "Currency",
  ];

  const rows: string[] = [headers.map((h) => csvCell(h)).join(",")];

  if (report.shifts.length === 0) {
    for (const p of report.payslips) {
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
          p.workedMinutes,
          p.dailyRate.toFixed(2),
          p.hourlyRate.toFixed(2),
          p.perMinuteRate.toFixed(2),
          "0.00",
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
    });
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
        shift.workedMinutes,
        breakdown.dailyRate.toFixed(2),
        breakdown.hourlyRate.toFixed(2),
        breakdown.perMinuteRate.toFixed(2),
        shift.shiftPay.toFixed(2),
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
      "Worked Minutes",
      "Total Duration",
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
      payslip.workedMinutes,
      payslip.durationLabel,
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
      "Worked Minutes",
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
        s.workedMinutes,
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
    font-family: 'Plus Jakarta Sans', 'Segoe UI', system-ui, -apple-system, sans-serif;
    background: #FFFFFF;
    color: #0F172A;
    font-size: 13px;
    line-height: 1.45;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .mono {
    font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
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
    font-weight: 800;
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
    font-weight: 800;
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
    font-weight: 800;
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
    font-weight: 800;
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
    font-weight: 800;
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
    font-weight: 800;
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
  .kpi-value { margin-top: 2px; font-size: 16px; font-weight: 800; color: #0F172A; font-variant-numeric: tabular-nums; }
  @media print {
    body { padding: 0; }
    .sheet { border: 1px solid #CBD5E1; margin: 0 auto; }
  }
`;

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

  const shiftRowsHtml =
    payslip.shifts.length > 0
      ? `<table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Clock In</th>
              <th>Clock Out</th>
              <th>Status</th>
              <th class="num">Duration</th>
              <th class="num">Minutes</th>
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
                  <td>${escapeHtml(s.statusLabel)}</td>
                  <td class="mono num">${escapeHtml(s.durationLabel)}</td>
                  <td class="mono num">${s.workedMinutes}</td>
                  <td class="mono num">${escapeHtml(formatExactPayCurrency(s.shiftPay, currency))}</td>
                </tr>`,
              )
              .join("")}
          </tbody>
          <tfoot>
            <tr>
              <td colspan="4">Total (${payslip.shiftCount} ${payslip.shiftCount === 1 ? "shift" : "shifts"})</td>
              <td class="mono num">${escapeHtml(payslip.durationLabel)}</td>
              <td class="mono num">${payslip.workedMinutes}</td>
              <td class="mono num">${escapeHtml(formatExactPayCurrency(payslip.netPay, currency))}</td>
            </tr>
          </tfoot>
        </table>`
      : `<div class="empty-note">No attendance shifts recorded for this employee between ${escapeHtml(periodLabel)}.</div>`;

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
        <div class="breakdown-label">Worked Time <span class="breakdown-sub">(${payslip.shiftCount} ${payslip.shiftCount === 1 ? "shift" : "shifts"} · ${escapeHtml(payslip.durationLabel)})</span></div>
        <div class="mono num">${payslip.workedMinutes} min</div>
      </div>
    </div>

    <div class="net-pay-box">
      <div>
        <div class="net-pay-label">Net Pay</div>
        <div class="net-pay-formula mono">${escapeHtml(formatExactPayCurrency(payslip.perMinuteRate, currency))}/min × ${payslip.workedMinutes} completed min</div>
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
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@500;700&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap" />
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

  const rowsHtml =
    report.payslips.length > 0
      ? report.payslips
          .map(
            (p) => `<tr>
              <td><strong>${escapeHtml(p.name)}</strong><div style="font-size:11px;color:#64748B;">${escapeHtml(p.role)}</div></td>
              <td class="mono">${escapeHtml(p.employeeCode || "—")}</td>
              <td class="mono num">${p.shiftCount}</td>
              <td class="mono num">${escapeHtml(formatExactPayCurrency(p.dailyRate, currency))}</td>
              <td class="mono num">${escapeHtml(formatExactPayCurrency(p.hourlyRate, currency))}</td>
              <td class="mono num">${escapeHtml(formatExactPayCurrency(p.perMinuteRate, currency))}</td>
              <td class="mono num">${escapeHtml(p.durationLabel)} (${p.workedMinutes}m)</td>
              <td class="mono num" style="font-weight:800;">${escapeHtml(formatExactPayCurrency(p.netPay, currency))}</td>
            </tr>`,
          )
          .join("")
      : `<tr><td colspan="8" style="text-align:center;color:#64748B;padding:18px;">No shifts found in this date range.</td></tr>`;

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
        <div class="kpi-label">Worked Time</div>
        <div class="kpi-value mono">${escapeHtml(report.totalDurationLabel)}</div>
      </div>
      <div class="kpi-box">
        <div class="kpi-label">Total Net Pay</div>
        <div class="kpi-value mono">${escapeHtml(formatExactPayCurrency(report.totalNetPay, currency))}</div>
      </div>
    </div>

    <div class="section-title">Staff Payroll Breakdown (${STANDARD_WORKDAY_HOURS}h Standard Workday)</div>
    <table>
      <thead>
        <tr>
          <th>Staff</th>
          <th>ID</th>
          <th class="num">Shifts</th>
          <th class="num">Daily</th>
          <th class="num">Hourly</th>
          <th class="num">Per Min</th>
          <th class="num">Worked Time</th>
          <th class="num">Net Pay</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
      <tfoot>
        <tr>
          <td colspan="2">Total</td>
          <td class="mono num">${report.totalShifts}</td>
          <td colspan="3"></td>
          <td class="mono num">${escapeHtml(report.totalDurationLabel)} (${report.totalMinutes}m)</td>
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

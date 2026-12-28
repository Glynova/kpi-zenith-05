import { useCallback, useEffect, useMemo, useState } from "react";
import { Calendar, Download, Eye, FileSpreadsheet, Printer, RotateCcw } from "lucide-react";
import { toast } from "sonner";

import { InlineStatus, LedgerSurface, SegmentedBar } from "@/components/financial-ui";
import {
  PayslipAdjustmentDialog,
  type PayslipAdjustmentTarget,
} from "@/components/payslip-adjustment-dialog";
import { ShiftOvertimeDialog, type ShiftOvertimeTarget } from "@/components/shift-overtime-dialog";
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
  formatExactPayCurrency,
  formatOvertimeMultiplierLabel,
  STANDARD_WORKDAY_HOURS,
  type AttendanceShiftRecord,
} from "@/lib/employee-id";
import {
  buildBatchPayslipsHtml,
  buildCombinedPayrollSheetHtml,
  buildIndividualPayslipHtml,
  buildStaffPayslipCsv,
  buildTimeHistoryCsv,
  buildTimeHistoryReport,
  formatDateRangeLabel,
  formatOvertimeRuleLabel,
  getAttendanceDatePresets,
  triggerFileDownload,
  type AttendanceDatePresetId,
  type PayslipBusinessInfo,
  type StaffPayslipData,
} from "@/lib/payslip";
import { canAdjustPayslipPay, canAdjustShiftOvertime } from "@/lib/permissions";
import { printHtmlDocument } from "@/lib/print-frame";
import { useShopStore } from "@/lib/shop-store";
import { useWorkspaceWriteAccess } from "@/lib/subscription-guard";

type PreviewDocumentState =
  | { kind: "single"; payslip: StaffPayslipData }
  | { kind: "all"; mode: "batch" | "combined" }
  | null;

function sanitizeFilenamePart(raw: string): string {
  return (
    raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "staff"
  );
}

export function TimeHistoryPayslipsPanel({
  initialStartDate,
  initialEndDate,
  initialStaffId,
  preparedByRoleLabel,
  nowMs,
  onFilterChange,
}: {
  initialStartDate?: string;
  initialEndDate?: string;
  initialStaffId?: string;
  preparedByRoleLabel: string;
  nowMs: number;
  onFilterChange?: (next: { from: string; to: string; staffId: string }) => void;
}) {
  const { role } = useBusiness();
  const canAdjustOt = canAdjustShiftOvertime(role);
  const canAdjustPay = canAdjustPayslipPay(role);
  const { isReadOnly } = useWorkspaceWriteAccess();
  const { state, fetchAttendanceHistory } = useShopStore();
  const presets = useMemo(() => getAttendanceDatePresets(), []);
  const defaultPreset = presets.find((p) => p.id === "last14") ?? presets[0]!;

  const [startDate, setStartDate] = useState(initialStartDate || defaultPreset.startDate);
  const [endDate, setEndDate] = useState(initialEndDate || defaultPreset.endDate);
  const [selectedStaffId, setSelectedStaffId] = useState(initialStaffId || "all");
  const [historyRows, setHistoryRows] = useState<AttendanceShiftRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<PreviewDocumentState>(null);
  const [overtimeTarget, setOvertimeTarget] = useState<ShiftOvertimeTarget | null>(null);
  const [payAdjustmentTarget, setPayAdjustmentTarget] = useState<PayslipAdjustmentTarget | null>(
    null,
  );

  const activePresetId = useMemo<AttendanceDatePresetId | null>(() => {
    const matched = presets.find((p) => p.startDate === startDate && p.endDate === endDate);
    return matched?.id ?? null;
  }, [presets, startDate, endDate]);

  const isInvalidRange = Boolean(startDate && endDate && startDate > endDate);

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
        employeeId: selectedStaffId === "all" ? null : selectedStaffId,
      });
      setHistoryRows(fetched);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load time history.");
    } finally {
      setLoadingHistory(false);
    }
  }, [fetchAttendanceHistory, startDate, endDate, selectedStaffId]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory, state.attendanceLogs.length]);

  useEffect(() => {
    onFilterChange?.({ from: startDate, to: endDate, staffId: selectedStaffId });
  }, [startDate, endDate, selectedStaffId, onFilterChange]);

  // Merge fetched historical logs with latest in-memory attendance state so live shifts stay fresh
  const mergedLogs = useMemo(() => {
    const byId = new Map<string, AttendanceShiftRecord>();
    for (const row of historyRows) {
      byId.set(row.id, row);
    }
    for (const row of state.attendanceLogs) {
      if (!row.workDate) continue;
      if (row.workDate < startDate || row.workDate > endDate) continue;
      if (selectedStaffId !== "all" && row.employeeId !== selectedStaffId) continue;
      byId.set(row.id, row);
    }
    return Array.from(byId.values());
  }, [historyRows, state.attendanceLogs, startDate, endDate, selectedStaffId]);

  const report = useMemo(
    () =>
      buildTimeHistoryReport({
        staff: state.staff,
        attendanceLogs: mergedLogs,
        payslipAdjustments: state.payslipAdjustments,
        startDate,
        endDate,
        employeeId: selectedStaffId,
        nowMs,
      }),
    [state.staff, mergedLogs, state.payslipAdjustments, startDate, endDate, selectedStaffId, nowMs],
  );

  const businessInfo = useMemo<PayslipBusinessInfo>(
    () => ({
      shopName: state.shopName || "Daraven Business",
      address: state.address || null,
      tin: state.tin || null,
      currency: state.currency || "₱",
      preparedByName: state.userName || state.userEmail || "Management",
      preparedByRole: preparedByRoleLabel,
    }),
    [
      state.shopName,
      state.address,
      state.tin,
      state.currency,
      state.userName,
      state.userEmail,
      preparedByRoleLabel,
    ],
  );

  function applyPreset(presetId: AttendanceDatePresetId) {
    const found = presets.find((p) => p.id === presetId);
    if (!found) return;
    setStartDate(found.startDate);
    setEndDate(found.endDate);
  }

  function resetFilters() {
    setStartDate(defaultPreset.startDate);
    setEndDate(defaultPreset.endDate);
    setSelectedStaffId("all");
  }

  async function handlePrintIndividual(payslip: StaffPayslipData) {
    const html = buildIndividualPayslipHtml({
      payslip,
      business: businessInfo,
      startDate,
      endDate,
    });
    const ok = await printHtmlDocument(html);
    if (ok) {
      toast.success(`Opened print view for ${payslip.name}'s payslip`);
    } else {
      toast.error("Could not open print dialog.");
    }
  }

  function handleDownloadIndividualHtml(payslip: StaffPayslipData) {
    const html = buildIndividualPayslipHtml({
      payslip,
      business: businessInfo,
      startDate,
      endDate,
    });
    triggerFileDownload({
      content: html,
      filename: `payslip-${sanitizeFilenamePart(payslip.name)}-${startDate}-to-${endDate}.html`,
      mimeType: "text/html;charset=utf-8",
    });
    toast.success(`Downloaded payslip for ${payslip.name}`);
  }

  function handleDownloadIndividualCsv(payslip: StaffPayslipData) {
    const csv = buildStaffPayslipCsv({
      payslip,
      businessName: businessInfo.shopName,
      currency: businessInfo.currency,
      startDate,
      endDate,
    });
    triggerFileDownload({
      content: csv,
      filename: `payslip-${sanitizeFilenamePart(payslip.name)}-${startDate}-to-${endDate}.csv`,
      mimeType: "text/csv;charset=utf-8",
    });
    toast.success(`Downloaded CSV payslip for ${payslip.name}`);
  }

  async function handlePrintBatch() {
    if (report.payslips.length === 0) return;
    const html = buildBatchPayslipsHtml({
      payslips: report.payslips,
      business: businessInfo,
      startDate,
      endDate,
    });
    const ok = await printHtmlDocument(html);
    if (ok) {
      toast.success(`Opened print view for ${report.payslips.length} staff payslips`);
    } else {
      toast.error("Could not open print dialog.");
    }
  }

  function handleDownloadBatchHtml() {
    if (report.payslips.length === 0) return;
    const html = buildBatchPayslipsHtml({
      payslips: report.payslips,
      business: businessInfo,
      startDate,
      endDate,
    });
    triggerFileDownload({
      content: html,
      filename: `payslips-batch-${startDate}-to-${endDate}.html`,
      mimeType: "text/html;charset=utf-8",
    });
    toast.success(`Downloaded batch payslips (${report.payslips.length} staff)`);
  }

  async function handlePrintCombined() {
    const html = buildCombinedPayrollSheetHtml({
      report,
      business: businessInfo,
    });
    const ok = await printHtmlDocument(html);
    if (ok) {
      toast.success("Opened print view for combined payroll sheet");
    } else {
      toast.error("Could not open print dialog.");
    }
  }

  function handleDownloadCombinedHtml() {
    const html = buildCombinedPayrollSheetHtml({
      report,
      business: businessInfo,
    });
    triggerFileDownload({
      content: html,
      filename: `payroll-sheet-${startDate}-to-${endDate}.html`,
      mimeType: "text/html;charset=utf-8",
    });
    toast.success("Downloaded combined payroll sheet");
  }

  function handleDownloadReportCsv() {
    const csv = buildTimeHistoryCsv({
      report,
      currency: businessInfo.currency,
    });
    const staffSuffix =
      selectedStaffId !== "all" && report.payslips[0]
        ? sanitizeFilenamePart(report.payslips[0].name)
        : "all-staff";
    triggerFileDownload({
      content: csv,
      filename: `time-history-${staffSuffix}-${startDate}-to-${endDate}.csv`,
      mimeType: "text/csv;charset=utf-8",
    });
    toast.success("Downloaded time history CSV");
  }

  const singleSelectedPayslip =
    selectedStaffId !== "all" && report.payslips.length === 1 ? report.payslips[0]! : null;

  return (
    <div className="space-y-5">
      {/* Filter & Export Controls */}
      <LedgerSurface className="p-4 sm:p-5">
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-foreground">
                Staff time history &amp; payslips
              </h2>
              <p className="text-xs text-muted-foreground">
                Filter shifts by custom date range or staff member, then preview, print, or download
                payslips.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {presets.map((preset) => {
                const active = activePresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset.id)}
                    className={`whitespace-nowrap shrink-0 rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                      active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="space-y-1">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                <Calendar className="size-3.5" />
                From date
              </span>
              <input
                type="date"
                value={startDate}
                max={endDate || undefined}
                onChange={(e) => setStartDate(e.target.value)}
                className="h-10 w-full rounded-lg border border-border bg-background px-3 font-mono text-xs font-medium tabular-nums text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              />
            </label>

            <label className="space-y-1">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                <Calendar className="size-3.5" />
                To date
              </span>
              <input
                type="date"
                value={endDate}
                min={startDate || undefined}
                onChange={(e) => setEndDate(e.target.value)}
                className="h-10 w-full rounded-lg border border-border bg-background px-3 font-mono text-xs font-medium tabular-nums text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              />
            </label>

            <label className="space-y-1">
              <span className="block text-xs font-semibold text-muted-foreground">Staff</span>
              <select
                value={selectedStaffId}
                onChange={(e) => setSelectedStaffId(e.target.value)}
                className="h-10 w-full rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              >
                <option value="all">All staff ({state.staff.length})</option>
                {state.staff.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.name}
                    {st.employeeCode ? ` (${st.employeeCode})` : ""}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {isInvalidRange ? (
            <p className="text-xs font-medium text-destructive">
              &ldquo;From date&rdquo; must be on or before &ldquo;To date&rdquo;.
            </p>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            <span className="text-xs text-muted-foreground tabular-nums">
              Period:{" "}
              <strong className="text-foreground">
                {formatDateRangeLabel(startDate, endDate)}
              </strong>
              <span aria-hidden="true"> · </span>
              <span>{STANDARD_WORKDAY_HOURS}h standard workday</span>
            </span>

            <div className="flex flex-wrap items-center gap-2">
              {singleSelectedPayslip ? (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setPreviewDoc({ kind: "single", payslip: singleSelectedPayslip })
                    }
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted/60"
                  >
                    <Eye className="size-3.5" />
                    Preview payslip
                  </button>
                  <button
                    type="button"
                    onClick={() => void handlePrintIndividual(singleSelectedPayslip)}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
                  >
                    <Printer className="size-3.5" />
                    Print / Save PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadIndividualHtml(singleSelectedPayslip)}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted/60"
                  >
                    <Download className="size-3.5" />
                    Download HTML
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadIndividualCsv(singleSelectedPayslip)}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted/60"
                  >
                    <FileSpreadsheet className="size-3.5" />
                    Download CSV
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={report.payslips.length === 0}
                    onClick={() => setPreviewDoc({ kind: "all", mode: "batch" })}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted/60 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Eye className="size-3.5" />
                    Preview payslips
                  </button>
                  <button
                    type="button"
                    disabled={report.payslips.length === 0}
                    onClick={() => void handlePrintBatch()}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Printer className="size-3.5" />
                    Print all payslips
                  </button>
                  <button
                    type="button"
                    disabled={report.payslips.length === 0}
                    onClick={() => void handlePrintCombined()}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted/60 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Printer className="size-3.5" />
                    Combined sheet
                  </button>
                  <button
                    type="button"
                    disabled={report.payslips.length === 0}
                    onClick={handleDownloadBatchHtml}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted/60 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Download className="size-3.5" />
                    Download HTML
                  </button>
                  <button
                    type="button"
                    disabled={report.payslips.length === 0 && report.shifts.length === 0}
                    onClick={handleDownloadReportCsv}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted/60 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <FileSpreadsheet className="size-3.5" />
                    Download CSV
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </LedgerSurface>

      {/* Summary Navy Card */}
      <dl className="shop-navy-card grid grid-cols-1 divide-y divide-white/15 overflow-hidden sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
        <div className="min-w-0 px-4 py-4 sm:px-5">
          <dt className="text-xs font-medium text-white/75">Staff included</dt>
          <dd className="mt-1 font-display text-xl font-extrabold tracking-tight tabular-nums text-white sm:text-2xl">
            {report.staffCount}
          </dd>
          <dd className="mt-0.5 text-xs text-white/70 tabular-nums">
            {selectedStaffId === "all" ? "With shifts in range" : "Filtered employee"}
          </dd>
        </div>

        <div className="min-w-0 px-4 py-4 sm:px-5">
          <dt className="text-xs font-medium text-white/75">Shifts logged</dt>
          <dd className="mt-1 font-display text-xl font-extrabold tracking-tight tabular-nums text-white sm:text-2xl">
            {report.totalShifts}
          </dd>
          <dd className="mt-0.5 text-xs text-white/70 tabular-nums">
            {formatDateRangeLabel(startDate, endDate)}
          </dd>
        </div>

        <div className="min-w-0 px-4 py-4 sm:px-5">
          <dt className="text-xs font-medium text-white/75">Worked time</dt>
          <dd className="mt-1 font-display text-xl font-extrabold tracking-tight tabular-nums text-white sm:text-2xl">
            {report.totalDurationLabel}
          </dd>
          <dd className="mt-0.5 text-xs text-white/70 tabular-nums">
            {report.totalMinutes} completed min
            {report.totalOvertimeMinutes > 0 ? (
              <>
                {" "}
                ·{" "}
                <span className="font-semibold text-amber-300">
                  {report.totalOvertimeDurationLabel} OT
                </span>
              </>
            ) : null}
          </dd>
        </div>

        <div className="min-w-0 px-4 py-4 sm:px-5">
          <dt className="text-xs font-medium text-white/75">Total net pay</dt>
          <dd
            className={`mt-1 font-display text-xl font-extrabold tracking-tight tabular-nums sm:text-2xl ${
              report.totalNetPay > 0 ? "text-[#6EE7B7]" : "text-white/75"
            }`}
          >
            {formatExactPayCurrency(report.totalNetPay, businessInfo.currency)}
          </dd>
          <dd className="mt-0.5 text-xs text-white/70 tabular-nums">
            {report.totalAdditions > 0 ||
            report.totalDeductions > 0 ||
            report.payslips.some((p) => p.isBasePayOverridden) ? (
              <>
                Base {formatExactPayCurrency(report.totalEffectiveBasePay, businessInfo.currency)} ·{" "}
                +{formatExactPayCurrency(report.totalAdditions, businessInfo.currency)} · -
                {formatExactPayCurrency(report.totalDeductions, businessInfo.currency)}
              </>
            ) : (
              <>
                Reg {formatExactPayCurrency(report.totalRegularPay, businessInfo.currency)} · OT{" "}
                {formatExactPayCurrency(report.totalOvertimePay, businessInfo.currency)}
              </>
            )}
          </dd>
        </div>
      </dl>

      {loadError ? (
        <LedgerSurface className="flex flex-wrap items-center justify-between gap-3 p-4">
          <p className="text-xs font-medium text-destructive">{loadError}</p>
          <button
            type="button"
            onClick={() => void loadHistory()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted/60"
          >
            <RotateCcw className="size-3.5" />
            Retry
          </button>
        </LedgerSurface>
      ) : loadingHistory ? (
        <LedgerSurface divided>
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="space-y-1.5">
                <div className="h-3.5 w-36 animate-pulse rounded bg-muted" />
                <div className="h-3 w-56 animate-pulse rounded bg-muted/70" />
              </div>
              <div className="h-4 w-20 animate-pulse rounded bg-muted" />
            </div>
          ))}
        </LedgerSurface>
      ) : report.payslips.length === 0 && report.shifts.length === 0 ? (
        <LedgerSurface className="p-8 text-center">
          <h3 className="font-display text-base font-bold text-foreground">
            No attendance shifts found in this date range
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            Try expanding the custom date range or resetting the staff filter to inspect recorded
            shifts and generate payslips.
          </p>
          <div className="mt-4 flex justify-center">
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-3.5 text-xs font-semibold text-foreground hover:bg-muted/60"
            >
              <RotateCcw className="size-3.5" />
              Reset to last 14 days
            </button>
          </div>
        </LedgerSurface>
      ) : (
        <div className="space-y-5">
          {/* Per-Staff Payroll Summary & Payslip Actions */}
          <LedgerSurface divided>
            <div className="flex items-center justify-between gap-3 px-4 py-2.5">
              <span className="text-xs font-semibold text-muted-foreground">
                Staff payroll summary &amp; individual payslips
              </span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {report.payslips.length} {report.payslips.length === 1 ? "person" : "people"}
              </span>
            </div>

            {report.payslips.map((p) => (
              <div
                key={p.staffId}
                className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="text-sm font-semibold text-foreground">{p.name}</span>
                    {p.employeeCode ? (
                      <>
                        <span className="text-xs text-muted-foreground" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
                          {p.employeeCode}
                        </span>
                      </>
                    ) : null}
                    <span className="text-xs text-muted-foreground" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-xs text-muted-foreground">{p.role}</span>
                    {p.openShiftCount > 0 ? (
                      <>
                        <span className="text-xs text-muted-foreground" aria-hidden="true">
                          ·
                        </span>
                        <InlineStatus tone="nominal">On shift</InlineStatus>
                      </>
                    ) : null}
                    {(p.missingClockOutCount ?? 0) > 0 ? (
                      <>
                        <span className="text-xs text-muted-foreground" aria-hidden="true">
                          ·
                        </span>
                        <InlineStatus tone="accent">
                          {p.missingClockOutCount} missing clock-out
                        </InlineStatus>
                      </>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground tabular-nums">
                    <span>
                      {p.workingDays} {p.workingDays === 1 ? "working day" : "working days"} ·{" "}
                      {p.shiftCount} {p.shiftCount === 1 ? "shift" : "shifts"}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {p.workedMinutes} min ({p.durationLabel})
                    </span>
                    {p.overtimeMinutes > 0 ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono font-semibold text-amber-600 dark:text-amber-400">
                          {p.regularMinutes}m reg · {p.overtimeDurationLabel} ({p.overtimeMinutes}m)
                          OT
                        </span>
                      </>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-1.5 font-mono text-xs text-muted-foreground tabular-nums">
                    <span>
                      Reg {formatExactPayCurrency(p.regularPay, businessInfo.currency)} (
                      {formatExactPayCurrency(p.perMinuteRate, businessInfo.currency)}/min ×{" "}
                      {p.regularMinutes}m)
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      OT{" "}
                      {formatOvertimeRuleLabel({
                        overtimeMode: p.overtimeMode,
                        overtimeMultiplier: p.overtimeMultiplier,
                        overtimeHourlyRate: p.overtimeHourlyRate,
                        currency: businessInfo.currency,
                      })}{" "}
                      = {formatExactPayCurrency(p.overtimePay, businessInfo.currency)}
                    </span>
                  </div>
                  {p.isBasePayOverridden ||
                  p.additionAmount > 0 ||
                  p.deductionAmount > 0 ||
                  p.adjustmentNote ? (
                    <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground tabular-nums">
                      {p.isBasePayOverridden ? (
                        <span className="font-mono font-semibold text-foreground">
                          Base override{" "}
                          {formatExactPayCurrency(p.effectiveBasePay, businessInfo.currency)}{" "}
                          <span className="font-normal text-muted-foreground">
                            (calc {formatExactPayCurrency(p.calculatedPay, businessInfo.currency)})
                          </span>
                        </span>
                      ) : null}
                      {p.additionAmount > 0 ? (
                        <>
                          {p.isBasePayOverridden ? <span aria-hidden="true">·</span> : null}
                          <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                            +{formatExactPayCurrency(p.additionAmount, businessInfo.currency)} add
                            {p.additionSource === "default" ? " (recurring)" : ""}
                          </span>
                        </>
                      ) : null}
                      {p.deductionAmount > 0 ? (
                        <>
                          {p.isBasePayOverridden || p.additionAmount > 0 ? (
                            <span aria-hidden="true">·</span>
                          ) : null}
                          <span className="font-mono font-semibold text-rose-600 dark:text-rose-400">
                            -{formatExactPayCurrency(p.deductionAmount, businessInfo.currency)} ded
                            {p.deductionSource === "default" ? " (recurring)" : ""}
                          </span>
                        </>
                      ) : null}
                      {p.adjustmentNote ? (
                        <>
                          {p.isBasePayOverridden ||
                          p.additionAmount > 0 ||
                          p.deductionAmount > 0 ? (
                            <span aria-hidden="true">·</span>
                          ) : null}
                          <span className="truncate">{p.adjustmentNote}</span>
                        </>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end">
                  <div className="text-left sm:text-right">
                    <div className="text-xs font-medium text-muted-foreground">Net pay</div>
                    <div className="font-mono text-base font-bold tabular-nums text-foreground">
                      {formatExactPayCurrency(p.netPay, businessInfo.currency)}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {canAdjustPay && !isReadOnly ? (
                      <button
                        type="button"
                        onClick={() => {
                          const member = state.staff.find((s) => s.id === p.staffId);
                          const periodKey = buildPayslipAdjustmentKey({
                            staffId: p.staffId,
                            startDate,
                            endDate,
                          });
                          setPayAdjustmentTarget({
                            staffId: p.staffId,
                            staffName: p.name,
                            startDate,
                            endDate,
                            regularPay: p.regularPay,
                            overtimePay: p.overtimePay,
                            calculatedPay: p.calculatedPay,
                            defaultAddition: member?.defaultAddition ?? p.defaultAddition,
                            defaultDeduction: member?.defaultDeduction ?? p.defaultDeduction,
                            defaultAdjustmentNote:
                              member?.defaultAdjustmentNote ?? p.adjustmentNote,
                            periodAdjustment: state.payslipAdjustments[periodKey] ?? null,
                          });
                        }}
                        className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-md border border-border bg-background px-2.5 text-xs font-semibold text-foreground hover:bg-muted/60"
                      >
                        Adjust pay
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => setPreviewDoc({ kind: "single", payslip: p })}
                      className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-border bg-background px-2.5 text-xs font-semibold text-foreground hover:bg-muted/60"
                    >
                      <Eye className="size-3.5" />
                      Payslip
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePrintIndividual(p)}
                      title={`Print ${p.name}'s payslip`}
                      className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-border bg-background px-2.5 text-xs font-semibold text-foreground hover:bg-muted/60"
                    >
                      <Printer className="size-3.5" />
                      Print
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadIndividualHtml(p)}
                      title={`Download ${p.name}'s payslip HTML`}
                      className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-border bg-background px-2.5 text-xs font-semibold text-foreground hover:bg-muted/60"
                    >
                      <Download className="size-3.5" />
                      HTML
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadIndividualCsv(p)}
                      title={`Download ${p.name}'s payslip CSV`}
                      className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-border bg-background px-2.5 text-xs font-semibold text-foreground hover:bg-muted/60"
                    >
                      <FileSpreadsheet className="size-3.5" />
                      CSV
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </LedgerSurface>

          {/* Detailed Shift History Ledger Table */}
          <LedgerSurface>
            <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5">
              <span className="text-xs font-semibold text-muted-foreground">
                Chronological shift time history
              </span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {report.totalShifts} {report.totalShifts === 1 ? "shift" : "shifts"}
              </span>
            </div>

            {report.shifts.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-muted-foreground">
                No shifts recorded for this selection in {formatDateRangeLabel(startDate, endDate)}.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-border bg-muted/40 text-xs font-semibold text-muted-foreground">
                      <th className="px-4 py-2.5">Date</th>
                      <th className="px-4 py-2.5">Staff</th>
                      <th className="px-4 py-2.5">Clock in</th>
                      <th className="px-4 py-2.5">Clock out</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">Duration</th>
                      <th className="px-4 py-2.5 text-right">OT</th>
                      <th className="px-4 py-2.5 text-right">Minutes</th>
                      <th className="px-4 py-2.5 text-right">Shift pay</th>
                      {canAdjustOt && !isReadOnly ? (
                        <th className="px-4 py-2.5 text-right">Action</th>
                      ) : null}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {report.shifts.map((shift) => {
                      const hasOtDisplay =
                        shift.overtimeMinutes > 0 || shift.overtimeSource === "manual";
                      return (
                        <tr key={shift.id} className="hover:bg-muted/30">
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono tabular-nums text-foreground">
                            {shift.workDate}
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="font-medium text-foreground">{shift.employeeName}</div>
                            <div className="text-xs text-muted-foreground">
                              {shift.employeeCode ? (
                                <span className="font-mono tabular-nums">
                                  {shift.employeeCode} ·{" "}
                                </span>
                              ) : null}
                              {shift.role}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono tabular-nums text-foreground">
                            {shift.clockInLabel}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 font-mono tabular-nums text-muted-foreground">
                            {shift.clockOutLabel}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5">
                            <InlineStatus
                              tone={
                                shift.isOpenShift
                                  ? "nominal"
                                  : shift.isMissingClockOut
                                    ? "accent"
                                    : "muted"
                              }
                            >
                              {shift.statusLabel}
                            </InlineStatus>
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums text-foreground">
                            {shift.durationLabel}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums">
                            {hasOtDisplay ? (
                              <span>
                                <span
                                  className={
                                    shift.overtimeMinutes > 0
                                      ? "font-semibold text-amber-600 dark:text-amber-400"
                                      : "text-muted-foreground"
                                  }
                                >
                                  {shift.overtimeMinutes > 0 ? shift.overtimeDurationLabel : "0m"}
                                </span>{" "}
                                <span className="text-xs text-muted-foreground">
                                  · {shift.overtimeSource === "manual" ? "Manual" : "Auto"}
                                </span>
                              </span>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums text-foreground">
                            {shift.workedMinutes}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-foreground">
                            {formatExactPayCurrency(shift.shiftPay, businessInfo.currency)}
                          </td>
                          {canAdjustOt && !isReadOnly ? (
                            <td className="whitespace-nowrap px-4 py-2.5 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  setOvertimeTarget({
                                    shiftId: shift.id,
                                    employeeName: shift.employeeName,
                                    workDate: shift.workDate,
                                    clockInLabel: shift.clockInLabel,
                                    clockOutLabel: shift.clockOutLabel,
                                    workedMinutes: shift.workedMinutes,
                                    currentOvertimeMinutes: shift.overtimeMinutes,
                                    overtimeSource: shift.overtimeSource,
                                  })
                                }
                                className="inline-flex h-7 items-center rounded-md border border-border bg-background px-2 text-xs font-semibold text-foreground hover:bg-muted/60"
                              >
                                Adjust OT
                              </button>
                            </td>
                          ) : null}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </LedgerSurface>
        </div>
      )}

      {/* Ready-to-Print Payslip Preview Modal */}
      <Dialog open={Boolean(previewDoc)} onOpenChange={(open) => !open && setPreviewDoc(null)}>
        <DialogContent className="max-w-4xl p-5 sm:p-6">
          <DialogHeader>
            <DialogTitle className="font-display text-lg font-bold">
              {previewDoc?.kind === "single"
                ? `Payslip preview · ${previewDoc.payslip.name}`
                : previewDoc?.mode === "combined"
                  ? "Combined payroll sheet preview"
                  : "Batch staff payslips preview"}
            </DialogTitle>
            <DialogDescription>
              {formatDateRangeLabel(startDate, endDate)} · {STANDARD_WORKDAY_HOURS}h standard
              workday
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
            {previewDoc?.kind === "all" ? (
              <SegmentedBar
                value={previewDoc.mode}
                onChange={(mode) => setPreviewDoc({ kind: "all", mode })}
                options={[
                  { id: "batch", label: `Individual payslips (${report.payslips.length})` },
                  { id: "combined", label: "Combined payroll sheet" },
                ]}
              />
            ) : (
              <span className="text-xs font-medium text-muted-foreground">
                Ready to print or save as PDF
              </span>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (!previewDoc) return;
                  if (previewDoc.kind === "single") {
                    void handlePrintIndividual(previewDoc.payslip);
                  } else if (previewDoc.mode === "combined") {
                    void handlePrintCombined();
                  } else {
                    void handlePrintBatch();
                  }
                }}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
              >
                <Printer className="size-3.5" />
                Print / Save PDF
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!previewDoc) return;
                  if (previewDoc.kind === "single") {
                    handleDownloadIndividualHtml(previewDoc.payslip);
                  } else if (previewDoc.mode === "combined") {
                    handleDownloadCombinedHtml();
                  } else {
                    handleDownloadBatchHtml();
                  }
                }}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted/60"
              >
                <Download className="size-3.5" />
                Download HTML
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!previewDoc) return;
                  if (previewDoc.kind === "single") {
                    handleDownloadIndividualCsv(previewDoc.payslip);
                  } else {
                    handleDownloadReportCsv();
                  }
                }}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted/60"
              >
                <FileSpreadsheet className="size-3.5" />
                Download CSV
              </button>
            </div>
          </div>

          {/* Crisp white paper preview container */}
          <div className="max-h-[65dvh] space-y-5 overflow-y-auto rounded-lg border border-border bg-slate-100 p-3 sm:p-5">
            {previewDoc?.kind === "single" ? (
              <PayslipPaperCard
                payslip={previewDoc.payslip}
                business={businessInfo}
                startDate={startDate}
                endDate={endDate}
              />
            ) : previewDoc?.kind === "all" && previewDoc.mode === "combined" ? (
              <CombinedPayrollPaperCard report={report} business={businessInfo} />
            ) : previewDoc?.kind === "all" ? (
              report.payslips.map((p) => (
                <PayslipPaperCard
                  key={p.staffId}
                  payslip={p}
                  business={businessInfo}
                  startDate={startDate}
                  endDate={endDate}
                />
              ))
            ) : null}
          </div>
        </DialogContent>
      </Dialog>

      <ShiftOvertimeDialog
        target={overtimeTarget}
        onClose={() => setOvertimeTarget(null)}
        onSaved={() => void loadHistory()}
      />

      <PayslipAdjustmentDialog
        target={payAdjustmentTarget}
        currency={businessInfo.currency}
        onClose={() => setPayAdjustmentTarget(null)}
      />
    </div>
  );
}

function PayslipPaperCard({
  payslip,
  business,
  startDate,
  endDate,
}: {
  payslip: StaffPayslipData;
  business: PayslipBusinessInfo;
  startDate: string;
  endDate: string;
}) {
  const currency = business.currency || "₱";
  const periodLabel = formatDateRangeLabel(startDate, endDate);

  return (
    <div className="mx-auto max-w-3xl rounded-lg border border-slate-300 bg-white p-5 text-slate-900 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-4">
        <div>
          <div className="text-base font-extrabold tracking-tight text-slate-900">
            {business.shopName || "Business Workspace"}
          </div>
          {business.address ? (
            <div className="mt-0.5 text-xs text-slate-600">{business.address}</div>
          ) : null}
          {business.tin ? (
            <div className="mt-0.5 font-mono text-xs text-slate-600">TIN: {business.tin}</div>
          ) : null}
        </div>
        <div className="text-left sm:text-right">
          <div className="text-xs font-extrabold uppercase tracking-wider text-blue-900">
            Employee Payslip
          </div>
          <div className="mt-0.5 text-xs font-semibold text-slate-900">{periodLabel}</div>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-3 border-b border-slate-200 py-3.5 sm:grid-cols-4">
        <div>
          <dt className="text-xs font-semibold text-slate-500">Employee Name</dt>
          <dd className="mt-0.5 text-xs font-bold text-slate-900">{payslip.name}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-slate-500">Employee ID</dt>
          <dd className="mt-0.5 font-mono text-xs font-bold text-slate-900">
            {payslip.employeeCode || "—"}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-slate-500">Role</dt>
          <dd className="mt-0.5 text-xs font-bold text-slate-900">{payslip.role}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-slate-500">Daily Rate</dt>
          <dd className="mt-0.5 font-mono text-xs font-bold tabular-nums text-slate-900">
            {formatExactPayCurrency(payslip.dailyRate, currency)}
          </dd>
        </div>
      </dl>

      <div className="mt-4 text-xs font-extrabold uppercase tracking-wide text-slate-700">
        Rate &amp; Net Pay Breakdown ({STANDARD_WORKDAY_HOURS}h Standard Workday)
      </div>
      <div className="mt-2 divide-y divide-slate-200 rounded-md border border-slate-200 text-xs">
        <div className="flex items-center justify-between px-3 py-2">
          <span className="text-slate-700">
            Daily rate <span className="text-slate-500">({STANDARD_WORKDAY_HOURS}h shift)</span>
          </span>
          <span className="font-mono font-semibold tabular-nums">
            {formatExactPayCurrency(payslip.dailyRate, currency)}
          </span>
        </div>
        <div className="flex items-center justify-between px-3 py-2">
          <span className="text-slate-700">
            Hourly rate{" "}
            <span className="text-slate-500">
              ({formatExactPayCurrency(payslip.dailyRate, currency)} ÷ {STANDARD_WORKDAY_HOURS}h)
            </span>
          </span>
          <span className="font-mono font-semibold tabular-nums">
            {formatExactPayCurrency(payslip.hourlyRate, currency)} / hr
          </span>
        </div>
        <div className="flex items-center justify-between px-3 py-2">
          <span className="text-slate-700">
            Per-minute rate{" "}
            <span className="text-slate-500">
              ({formatExactPayCurrency(payslip.hourlyRate, currency)} ÷ 60m)
            </span>
          </span>
          <span className="font-mono font-semibold tabular-nums">
            {formatExactPayCurrency(payslip.perMinuteRate, currency)} / min
          </span>
        </div>
        <div className="flex items-center justify-between px-3 py-2">
          <span className="text-slate-700">
            Overtime rate{" "}
            <span className="text-slate-500">
              (
              {formatOvertimeRuleLabel({
                overtimeMode: payslip.overtimeMode,
                overtimeMultiplier: payslip.overtimeMultiplier,
                overtimeHourlyRate: payslip.overtimeHourlyRate,
                currency,
              })}
              )
            </span>
          </span>
          <span className="font-mono font-semibold tabular-nums">
            {formatExactPayCurrency(payslip.overtimePerMinuteRate, currency)} / min
          </span>
        </div>
        <div className="flex items-center justify-between px-3 py-2">
          <span className="text-slate-700">
            Regular pay{" "}
            <span className="text-slate-500">({payslip.regularMinutes} regular min)</span>
          </span>
          <span className="font-mono font-semibold tabular-nums">
            {formatExactPayCurrency(payslip.regularPay, currency)}
          </span>
        </div>
        <div className="flex items-center justify-between px-3 py-2">
          <span className="text-slate-700">
            Overtime pay{" "}
            <span className="text-slate-500">
              ({payslip.overtimeMinutes} OT min · {payslip.overtimeDurationLabel})
            </span>
          </span>
          <span className="font-mono font-semibold tabular-nums">
            {formatExactPayCurrency(payslip.overtimePay, currency)}
          </span>
        </div>
        {payslip.isBasePayOverridden ? (
          <>
            <div className="flex items-center justify-between px-3 py-2">
              <span className="text-slate-700">
                Calculated shift pay{" "}
                <span className="text-slate-500">(Regular + Overtime before override)</span>
              </span>
              <span className="font-mono font-semibold tabular-nums">
                {formatExactPayCurrency(payslip.calculatedPay, currency)}
              </span>
            </div>
            <div className="flex items-center justify-between px-3 py-2">
              <span className="text-slate-700">
                Base pay override{" "}
                <span className="text-slate-500">(Replaces calculated shift pay)</span>
              </span>
              <span className="font-mono font-bold tabular-nums text-slate-900">
                {formatExactPayCurrency(payslip.effectiveBasePay, currency)}
              </span>
            </div>
          </>
        ) : null}
        {payslip.additionAmount > 0 || payslip.additionSource === "period" ? (
          <div className="flex items-center justify-between px-3 py-2">
            <span className="text-slate-700">
              Addition / increase{" "}
              <span className="text-slate-500">
                ({payslip.additionSource === "default" ? "Recurring default" : "Period adjustment"})
              </span>
            </span>
            <span className="font-mono font-bold tabular-nums text-emerald-700">
              +{formatExactPayCurrency(payslip.additionAmount, currency)}
            </span>
          </div>
        ) : null}
        {payslip.deductionAmount > 0 || payslip.deductionSource === "period" ? (
          <div className="flex items-center justify-between px-3 py-2">
            <span className="text-slate-700">
              Deduction{" "}
              <span className="text-slate-500">
                ({payslip.deductionSource === "default" ? "Recurring default" : "Period adjustment"}
                )
              </span>
            </span>
            <span className="font-mono font-bold tabular-nums text-rose-700">
              -{formatExactPayCurrency(payslip.deductionAmount, currency)}
            </span>
          </div>
        ) : null}
        {payslip.adjustmentNote ? (
          <div className="flex items-center justify-between gap-4 px-3 py-2">
            <span className="shrink-0 text-slate-700">Adjustment note</span>
            <span className="text-right text-slate-900">{payslip.adjustmentNote}</span>
          </div>
        ) : null}
        <div className="flex items-center justify-between px-3 py-2">
          <span className="text-slate-700">
            Total worked time{" "}
            <span className="text-slate-500">
              ({payslip.shiftCount} {payslip.shiftCount === 1 ? "shift" : "shifts"} ·{" "}
              {payslip.durationLabel})
            </span>
          </span>
          <span className="font-mono font-semibold tabular-nums">{payslip.workedMinutes} min</span>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border-2 border-slate-900 bg-slate-50 px-4 py-3">
        <div>
          <div className="text-xs font-extrabold uppercase tracking-wide text-slate-900">
            Net Pay
          </div>
          <div className="font-mono text-xs text-slate-600 tabular-nums">
            {payslip.isBasePayOverridden
              ? `Override Base ${formatExactPayCurrency(payslip.effectiveBasePay, currency)}`
              : payslip.overtimeMinutes > 0
                ? `Regular ${formatExactPayCurrency(payslip.regularPay, currency)} (${payslip.regularMinutes}m) + Overtime ${formatExactPayCurrency(payslip.overtimePay, currency)} (${payslip.overtimeMinutes}m @ ${formatExactPayCurrency(payslip.overtimePerMinuteRate, currency)}/min)`
                : `${formatExactPayCurrency(payslip.perMinuteRate, currency)}/min × ${payslip.regularMinutes} completed min`}
            {payslip.additionAmount > 0
              ? ` + ${formatExactPayCurrency(payslip.additionAmount, currency)} add`
              : ""}
            {payslip.deductionAmount > 0
              ? ` - ${formatExactPayCurrency(payslip.deductionAmount, currency)} ded`
              : ""}
            {payslip.netPayBeforeClamp < 0
              ? ` (clamped at ${formatExactPayCurrency(0, currency)})`
              : ""}
          </div>
        </div>
        <div className="font-mono text-xl font-extrabold tabular-nums text-slate-900">
          {formatExactPayCurrency(payslip.netPay, currency)}
        </div>
      </div>

      <div className="mt-4 text-xs font-extrabold uppercase tracking-wide text-slate-700">
        Time History &amp; Shift Log
      </div>
      {payslip.shifts.length === 0 ? (
        <div className="mt-2 rounded-md border border-dashed border-slate-300 px-4 py-4 text-center text-xs text-slate-500">
          No attendance shifts recorded in this period.
        </div>
      ) : (
        <div className="mt-2 overflow-x-auto rounded-md border border-slate-200">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-600">
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">In</th>
                <th className="px-3 py-2">Out</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Duration</th>
                <th className="px-3 py-2 text-right">OT</th>
                <th className="px-3 py-2 text-right">Minutes</th>
                <th className="px-3 py-2 text-right">Shift Pay</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {payslip.shifts.map((s) => (
                <tr key={s.id}>
                  <td className="whitespace-nowrap px-3 py-1.5 font-mono tabular-nums">
                    {s.workDate}
                  </td>
                  <td className="whitespace-nowrap px-3 py-1.5 font-mono tabular-nums">
                    {s.clockInLabel}
                  </td>
                  <td className="whitespace-nowrap px-3 py-1.5 font-mono tabular-nums">
                    {s.clockOutLabel}
                  </td>
                  <td className="whitespace-nowrap px-3 py-1.5">{s.statusLabel}</td>
                  <td className="whitespace-nowrap px-3 py-1.5 text-right font-mono tabular-nums">
                    {s.durationLabel}
                  </td>
                  <td className="whitespace-nowrap px-3 py-1.5 text-right font-mono tabular-nums">
                    {s.overtimeMinutes > 0 || s.overtimeSource === "manual" ? (
                      <span>
                        <span className={s.overtimeMinutes > 0 ? "font-bold text-amber-700" : ""}>
                          {s.overtimeMinutes > 0 ? s.overtimeDurationLabel : "0m"}
                        </span>{" "}
                        <span className="text-xs text-slate-500">
                          · {s.overtimeSource === "manual" ? "Manual" : "Auto"}
                        </span>
                      </span>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-1.5 text-right font-mono tabular-nums">
                    {s.workedMinutes}
                  </td>
                  <td className="whitespace-nowrap px-3 py-1.5 text-right font-mono font-semibold tabular-nums">
                    {formatExactPayCurrency(s.shiftPay, currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2">
        <div className="pt-6">
          <div className="border-t border-slate-500 pt-1.5 text-xs font-bold text-slate-900">
            Prepared / Approved By
          </div>
          <div className="text-xs text-slate-500">
            {business.preparedByName || "Authorized Signatory"} ·{" "}
            {business.preparedByRole || "Management"}
          </div>
        </div>
        <div className="pt-6">
          <div className="border-t border-slate-500 pt-1.5 text-xs font-bold text-slate-900">
            Received By (Employee Signature &amp; Date)
          </div>
          <div className="text-xs text-slate-500">
            {payslip.name}
            {payslip.employeeCode ? ` · ${payslip.employeeCode}` : ""}
          </div>
        </div>
      </div>
    </div>
  );
}

function CombinedPayrollPaperCard({
  report,
  business,
}: {
  report: ReturnType<typeof buildTimeHistoryReport>;
  business: PayslipBusinessInfo;
}) {
  const currency = business.currency || "₱";
  const periodLabel = formatDateRangeLabel(report.startDate, report.endDate);

  return (
    <div className="mx-auto max-w-3xl rounded-lg border border-slate-300 bg-white p-5 text-slate-900 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-4">
        <div>
          <div className="text-base font-extrabold tracking-tight text-slate-900">
            {business.shopName || "Business Workspace"}
          </div>
          {business.address ? (
            <div className="mt-0.5 text-xs text-slate-600">{business.address}</div>
          ) : null}
          {business.tin ? (
            <div className="mt-0.5 font-mono text-xs text-slate-600">TIN: {business.tin}</div>
          ) : null}
        </div>
        <div className="text-left sm:text-right">
          <div className="text-xs font-extrabold uppercase tracking-wider text-blue-900">
            Combined Payroll Sheet
          </div>
          <div className="mt-0.5 text-xs font-semibold text-slate-900">{periodLabel}</div>
        </div>
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
          <dt className="text-xs font-semibold text-slate-500">Staff Included</dt>
          <dd className="mt-0.5 font-mono text-sm font-extrabold tabular-nums">
            {report.staffCount}
          </dd>
        </div>
        <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
          <dt className="text-xs font-semibold text-slate-500">Shifts Logged</dt>
          <dd className="mt-0.5 font-mono text-sm font-extrabold tabular-nums">
            {report.totalShifts}
          </dd>
        </div>
        <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
          <dt className="text-xs font-semibold text-slate-500">Worked Time</dt>
          <dd className="mt-0.5 font-mono text-sm font-extrabold tabular-nums">
            {report.totalDurationLabel}
          </dd>
          {report.totalOvertimeMinutes > 0 ? (
            <dd className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums">
              Includes {report.totalOvertimeDurationLabel} OT
            </dd>
          ) : null}
        </div>
        <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
          <dt className="text-xs font-semibold text-slate-500">Total Net Pay</dt>
          <dd className="mt-0.5 font-mono text-sm font-extrabold tabular-nums">
            {formatExactPayCurrency(report.totalNetPay, currency)}
          </dd>
          <dd className="mt-0.5 font-mono text-xs text-slate-500 tabular-nums">
            {report.totalAdditions > 0 ||
            report.totalDeductions > 0 ||
            report.payslips.some((p) => p.isBasePayOverridden) ? (
              <>
                Base {formatExactPayCurrency(report.totalEffectiveBasePay, currency)} · +
                {formatExactPayCurrency(report.totalAdditions, currency)} · -
                {formatExactPayCurrency(report.totalDeductions, currency)}
              </>
            ) : (
              <>
                Reg {formatExactPayCurrency(report.totalRegularPay, currency)} · OT{" "}
                {formatExactPayCurrency(report.totalOvertimePay, currency)}
              </>
            )}
          </dd>
        </div>
      </dl>

      <div className="mt-4 overflow-x-auto rounded-md border border-slate-200">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-600">
              <th className="px-3 py-2">Staff</th>
              <th className="px-3 py-2">ID</th>
              <th className="px-3 py-2 text-right">Shifts</th>
              <th className="px-3 py-2 text-right">Regular</th>
              <th className="px-3 py-2 text-right">Overtime</th>
              <th className="px-3 py-2 text-right">Base Pay</th>
              <th className="px-3 py-2 text-right">Additions</th>
              <th className="px-3 py-2 text-right">Deductions</th>
              <th className="px-3 py-2 text-right">Net Pay</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {report.payslips.map((p) => {
              const otRule =
                p.overtimeMode === "fixed_hourly"
                  ? `${formatExactPayCurrency(p.overtimeHourlyRate, currency)}/hr`
                  : formatOvertimeMultiplierLabel(p.overtimeMultiplier);
              return (
                <tr key={p.staffId}>
                  <td className="px-3 py-2">
                    <div className="font-semibold">{p.name}</div>
                    <div className="text-xs text-slate-500">
                      {p.role} · {formatExactPayCurrency(p.dailyRate, currency)}/day · OT {otRule}
                    </div>
                    {p.adjustmentNote ? (
                      <div className="text-xs text-slate-500">Note: {p.adjustmentNote}</div>
                    ) : null}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono tabular-nums">
                    {p.employeeCode || "—"}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums">
                    {p.shiftCount}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums">
                    {p.regularMinutes}m
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums">
                    {p.overtimeMinutes > 0
                      ? `${p.overtimeDurationLabel} (${p.overtimeMinutes}m)`
                      : "—"}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums">
                    <div>{formatExactPayCurrency(p.effectiveBasePay, currency)}</div>
                    <div className="text-xs text-slate-500">
                      {p.isBasePayOverridden
                        ? `Override (calc ${formatExactPayCurrency(p.calculatedPay, currency)})`
                        : `Reg ${formatExactPayCurrency(p.regularPay, currency)} · OT ${formatExactPayCurrency(p.overtimePay, currency)}`}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums">
                    {p.additionAmount > 0 ? (
                      <span className="font-bold text-emerald-700">
                        +{formatExactPayCurrency(p.additionAmount, currency)}
                      </span>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums">
                    {p.deductionAmount > 0 ? (
                      <span className="font-bold text-rose-700">
                        -{formatExactPayCurrency(p.deductionAmount, currency)}
                      </span>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-mono font-bold tabular-nums">
                    {formatExactPayCurrency(p.netPay, currency)}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-slate-300 bg-slate-50 font-bold">
              <td colSpan={2} className="px-3 py-2">
                Total
              </td>
              <td className="px-3 py-2 text-right font-mono tabular-nums">{report.totalShifts}</td>
              <td className="px-3 py-2 text-right font-mono tabular-nums">
                {report.totalRegularMinutes}m
              </td>
              <td className="px-3 py-2 text-right font-mono tabular-nums">
                {report.totalOvertimeMinutes > 0
                  ? `${report.totalOvertimeDurationLabel} (${report.totalOvertimeMinutes}m)`
                  : "—"}
              </td>
              <td className="px-3 py-2 text-right font-mono tabular-nums">
                {formatExactPayCurrency(report.totalEffectiveBasePay, currency)}
              </td>
              <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-700">
                {report.totalAdditions > 0
                  ? `+${formatExactPayCurrency(report.totalAdditions, currency)}`
                  : "—"}
              </td>
              <td className="px-3 py-2 text-right font-mono tabular-nums text-rose-700">
                {report.totalDeductions > 0
                  ? `-${formatExactPayCurrency(report.totalDeductions, currency)}`
                  : "—"}
              </td>
              <td className="px-3 py-2 text-right font-mono tabular-nums">
                {formatExactPayCurrency(report.totalNetPay, currency)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2">
        <div className="pt-6">
          <div className="border-t border-slate-500 pt-1.5 text-xs font-bold text-slate-900">
            Prepared By
          </div>
          <div className="text-xs text-slate-500">
            {business.preparedByName || "Authorized Signatory"} ·{" "}
            {business.preparedByRole || "Management"}
          </div>
        </div>
        <div className="pt-6">
          <div className="border-t border-slate-500 pt-1.5 text-xs font-bold text-slate-900">
            Approved By (Owner / Manager)
          </div>
          <div className="text-xs text-slate-500">Signature &amp; Date</div>
        </div>
      </div>
    </div>
  );
}

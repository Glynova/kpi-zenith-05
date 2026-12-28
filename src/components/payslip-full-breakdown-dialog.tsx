import { useEffect, useState } from "react";
import { AlertTriangle, Clock, Download, Mail, Pencil, ReceiptText, Trash2 } from "lucide-react";

import { StaffAvatar } from "@/components/staff-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatShiftDuration } from "@/lib/employee-id";
import {
  formatEntityCurrency,
  getPayslipTemplate,
  parseDecimalToMinor,
  type PayrollWarning,
  type StatutoryLine,
} from "@/lib/payroll";
import { type EnrichedPayslipRow } from "@/lib/payroll-statutory";
import {
  formatDateRangeLabel,
  formatIsoDateDisplay,
  formatPayrollPaymentMethodLabel,
  type PayrollPayoutRecord,
} from "@/lib/payslip";
import { cn } from "@/lib/utils";

type BreakdownTab = "summary" | "shifts" | "payouts";

export function PayslipFullBreakdownDialog({
  open,
  onClose,
  row,
  startDate,
  endDate,
  currency,
  overlappingPayouts,
  canAdjustOvertime,
  canManagePay,
  sendingEmail,
  onEditAdjustments,
  onAdjustShiftOvertime,
  onVoidPayout,
  onDownloadPdf,
  onSendEmail,
  onSendGmail,
  entityCountryCode,
  entityLocale,
  entityLegalName,
  lines,
  warnings,
}: {
  open: boolean;
  onClose: () => void;
  row: EnrichedPayslipRow | null;
  startDate: string;
  endDate: string;
  currency: string;
  entityCountryCode?: string | null;
  entityLocale?: string | null;
  entityLegalName?: string | null;
  lines?: readonly StatutoryLine[] | null;
  warnings?: readonly PayrollWarning[] | null;
  overlappingPayouts: readonly PayrollPayoutRecord[];
  canAdjustOvertime: boolean;
  canManagePay: boolean;
  sendingEmail: boolean;
  onEditAdjustments: (row: EnrichedPayslipRow) => void;
  onAdjustShiftOvertime: (shift: EnrichedPayslipRow["shifts"][number]) => void;
  onVoidPayout: (payoutId: string) => Promise<void>;
  onDownloadPdf: (row: EnrichedPayslipRow) => void;
  onSendEmail: (row: EnrichedPayslipRow) => void;
  onSendGmail?: (row: EnrichedPayslipRow) => void;
}) {
  const [confirmVoidId, setConfirmVoidId] = useState<string | null>(null);
  const [voidingId, setVoidingId] = useState<string | null>(null);
  const [mobileTab, setMobileTab] = useState<BreakdownTab>("summary");

  const staffId = row?.staffId ?? null;
  useEffect(() => {
    setMobileTab("summary");
    setConfirmVoidId(null);
  }, [open, staffId]);

  if (!row) return null;

  const periodLabel = formatDateRangeLabel(startDate, endDate);
  const basicPay = row.isBasePayOverridden ? row.effectiveBasePay : row.regularPay;
  const otPay = row.isBasePayOverridden ? 0 : row.overtimePay;
  const otHours = (row.overtimeMinutes / 60).toFixed(1);
  const fmt = (amount: number) => formatEntityCurrency(amount, currency, currency, entityLocale);

  const effectiveLines: StatutoryLine[] =
    lines && lines.length > 0
      ? [...lines]
      : (() => {
          const toMinor = (v: number) => parseDecimalToMinor(v, currency, "HALF_UP_ORACLE");
          return [
            {
              componentCode: "SSS_EE",
              label: "SSS Contribution",
              side: "employee_deduction" as const,
              amountMinor: toMinor(row.statutory.sssEmployee),
              currencyCode: currency,
              currencyMinorUnit: 2,
              isManualOverride: false,
              jurisdiction: "work" as const,
            },
            {
              componentCode: "SSS_ER",
              label: "SSS Contribution (Employer)",
              side: "employer_contribution" as const,
              amountMinor: toMinor(row.statutory.sssEmployer),
              currencyCode: currency,
              currencyMinorUnit: 2,
              isManualOverride: false,
              jurisdiction: "work" as const,
            },
            {
              componentCode: "PHILHEALTH_EE",
              label: "PhilHealth",
              side: "employee_deduction" as const,
              amountMinor: toMinor(row.statutory.philHealthEmployee),
              currencyCode: currency,
              currencyMinorUnit: 2,
              isManualOverride: false,
              jurisdiction: "work" as const,
            },
            {
              componentCode: "PHILHEALTH_ER",
              label: "PhilHealth (Employer)",
              side: "employer_contribution" as const,
              amountMinor: toMinor(row.statutory.philHealthEmployer),
              currencyCode: currency,
              currencyMinorUnit: 2,
              isManualOverride: false,
              jurisdiction: "work" as const,
            },
            {
              componentCode: "PAGIBIG_EE",
              label: "Pag-IBIG Fund",
              side: "employee_deduction" as const,
              amountMinor: toMinor(row.statutory.pagIbigEmployee),
              currencyCode: currency,
              currencyMinorUnit: 2,
              isManualOverride: false,
              jurisdiction: "work" as const,
            },
            {
              componentCode: "PAGIBIG_ER",
              label: "Pag-IBIG Fund (Employer)",
              side: "employer_contribution" as const,
              amountMinor: toMinor(row.statutory.pagIbigEmployer),
              currencyCode: currency,
              currencyMinorUnit: 2,
              isManualOverride: false,
              jurisdiction: "work" as const,
            },
            {
              componentCode: "BIR_WHT",
              label: "Withholding Tax (BIR)",
              side: "tax" as const,
              amountMinor: toMinor(row.statutory.withholdingTax),
              currencyCode: currency,
              currencyMinorUnit: 2,
              isManualOverride: false,
              jurisdiction: "work" as const,
            },
          ];
        })();

  const template = getPayslipTemplate(entityCountryCode ?? "PH");
  const deductionRows = template.buildDeductionRows({
    name: row.name,
    role: row.role,
    employeeCode: row.employeeCode,
    taxStatus: row.statutory.taxStatus,
    refCode: row.refCode,
    startDate,
    endDate,
    basicPay,
    isBasePayOverridden: row.isBasePayOverridden,
    overtimePay: otPay,
    overtimeMinutes: row.overtimeMinutes,
    allowanceLabel: row.allowanceLabel,
    allowanceAmount: row.additionAmount,
    grossEarnings: row.grossEarnings,
    otherDeductionLabel: row.otherDeductionLabel,
    otherDeductions: row.otherDeductions,
    totalDeductions: row.totalDeductions,
    netTakeHomePay: row.netTakeHomePay,
    lines: effectiveLines,
    warnings: warnings ?? undefined,
    entity: {
      legalName: entityLegalName || "Daraven",
      countryCode: entityCountryCode ?? "PH",
      currencyCode: currency,
      locale: entityLocale ?? null,
    },
  });

  async function handleConfirmVoid(payoutId: string) {
    setVoidingId(payoutId);
    try {
      await onVoidPayout(payoutId);
      setConfirmVoidId(null);
    } finally {
      setVoidingId(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[92dvh] gap-2.5 overflow-y-auto px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2 sm:max-w-3xl sm:gap-4 sm:p-6">
        <DialogHeader className="space-y-0 text-left">
          <div className="flex items-start justify-between gap-2.5 pr-9 sm:flex-wrap sm:gap-3 sm:pr-6">
            <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
              <StaffAvatar
                name={row.name}
                avatarUrl={row.avatarUrl}
                defaultAvatar={row.defaultAvatar}
                seed={row.staffId}
                size="md"
                className="size-9 text-xs sm:size-11 sm:text-sm"
              />
              <div className="min-w-0">
                <DialogTitle className="truncate text-base leading-tight sm:text-lg">
                  {row.name}
                </DialogTitle>
                <DialogDescription className="mt-0.5 truncate text-xs sm:text-xs">
                  {row.role} · ID: {row.employeeCode || "—"} · {row.statutory.taxStatus}
                </DialogDescription>
                {/* Quiet inline ref & status on mobile */}
                <div className="mt-0.5 flex items-center gap-1.5 text-xs font-semibold sm:hidden">
                  <span className="truncate text-muted-foreground">{row.refCode}</span>
                  <span aria-hidden="true" className="text-muted-foreground/60">
                    ·
                  </span>
                  <span
                    className={cn(
                      "capitalize",
                      row.status === "released" && "text-emerald-600 dark:text-emerald-400",
                      row.status === "pending" && "text-amber-700 dark:text-amber-400",
                      row.status === "draft" && "text-muted-foreground",
                    )}
                  >
                    {row.status}
                  </span>
                </div>
              </div>
            </div>
            <div className="hidden items-center gap-2 sm:flex">
              <Badge variant="outline" className="text-xs font-semibold">
                {row.refCode}
              </Badge>
              <Badge
                className={cn(
                  "capitalize border-0 text-xs font-semibold",
                  row.status === "released" &&
                    "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300",
                  row.status === "pending" &&
                    "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
                  row.status === "draft" &&
                    "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
                )}
              >
                {row.status}
              </Badge>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-2.5 sm:space-y-4">
          <p className="text-xs font-medium text-muted-foreground sm:text-xs">
            <span className="font-semibold text-foreground">{periodLabel}</span> · {row.shiftCount}{" "}
            shift{row.shiftCount === 1 ? "" : "s"} ({row.durationLabel}, {otHours}h OT)
          </p>

          {/* Compact mobile section tabs */}
          <div
            role="tablist"
            aria-label="Payroll breakdown sections"
            className="grid grid-cols-3 rounded-lg border border-border bg-muted/60 p-0.5 text-xs font-semibold md:hidden"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === "summary"}
              onClick={() => setMobileTab("summary")}
              className={cn(
                "rounded-md py-1.5 transition-colors",
                mobileTab === "summary"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Summary
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === "shifts"}
              onClick={() => setMobileTab("shifts")}
              className={cn(
                "rounded-md py-1.5 transition-colors tabular-nums",
                mobileTab === "shifts"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Shifts ({row.shifts.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === "payouts"}
              onClick={() => setMobileTab("payouts")}
              className={cn(
                "rounded-md py-1.5 transition-colors tabular-nums",
                mobileTab === "payouts"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Payouts ({overlappingPayouts.length})
            </button>
          </div>

          {/* Summary: Side-by-side Earnings & Deductions + Net Take-Home Pay */}
          <div
            className={cn("space-y-2.5 sm:space-y-3", mobileTab !== "summary" && "hidden md:block")}
          >
            {warnings && warnings.length > 0 ? (
              <div className="space-y-1 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
                {warnings.map((w) => (
                  <p key={`${w.code}:${w.message}`} className="flex items-start gap-1.5">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span>
                      <strong>{w.code}:</strong> {w.message}
                    </span>
                  </p>
                ))}
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-2 md:gap-3">
              <div className="flex flex-col rounded-xl border border-border bg-card p-2.5 md:p-4">
                <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground md:text-xs">
                  Earnings
                </p>
                <div className="mt-1.5 flex flex-1 flex-col gap-1 text-xs leading-tight sm:text-sm md:mt-2 md:gap-1.5">
                  <div className="flex items-baseline justify-between gap-1.5">
                    <span className="truncate text-muted-foreground">
                      <span className="sm:hidden">Basic</span>
                      <span className="hidden sm:inline">Basic Pay</span>
                      {row.isBasePayOverridden ? "*" : ""}
                    </span>
                    <span className="shrink-0 font-medium tabular-nums">{fmt(basicPay)}</span>
                  </div>
                  <div className="flex items-baseline justify-between gap-1.5">
                    <span className="truncate text-muted-foreground">
                      <span className="sm:hidden">OT ({otHours}h)</span>
                      <span className="hidden sm:inline">Overtime ({otHours} hrs)</span>
                    </span>
                    <span className="shrink-0 font-medium tabular-nums">{fmt(otPay)}</span>
                  </div>
                  <div className="flex items-baseline justify-between gap-1.5">
                    <span className="truncate text-muted-foreground">{row.allowanceLabel}</span>
                    <span className="shrink-0 font-medium tabular-nums">
                      {fmt(row.additionAmount)}
                    </span>
                  </div>
                  <div className="mt-auto flex items-baseline justify-between gap-1.5 border-t border-border pt-1.5 font-bold md:pt-2">
                    <span className="truncate">
                      <span className="sm:hidden">Gross</span>
                      <span className="hidden sm:inline">Total Gross Earnings</span>
                    </span>
                    <span className="shrink-0 tabular-nums">{fmt(row.grossEarnings)}</span>
                  </div>
                </div>
              </div>

              <div className="flex flex-col rounded-xl border border-border bg-card p-2.5 md:p-4">
                <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground md:text-xs">
                  <span className="sm:hidden">Deductions</span>
                  <span className="hidden sm:inline">Statutory &amp; Tax Deductions</span>
                </p>
                <div className="mt-1.5 flex flex-1 flex-col gap-1 text-xs leading-tight sm:text-sm md:mt-2 md:gap-1.5">
                  {deductionRows.length > 0 ? (
                    deductionRows.map((item) => (
                      <div key={item.key} className="flex items-baseline justify-between gap-1.5">
                        <span className="truncate text-muted-foreground">
                          <span className="sm:hidden">{item.shortLabel || item.label}</span>
                          <span className="hidden sm:inline">{item.label}</span>
                          {item.employerNote ? (
                            <span className="ml-1 hidden text-xs sm:inline">
                              ({item.employerNote})
                            </span>
                          ) : null}
                          {template.key !== "PH" && item.jurisdiction ? (
                            <span className="ml-1 hidden rounded bg-muted px-1 py-0.5 text-xs uppercase sm:inline">
                              {item.jurisdiction}
                            </span>
                          ) : null}
                        </span>
                        <span className="shrink-0 font-medium tabular-nums">
                          {item.amountFormatted}
                        </span>
                      </div>
                    ))
                  ) : (
                    <div className="flex items-baseline justify-between gap-1.5 text-muted-foreground">
                      <span>No deductions applied</span>
                      <span className="tabular-nums">{fmt(0)}</span>
                    </div>
                  )}
                  <div className="mt-auto flex items-baseline justify-between gap-1.5 border-t border-border pt-1.5 font-bold md:pt-2">
                    <span className="truncate">
                      <span className="sm:hidden">Total Ded.</span>
                      <span className="hidden sm:inline">Total Deductions</span>
                    </span>
                    <span className="shrink-0 tabular-nums">{fmt(row.totalDeductions)}</span>
                  </div>
                </div>
              </div>
            </div>

            {row.adjustmentNote ? (
              <p className="truncate rounded-lg bg-muted/50 px-2.5 py-1.5 text-xs text-muted-foreground sm:whitespace-normal sm:text-xs">
                Note: {row.adjustmentNote}
              </p>
            ) : null}

            {/* Net Pay Banner */}
            <div className="flex items-center justify-between gap-3 rounded-xl bg-navy px-3.5 py-2.5 text-white md:px-5 md:py-3.5">
              <span className="text-xs font-bold uppercase tracking-wider text-white/90 md:text-xs">
                Net Take-Home Pay
              </span>
              <span className="text-lg font-extrabold tabular-nums md:text-2xl">
                {fmt(row.netTakeHomePay)}
              </span>
            </div>
          </div>

          {/* Released Payout Records */}
          <div
            className={cn(
              mobileTab === "payouts"
                ? "block"
                : overlappingPayouts.length > 0
                  ? "hidden md:block"
                  : "hidden",
            )}
          >
            {overlappingPayouts.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-6 text-center text-xs text-muted-foreground">
                No released payouts recorded for {periodLabel} yet.
              </div>
            ) : (
              <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 dark:border-emerald-900/60 dark:bg-emerald-950/25 md:p-3.5">
                <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                  <ReceiptText className="size-3.5" />
                  Released Payout Records
                </p>
                <div className="space-y-2">
                  {overlappingPayouts.map((payout) => {
                    const isConfirming = confirmVoidId === payout.id;
                    return (
                      <div
                        key={payout.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-card px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-foreground">
                            {formatDateRangeLabel(payout.startDate, payout.endDate)} ·{" "}
                            {formatPayrollPaymentMethodLabel(
                              payout.paymentMethod,
                              payout.walletAccountName,
                            )}
                          </p>
                          <p className="text-muted-foreground tabular-nums">
                            Paid {payout.payoutDate} · Total {fmt(payout.totalAmount)}
                          </p>
                        </div>
                        {canManagePay ? (
                          isConfirming ? (
                            <div className="flex items-center gap-1.5">
                              <Button
                                size="sm"
                                variant="destructive"
                                className="h-7 px-2.5 text-xs"
                                disabled={voidingId === payout.id}
                                onClick={() => handleConfirmVoid(payout.id)}
                              >
                                {voidingId === payout.id ? "Voiding..." : "Confirm Void"}
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 px-2 text-xs"
                                onClick={() => setConfirmVoidId(null)}
                              >
                                Cancel
                              </Button>
                            </div>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 px-2.5 text-xs text-destructive hover:text-destructive"
                              onClick={() => setConfirmVoidId(payout.id)}
                            >
                              <Trash2 className="mr-1 size-3" />
                              Void payout
                            </Button>
                          )
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Recorded Shifts */}
          <div className={cn("space-y-2", mobileTab !== "shifts" && "hidden md:block")}>
            <p className="hidden items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground md:flex">
              <Clock className="size-3.5" />
              Recorded Shifts ({row.shifts.length})
            </p>
            {row.shifts.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-6 text-center text-xs text-muted-foreground">
                No shifts recorded for this employee during {periodLabel}. Use &ldquo;Edit pay &amp;
                deductions&rdquo; to apply a fixed base pay override or allowance.
              </div>
            ) : (
              <>
                {/* Mobile card list (no horizontal scroll) */}
                <div className="max-h-[260px] space-y-1.5 overflow-y-auto pr-0.5 md:hidden">
                  {row.shifts.map((shift) => (
                    <div
                      key={shift.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground">
                          {formatIsoDateDisplay(shift.workDate)}
                        </p>
                        <p className="truncate text-xs text-muted-foreground tabular-nums">
                          {shift.clockInLabel} – {shift.clockOutLabel}
                          {shift.isMissingClockOut ? (
                            <span className="ml-1 font-medium text-amber-600 dark:text-amber-400">
                              · Missing clock-out
                            </span>
                          ) : shift.isOpenShift ? (
                            <span className="ml-1">· On shift (excluded until clock-out)</span>
                          ) : (
                            <>
                              {" · "}
                              {formatShiftDuration(shift.workedMinutes * 60_000)}
                              {(shift.breakMinutes ?? 0) > 0
                                ? ` (-${shift.breakMinutes}m brk)`
                                : ""}
                              {shift.overtimeMinutes > 0
                                ? ` · OT ${formatShiftDuration(shift.overtimeMinutes * 60_000)}`
                                : ""}
                            </>
                          )}
                        </p>
                      </div>
                      <div className="shrink-0">
                        {canAdjustOvertime && !shift.isOpenShift ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className={cn(
                              "h-7 px-2 text-xs",
                              shift.isMissingClockOut
                                ? "border-amber-500/50 text-amber-700 dark:text-amber-300"
                                : "text-primary",
                            )}
                            onClick={() => onAdjustShiftOvertime(shift)}
                          >
                            {shift.isMissingClockOut ? "Fix clock-out" : "Edit"}
                          </Button>
                        ) : shift.isOpenShift ? (
                          <span className="text-xs font-medium text-amber-600 dark:text-amber-400">
                            Active
                          </span>
                        ) : shift.isMissingClockOut ? (
                          <span className="text-xs font-medium text-amber-600 dark:text-amber-400">
                            Missing
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop table */}
                <div className="hidden overflow-x-auto rounded-xl border border-border md:block">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border bg-muted/40 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2">Date</th>
                        <th className="px-3 py-2">Clock In / Out</th>
                        <th className="px-3 py-2">Break</th>
                        <th className="px-3 py-2">Paid Time</th>
                        <th className="px-3 py-2">Overtime</th>
                        <th className="px-3 py-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {row.shifts.map((shift) => (
                        <tr key={shift.id} className="hover:bg-muted/25">
                          <td className="px-3 py-2 font-medium text-foreground whitespace-nowrap">
                            {formatIsoDateDisplay(shift.workDate)}
                          </td>
                          <td className="px-3 py-2 text-muted-foreground whitespace-nowrap tabular-nums">
                            {shift.clockInLabel} –{" "}
                            <span
                              className={
                                shift.isMissingClockOut
                                  ? "font-semibold text-amber-600 dark:text-amber-400"
                                  : ""
                              }
                            >
                              {shift.clockOutLabel}
                            </span>
                          </td>
                          <td className="px-3 py-2 tabular-nums whitespace-nowrap text-muted-foreground">
                            {(shift.breakMinutes ?? 0) > 0 ? `${shift.breakMinutes}m` : "—"}
                          </td>
                          <td className="px-3 py-2 tabular-nums whitespace-nowrap">
                            {shift.isOpenShift || shift.isMissingClockOut
                              ? "—"
                              : formatShiftDuration(shift.workedMinutes * 60_000)}
                          </td>
                          <td className="px-3 py-2 tabular-nums whitespace-nowrap">
                            {shift.overtimeMinutes > 0
                              ? `${formatShiftDuration(shift.overtimeMinutes * 60_000)} (${shift.overtimeSource})`
                              : "—"}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            {canAdjustOvertime && !shift.isOpenShift ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className={cn(
                                  "h-7 px-2 text-xs",
                                  shift.isMissingClockOut
                                    ? "font-semibold text-amber-700 dark:text-amber-300"
                                    : "text-primary",
                                )}
                                onClick={() => onAdjustShiftOvertime(shift)}
                              >
                                {shift.isMissingClockOut ? "Fix clock-out" : "Edit"}
                              </Button>
                            ) : shift.isOpenShift ? (
                              <span className="text-xs text-amber-600 dark:text-amber-400">
                                Active
                              </span>
                            ) : shift.isMissingClockOut ? (
                              <span className="text-xs text-amber-600 dark:text-amber-400">
                                Missing
                              </span>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>

          {/* Mobile footer: primary Email on top, Edit + PDF side-by-side below */}
          <div className="flex flex-col gap-2 border-t border-border pt-2.5 sm:hidden">
            {onSendGmail ? (
              <Button
                type="button"
                className="h-10 w-full text-xs font-semibold"
                onClick={() => onSendGmail(row)}
              >
                <Mail className="mr-1.5 size-3.5" />
                Send via Gmail
              </Button>
            ) : null}
            <Button
              type="button"
              variant={onSendGmail ? "outline" : "default"}
              className="h-10 w-full text-xs font-semibold"
              disabled={sendingEmail || !row.email}
              onClick={() => onSendEmail(row)}
            >
              <Mail className="mr-1.5 size-3.5" />
              {sendingEmail
                ? "Sending..."
                : onSendGmail
                  ? "Send via server email"
                  : "Send via Email"}
            </Button>
            <div className={cn("grid gap-2", canManagePay ? "grid-cols-2" : "grid-cols-1")}>
              {canManagePay ? (
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 text-xs font-semibold"
                  onClick={() => {
                    onClose();
                    onEditAdjustments(row);
                  }}
                >
                  <Pencil className="mr-1.5 size-3.5" />
                  Edit pay
                </Button>
              ) : null}
              <Button
                type="button"
                variant="outline"
                className="h-9 text-xs font-semibold"
                onClick={() => onDownloadPdf(row)}
              >
                <Download className="mr-1.5 size-3.5" />
                Download PDF
              </Button>
            </div>
          </div>

          {/* Desktop footer */}
          <div className="hidden flex-wrap items-center justify-between gap-2 border-t border-border pt-3 sm:flex">
            {canManagePay ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  onClose();
                  onEditAdjustments(row);
                }}
              >
                <Pencil className="mr-1.5 size-3.5" />
                Edit pay &amp; deductions
              </Button>
            ) : (
              <div />
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => onDownloadPdf(row)}>
                <Download className="mr-1.5 size-3.5" />
                Download PDF
              </Button>
              <Button
                type="button"
                variant={onSendGmail ? "outline" : "default"}
                size="sm"
                disabled={sendingEmail || !row.email}
                onClick={() => onSendEmail(row)}
              >
                <Mail className="mr-1.5 size-3.5" />
                {sendingEmail ? "Sending..." : onSendGmail ? "Server Email" : "Send via Email"}
              </Button>
              {onSendGmail ? (
                <Button type="button" size="sm" onClick={() => onSendGmail(row)}>
                  <Mail className="mr-1.5 size-3.5" />
                  Send via Gmail
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

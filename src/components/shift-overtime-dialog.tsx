import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  computePayrollBreakdown,
  formatExactPayCurrency,
  formatShiftDuration,
  MINUTES_PER_WORKDAY,
  normalizeAttendanceBreakPolicy,
  type OvertimeRateMode,
} from "@/lib/employee-id";
import { useShopStore } from "@/lib/shop-store";

export type ShiftOvertimeTarget = {
  shiftId: string;
  employeeName: string;
  workDate: string;
  clockInLabel: string;
  clockOutLabel: string;
  workedMinutes: number;
  currentOvertimeMinutes: number;
  overtimeSource: "auto" | "manual";
  timeIn?: string | null;
  timeOut?: string | null;
  grossMinutes?: number;
  breakMinutes?: number;
  unpaidBreakMinutes?: number | null;
  dailyRate?: number;
  overtimeMode?: OvertimeRateMode;
  overtimeMultiplier?: number;
  overtimeHourlyRate?: number | null;
  currency?: string;
  isMissingClockOut?: boolean;
  isOpenShift?: boolean;
  notes?: string | null;
};

function toLocalDateTimeInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  const hh = String(dt.getHours()).padStart(2, "0");
  const mm = String(dt.getMinutes()).padStart(2, "0");
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

function fromLocalDateTimeInput(value: string): string | null {
  const clean = value.trim();
  if (!clean) return null;
  const dt = new Date(clean);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toISOString();
}

export function ShiftOvertimeDialog({
  target,
  onClose,
  onSaved,
}: {
  target: ShiftOvertimeTarget | null;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const { state, updateAttendanceShift } = useShopStore();
  const [workDate, setWorkDate] = useState("");
  const [timeInInput, setTimeInInput] = useState("");
  const [timeOutInput, setTimeOutInput] = useState("");
  const [breakInput, setBreakInput] = useState("");
  const [otMode, setOtMode] = useState<"auto" | "manual">("auto");
  const [hoursStr, setHoursStr] = useState("0");
  const [minutesStr, setMinutesStr] = useState("0");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  const breakPolicy = useMemo(
    () => normalizeAttendanceBreakPolicy(state.attendancePolicy),
    [state.attendancePolicy],
  );

  useEffect(() => {
    if (!target) return;
    setWorkDate(target.workDate || "");
    setTimeInInput(toLocalDateTimeInput(target.timeIn));
    setTimeOutInput(toLocalDateTimeInput(target.timeOut));
    setBreakInput(
      target.unpaidBreakMinutes !== null && target.unpaidBreakMinutes !== undefined
        ? String(target.unpaidBreakMinutes)
        : "",
    );
    const mins = Math.max(0, Math.floor(target.currentOvertimeMinutes));
    setOtMode(target.overtimeSource === "manual" ? "manual" : "auto");
    setHoursStr(String(Math.floor(mins / 60)));
    setMinutesStr(String(mins % 60));
    setNotes(target.notes ?? "");
  }, [target]);

  const parsedTimeInIso = fromLocalDateTimeInput(timeInInput);
  const parsedTimeOutIso = fromLocalDateTimeInput(timeOutInput);
  const hasTimeFields = Boolean(target?.timeIn || timeInInput || timeOutInput);

  const parsedBreakRaw = breakInput.trim() === "" ? null : Number(breakInput);
  const validBreak =
    parsedBreakRaw === null ||
    (Number.isFinite(parsedBreakRaw) &&
      Number.isInteger(parsedBreakRaw) &&
      parsedBreakRaw >= 0 &&
      parsedBreakRaw <= 240);

  const timeError =
    timeOutInput.trim() && !parsedTimeOutIso
      ? "Enter a valid clock-out date and time."
      : timeInInput.trim() && !parsedTimeInIso
        ? "Enter a valid clock-in date and time."
        : parsedTimeInIso &&
            parsedTimeOutIso &&
            Date.parse(parsedTimeOutIso) <= Date.parse(parsedTimeInIso)
          ? "Clock-out must be later than clock-in."
          : null;

  const grossMinutes = useMemo(() => {
    if (!target) return 0;
    if (parsedTimeInIso && parsedTimeOutIso && !timeError) {
      return Math.max(
        0,
        Math.floor((Date.parse(parsedTimeOutIso) - Date.parse(parsedTimeInIso)) / 60_000),
      );
    }
    if (hasTimeFields && !parsedTimeOutIso) {
      return 0;
    }
    return Math.max(0, Math.floor(target.grossMinutes ?? target.workedMinutes));
  }, [target, parsedTimeInIso, parsedTimeOutIso, timeError, hasTimeFields]);

  const previewBreak = useMemo(() => {
    if (!validBreak || grossMinutes <= 0) return { minutes: 0, source: "none" as const };
    if (parsedBreakRaw !== null) {
      return { minutes: Math.min(grossMinutes, parsedBreakRaw), source: "manual" as const };
    }
    if (
      breakPolicy.defaultBreakMinutes > 0 &&
      grossMinutes >= breakPolicy.breakAppliesAfterMinutes
    ) {
      return {
        minutes: Math.min(grossMinutes, breakPolicy.defaultBreakMinutes),
        source: "auto" as const,
      };
    }
    return { minutes: 0, source: "none" as const };
  }, [validBreak, grossMinutes, parsedBreakRaw, breakPolicy]);

  const paidMinutes = Math.max(0, grossMinutes - previewBreak.minutes);

  const parsedHours = hoursStr.trim() === "" ? 0 : Number(hoursStr);
  const parsedMinutes = minutesStr.trim() === "" ? 0 : Number(minutesStr);
  const validOtIntegers =
    Number.isFinite(parsedHours) &&
    Number.isFinite(parsedMinutes) &&
    Number.isInteger(parsedHours) &&
    Number.isInteger(parsedMinutes) &&
    parsedHours >= 0 &&
    parsedMinutes >= 0 &&
    parsedMinutes < 60;

  const enteredOtMinutes = validOtIntegers ? parsedHours * 60 + parsedMinutes : 0;
  const exceedsPaid = otMode === "manual" && validOtIntegers && enteredOtMinutes > paidMinutes;

  const validationError = !workDate
    ? "Select a shift date."
    : timeError
      ? timeError
      : !validBreak
        ? "Unpaid break must be a whole number between 0 and 240 minutes."
        : otMode === "manual" && !validOtIntegers
          ? "Enter whole OT hours (0+) and minutes (0–59)."
          : exceedsPaid
            ? `Overtime cannot exceed paid shift duration (${paidMinutes}m).`
            : null;

  const previewOt =
    paidMinutes <= 0
      ? 0
      : otMode === "manual" && validOtIntegers && !exceedsPaid
        ? enteredOtMinutes
        : Math.max(0, paidMinutes - MINUTES_PER_WORKDAY);
  const previewRegular = Math.max(0, paidMinutes - previewOt);

  const previewPay = useMemo(() => {
    if (!target || typeof target.dailyRate !== "number") return null;
    return computePayrollBreakdown({
      dailyRate: target.dailyRate,
      workedMinutes: paidMinutes,
      overtimeMinutes: previewOt,
      overtimeMode: target.overtimeMode,
      overtimeMultiplier: target.overtimeMultiplier,
      overtimeHourlyRate: target.overtimeHourlyRate,
    });
  }, [target, paidMinutes, previewOt]);

  const currency = target?.currency || state.currency || "₱";

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!target || validationError) return;
    setBusy(true);
    try {
      await updateAttendanceShift({
        shiftId: target.shiftId,
        workDate: workDate || undefined,
        ...(hasTimeFields
          ? {
              timeIn: parsedTimeInIso,
              timeOut: parsedTimeOutIso,
            }
          : {}),
        unpaidBreakMinutes: parsedBreakRaw,
        manualOvertimeMinutes: otMode === "manual" ? enteredOtMinutes : null,
        notes: notes.trim() || null,
      });
      toast.success(
        target.isMissingClockOut && parsedTimeOutIso
          ? `Resolved clock-out for ${target.employeeName} (${formatShiftDuration(paidMinutes * 60_000)} paid)`
          : `Updated shift for ${target.employeeName} (${formatShiftDuration(paidMinutes * 60_000)} paid)`,
      );
      onSaved?.();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save shift changes.");
    } finally {
      setBusy(false);
    }
  }

  async function handleResetOtToAuto() {
    if (!target) return;
    setOtMode("auto");
    setBusy(true);
    try {
      await updateAttendanceShift({
        shiftId: target.shiftId,
        manualOvertimeMinutes: null,
      });
      toast.success(`Reset ${target.employeeName}'s shift OT to Auto (>8h/day)`);
      onSaved?.();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not reset overtime.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={Boolean(target)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md p-5 sm:p-6">
        <DialogHeader>
          <DialogTitle className="font-display text-lg font-bold">
            {target?.isMissingClockOut ? "Fix missing clock-out" : "Edit shift"}
          </DialogTitle>
          <DialogDescription>
            {target
              ? `${target.employeeName} · ${target.workDate} (${target.clockInLabel} – ${target.clockOutLabel})`
              : ""}
          </DialogDescription>
        </DialogHeader>

        {target ? (
          <form onSubmit={handleSave} className="space-y-3.5">
            {target.isMissingClockOut && !parsedTimeOutIso ? (
              <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>
                  This shift has no clock-out and currently pays{" "}
                  {formatExactPayCurrency(0, currency)}. Enter the actual clock-out time below to
                  include it in payroll.
                </span>
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label
                  htmlFor="shift-edit-date"
                  className="text-xs font-semibold text-muted-foreground"
                >
                  Work date
                </label>
                <input
                  id="shift-edit-date"
                  type="date"
                  value={workDate}
                  onChange={(e) => setWorkDate(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 text-sm text-foreground"
                />
              </div>

              {hasTimeFields ? (
                <>
                  <div>
                    <label
                      htmlFor="shift-edit-in"
                      className="text-xs font-semibold text-muted-foreground"
                    >
                      Clock in
                    </label>
                    <input
                      id="shift-edit-in"
                      type="datetime-local"
                      value={timeInInput}
                      onChange={(e) => setTimeInInput(e.target.value)}
                      className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-2.5 text-xs tabular-nums text-foreground"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="shift-edit-out"
                      className="text-xs font-semibold text-muted-foreground"
                    >
                      Clock out
                    </label>
                    <input
                      id="shift-edit-out"
                      type="datetime-local"
                      value={timeOutInput}
                      onChange={(e) => setTimeOutInput(e.target.value)}
                      className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-2.5 text-xs tabular-nums text-foreground"
                    />
                  </div>
                </>
              ) : null}
            </div>

            <div>
              <label
                htmlFor="shift-edit-break"
                className="text-xs font-semibold text-muted-foreground"
              >
                Unpaid break (minutes)
              </label>
              <input
                id="shift-edit-break"
                type="number"
                min={0}
                max={240}
                step={1}
                placeholder={
                  breakPolicy.defaultBreakMinutes > 0
                    ? `Shop default (${breakPolicy.defaultBreakMinutes}m after ${breakPolicy.breakAppliesAfterMinutes}m)`
                    : "Shop default (0m)"
                }
                value={breakInput}
                onChange={(e) => setBreakInput(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 text-sm tabular-nums text-foreground"
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Leave blank for shop default, or enter 0 to waive break deduction for this shift.
              </p>
            </div>

            <div className="space-y-2 rounded-lg border border-border bg-muted/25 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">Overtime rule</span>
                <div className="flex items-center gap-1 rounded-md border border-border bg-background p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setOtMode("auto")}
                    className={`rounded px-2 py-1 font-medium transition-colors ${
                      otMode === "auto"
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Auto (&gt;8h)
                  </button>
                  <button
                    type="button"
                    onClick={() => setOtMode("manual")}
                    className={`rounded px-2 py-1 font-medium transition-colors ${
                      otMode === "manual"
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Manual
                  </button>
                </div>
              </div>

              {otMode === "manual" ? (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <label
                      htmlFor="ot-override-hours"
                      className="text-xs font-semibold text-muted-foreground"
                    >
                      OT hours
                    </label>
                    <input
                      id="ot-override-hours"
                      type="number"
                      min={0}
                      step={1}
                      value={hoursStr}
                      onChange={(e) => setHoursStr(e.target.value)}
                      className="mt-1 h-9 w-full rounded-lg border border-border bg-input-bg px-3 font-mono text-sm font-bold tabular-nums text-foreground"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="ot-override-minutes"
                      className="text-xs font-semibold text-muted-foreground"
                    >
                      OT minutes (0–59)
                    </label>
                    <input
                      id="ot-override-minutes"
                      type="number"
                      min={0}
                      max={59}
                      step={1}
                      value={minutesStr}
                      onChange={(e) => setMinutesStr(e.target.value)}
                      className="mt-1 h-9 w-full rounded-lg border border-border bg-input-bg px-3 font-mono text-sm font-bold tabular-nums text-foreground"
                    />
                  </div>
                </div>
              ) : null}
            </div>

            <div>
              <label
                htmlFor="shift-edit-notes"
                className="text-xs font-semibold text-muted-foreground"
              >
                Note (optional)
              </label>
              <input
                id="shift-edit-notes"
                type="text"
                maxLength={300}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Reason for edit or clock-out correction"
                className="mt-1 h-9 w-full rounded-lg border border-border bg-input-bg px-3 text-xs text-foreground"
              />
            </div>

            {validationError ? (
              <p className="text-xs font-medium text-destructive">{validationError}</p>
            ) : (
              <div className="rounded-lg border border-border/80 bg-background px-3.5 py-2.5 text-xs tabular-nums">
                <div className="flex items-center justify-between gap-2 text-muted-foreground">
                  <span>Elapsed time</span>
                  <span className="font-mono text-foreground">
                    {formatShiftDuration(grossMinutes * 60_000)} ({grossMinutes}m)
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between gap-2 text-muted-foreground">
                  <span>
                    Unpaid break{" "}
                    {previewBreak.source === "auto"
                      ? "(auto)"
                      : previewBreak.source === "manual"
                        ? "(manual)"
                        : ""}
                  </span>
                  <span className="font-mono text-foreground">-{previewBreak.minutes}m</span>
                </div>
                <div className="mt-1 flex items-center justify-between gap-2 text-muted-foreground">
                  <span>Paid regular</span>
                  <span className="font-mono font-semibold text-foreground">
                    {formatShiftDuration(previewRegular * 60_000)} ({previewRegular}m)
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between gap-2 text-muted-foreground">
                  <span>Overtime</span>
                  <span className="font-mono font-bold text-amber-600 dark:text-amber-400">
                    {formatShiftDuration(previewOt * 60_000)} ({previewOt}m)
                  </span>
                </div>
                {previewPay ? (
                  <div className="mt-2 flex items-center justify-between gap-2 border-t border-border pt-2 font-semibold text-foreground">
                    <span>Exact shift pay</span>
                    <span className="font-mono">
                      {formatExactPayCurrency(previewPay.totalPay, currency)}
                    </span>
                  </div>
                ) : null}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
              {target.overtimeSource === "manual" ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleResetOtToAuto()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted/60 disabled:opacity-50"
                >
                  <RotateCcw className="size-3.5" />
                  Reset OT
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={onClose}
                  className="inline-flex h-9 items-center rounded-lg border border-border bg-background px-3 text-xs font-semibold text-muted-foreground hover:text-foreground"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy || Boolean(validationError)}
                  className="inline-flex h-9 items-center rounded-lg bg-primary px-3.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {busy ? "Saving..." : "Save shift"}
                </button>
              </div>
            </div>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

import { useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatShiftDuration } from "@/lib/employee-id";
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
};

export function ShiftOvertimeDialog({
  target,
  onClose,
  onSaved,
}: {
  target: ShiftOvertimeTarget | null;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const { setShiftOvertimeOverride } = useShopStore();
  const [hoursStr, setHoursStr] = useState("0");
  const [minutesStr, setMinutesStr] = useState("0");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!target) return;
    const mins = Math.max(0, Math.floor(target.currentOvertimeMinutes));
    setHoursStr(String(Math.floor(mins / 60)));
    setMinutesStr(String(mins % 60));
  }, [target]);

  const parsedHours = hoursStr.trim() === "" ? 0 : Number(hoursStr);
  const parsedMinutes = minutesStr.trim() === "" ? 0 : Number(minutesStr);
  const validIntegers =
    Number.isFinite(parsedHours) &&
    Number.isFinite(parsedMinutes) &&
    Number.isInteger(parsedHours) &&
    Number.isInteger(parsedMinutes) &&
    parsedHours >= 0 &&
    parsedMinutes >= 0 &&
    parsedMinutes < 60;

  const enteredTotalMinutes = validIntegers ? parsedHours * 60 + parsedMinutes : -1;
  const maxMinutes = target ? Math.max(0, Math.floor(target.workedMinutes)) : 0;
  const exceedsWorked = validIntegers && enteredTotalMinutes > maxMinutes;

  const validationError = !validIntegers
    ? "Enter whole hours (0+) and minutes (0–59)."
    : exceedsWorked
      ? `Overtime cannot exceed total worked shift duration (${maxMinutes}m).`
      : null;

  const previewOt = validIntegers && !exceedsWorked ? enteredTotalMinutes : 0;
  const previewRegular = Math.max(0, maxMinutes - previewOt);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!target || validationError) return;
    setBusy(true);
    try {
      await setShiftOvertimeOverride({
        shiftId: target.shiftId,
        manualOvertimeMinutes: enteredTotalMinutes,
      });
      toast.success(
        `Saved manual OT (${formatShiftDuration(enteredTotalMinutes * 60_000)}) for ${target.employeeName}`,
      );
      onSaved?.();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save overtime override.");
    } finally {
      setBusy(false);
    }
  }

  async function handleResetToAuto() {
    if (!target) return;
    setBusy(true);
    try {
      await setShiftOvertimeOverride({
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
            Adjust shift overtime
          </DialogTitle>
          <DialogDescription>
            {target
              ? `${target.employeeName} · ${target.workDate} (${target.clockInLabel} – ${target.clockOutLabel})`
              : ""}
          </DialogDescription>
        </DialogHeader>

        {target ? (
          <form onSubmit={handleSave} className="space-y-4">
            <div className="rounded-lg border border-border bg-muted/35 px-3.5 py-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Total worked</span>
                <span className="font-mono font-bold tabular-nums text-foreground">
                  {formatShiftDuration(maxMinutes * 60_000)} ({maxMinutes}m)
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Current calculation</span>
                <span className="font-mono font-semibold tabular-nums text-foreground">
                  {formatShiftDuration(target.currentOvertimeMinutes * 60_000)} OT ·{" "}
                  {target.overtimeSource === "manual" ? "Manual" : "Auto"}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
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
                  className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 font-mono text-sm font-bold tabular-nums text-foreground"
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
                  className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 font-mono text-sm font-bold tabular-nums text-foreground"
                />
              </div>
            </div>

            {validationError ? (
              <p className="text-xs font-medium text-destructive">{validationError}</p>
            ) : (
              <div className="rounded-lg border border-border/80 bg-background px-3.5 py-2.5 text-xs tabular-nums">
                <div className="flex items-center justify-between gap-2 text-muted-foreground">
                  <span>Resulting regular time</span>
                  <span className="font-mono font-semibold text-foreground">
                    {formatShiftDuration(previewRegular * 60_000)} ({previewRegular}m)
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between gap-2 text-muted-foreground">
                  <span>Resulting overtime</span>
                  <span className="font-mono font-bold text-amber-600 dark:text-amber-400">
                    {formatShiftDuration(previewOt * 60_000)} ({previewOt}m)
                  </span>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleResetToAuto()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted/60 disabled:opacity-50"
              >
                <RotateCcw className="size-3.5" />
                Reset to Auto (&gt;8h/day)
              </button>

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
                  {busy ? "Saving..." : "Save OT override"}
                </button>
              </div>
            </div>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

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
import {
  formatExactPayCurrency,
  resolvePayslipPayAdjustments,
  type PayslipPeriodAdjustment,
} from "@/lib/employee-id";
import { formatDateRangeLabel } from "@/lib/payslip";
import { useShopStore } from "@/lib/shop-store";

export type PayslipAdjustmentTarget = {
  staffId: string;
  staffName: string;
  startDate: string;
  endDate: string;
  regularPay: number;
  overtimePay: number;
  calculatedPay: number;
  defaultAddition: number;
  defaultDeduction: number;
  defaultAdjustmentNote: string | null;
  periodAdjustment: PayslipPeriodAdjustment | null;
};

export function PayslipAdjustmentDialog({
  target,
  currency,
  onClose,
}: {
  target: PayslipAdjustmentTarget | null;
  currency: string;
  onClose: () => void;
}) {
  const { setPayslipPayAdjustment } = useShopStore();
  const [overrideEnabled, setOverrideEnabled] = useState(false);
  const [overrideAmountStr, setOverrideAmountStr] = useState("");
  const [additionStr, setAdditionStr] = useState("");
  const [deductionStr, setDeductionStr] = useState("");
  const [noteStr, setNoteStr] = useState("");
  const [saveAsDefault, setSaveAsDefault] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!target) return;
    const p = target.periodAdjustment;
    const hasOverride = p?.overrideBasePay !== null && p?.overrideBasePay !== undefined;
    setOverrideEnabled(hasOverride);
    setOverrideAmountStr(
      hasOverride ? String(p!.overrideBasePay) : target.calculatedPay.toFixed(2),
    );
    const effectiveAdd =
      p?.addition !== null && p?.addition !== undefined ? p.addition : target.defaultAddition;
    const effectiveDed =
      p?.deduction !== null && p?.deduction !== undefined ? p.deduction : target.defaultDeduction;
    setAdditionStr(effectiveAdd > 0 ? String(effectiveAdd) : p?.addition === 0 ? "0" : "");
    setDeductionStr(effectiveDed > 0 ? String(effectiveDed) : p?.deduction === 0 ? "0" : "");
    setNoteStr(p?.note ?? target.defaultAdjustmentNote ?? "");
    setSaveAsDefault(false);
  }, [target]);

  const parsedOverride =
    overrideEnabled && overrideAmountStr.trim() !== "" ? Number(overrideAmountStr) : NaN;
  const parsedAdd = additionStr.trim() === "" ? 0 : Number(additionStr);
  const parsedDed = deductionStr.trim() === "" ? 0 : Number(deductionStr);

  const overrideInvalid =
    overrideEnabled && (!Number.isFinite(parsedOverride) || parsedOverride < 0);
  const additionInvalid = !Number.isFinite(parsedAdd) || parsedAdd < 0;
  const deductionInvalid = !Number.isFinite(parsedDed) || parsedDed < 0;

  const validationError = overrideInvalid
    ? "Enter a valid base pay override amount (0 or higher)."
    : additionInvalid
      ? "Enter a valid addition / increase amount (0 or higher)."
      : deductionInvalid
        ? "Enter a valid deduction amount (0 or higher)."
        : null;

  const previewResolution = target
    ? resolvePayslipPayAdjustments({
        regularPay: target.regularPay,
        overtimePay: target.overtimePay,
        recurring: {
          defaultAddition: target.defaultAddition,
          defaultDeduction: target.defaultDeduction,
          defaultAdjustmentNote: target.defaultAdjustmentNote,
        },
        periodAdjustment: {
          overrideBasePay: overrideEnabled && !overrideInvalid ? parsedOverride : null,
          addition: additionInvalid ? 0 : parsedAdd,
          deduction: deductionInvalid ? 0 : parsedDed,
          note: noteStr.trim() || null,
        },
      })
    : null;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!target || validationError) return;

    const cleanAdd = Math.round((parsedAdd + Number.EPSILON) * 100) / 100;
    const cleanDed = Math.round((parsedDed + Number.EPSILON) * 100) / 100;

    // Only store period addition/deduction override if different from recurring default or if saving as recurring default
    const periodAddition: number | null = saveAsDefault
      ? cleanAdd
      : cleanAdd === target.defaultAddition
        ? null
        : cleanAdd;
    const periodDeduction: number | null = saveAsDefault
      ? cleanDed
      : cleanDed === target.defaultDeduction
        ? null
        : cleanDed;

    const trimmedNote = noteStr.trim() || null;
    const periodNote =
      saveAsDefault || trimmedNote !== (target.defaultAdjustmentNote ?? null) ? trimmedNote : null;

    setBusy(true);
    try {
      await setPayslipPayAdjustment({
        staffId: target.staffId,
        startDate: target.startDate,
        endDate: target.endDate,
        overrideBasePay: overrideEnabled ? parsedOverride : null,
        addition: periodAddition,
        deduction: periodDeduction,
        note: periodNote,
        saveAsRecurringDefault: saveAsDefault,
      });
      toast.success(
        saveAsDefault
          ? `Saved pay adjustment and recurring default for ${target.staffName}`
          : `Saved payslip adjustment for ${target.staffName}`,
      );
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save pay adjustment.");
    } finally {
      setBusy(false);
    }
  }

  async function handleResetPeriodOverrides() {
    if (!target) return;
    setBusy(true);
    try {
      await setPayslipPayAdjustment({
        staffId: target.staffId,
        startDate: target.startDate,
        endDate: target.endDate,
        overrideBasePay: null,
        addition: null,
        deduction: null,
        note: null,
      });
      toast.success(`Cleared period overrides for ${target.staffName}`);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not reset period adjustments.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={Boolean(target)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg p-5 sm:p-6">
        <DialogHeader>
          <DialogTitle className="font-display text-lg font-bold">Adjust payslip pay</DialogTitle>
          <DialogDescription>
            {target
              ? `${target.staffName} · ${formatDateRangeLabel(target.startDate, target.endDate)}`
              : ""}
          </DialogDescription>
        </DialogHeader>

        {target && previewResolution ? (
          <form onSubmit={handleSave} className="space-y-4">
            <div className="rounded-lg border border-border bg-muted/35 px-3.5 py-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Calculated shift pay (Reg + OT)</span>
                <span className="font-mono font-bold tabular-nums text-foreground">
                  {formatExactPayCurrency(target.calculatedPay, currency)}
                </span>
              </div>
              {target.defaultAddition > 0 || target.defaultDeduction > 0 ? (
                <div className="mt-1 flex items-center justify-between gap-2 text-muted-foreground">
                  <span>Staff recurring defaults</span>
                  <span className="font-mono tabular-nums text-foreground">
                    +{formatExactPayCurrency(target.defaultAddition, currency)} / -
                    {formatExactPayCurrency(target.defaultDeduction, currency)}
                  </span>
                </div>
              ) : null}
            </div>

            {/* Base Pay Override Toggle & Input */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-muted-foreground">
                  Base pay for this period
                </span>
                <div
                  role="group"
                  aria-label="Base pay mode"
                  className="inline-grid grid-cols-2 rounded-lg border border-border bg-muted/60 p-0.5 text-[11px] font-semibold"
                >
                  <button
                    type="button"
                    onClick={() => setOverrideEnabled(false)}
                    className={`rounded-md px-2.5 py-1 transition-colors ${
                      !overrideEnabled
                        ? "bg-card text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Calculated pay
                  </button>
                  <button
                    type="button"
                    onClick={() => setOverrideEnabled(true)}
                    className={`rounded-md px-2.5 py-1 transition-colors ${
                      overrideEnabled
                        ? "bg-card text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Override pay
                  </button>
                </div>
              </div>

              {overrideEnabled ? (
                <div>
                  <label
                    htmlFor="payslip-override-base"
                    className="text-xs font-semibold text-muted-foreground"
                  >
                    Override base pay ({currency}) — applied before additions &amp; deductions
                  </label>
                  <input
                    id="payslip-override-base"
                    type="number"
                    min={0}
                    step="any"
                    value={overrideAmountStr}
                    onChange={(e) => setOverrideAmountStr(e.target.value)}
                    placeholder={target.calculatedPay.toFixed(2)}
                    className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 font-mono text-sm font-bold tabular-nums text-foreground"
                  />
                </div>
              ) : null}
            </div>

            {/* Single Lump-Sum Addition & Deduction */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="payslip-addition"
                    className="text-xs font-semibold text-muted-foreground"
                  >
                    Addition / increase ({currency})
                  </label>
                  {target.defaultAddition > 0 ? (
                    <button
                      type="button"
                      onClick={() => setAdditionStr(String(target.defaultAddition))}
                      className="text-[11px] font-semibold text-primary hover:underline"
                    >
                      Default ({formatExactPayCurrency(target.defaultAddition, currency)})
                    </button>
                  ) : null}
                </div>
                <input
                  id="payslip-addition"
                  type="number"
                  min={0}
                  step="any"
                  value={additionStr}
                  onChange={(e) => setAdditionStr(e.target.value)}
                  placeholder="0.00"
                  className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 font-mono text-sm font-bold tabular-nums text-foreground"
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="payslip-deduction"
                    className="text-xs font-semibold text-muted-foreground"
                  >
                    Deduction ({currency})
                  </label>
                  {target.defaultDeduction > 0 ? (
                    <button
                      type="button"
                      onClick={() => setDeductionStr(String(target.defaultDeduction))}
                      className="text-[11px] font-semibold text-primary hover:underline"
                    >
                      Default ({formatExactPayCurrency(target.defaultDeduction, currency)})
                    </button>
                  ) : null}
                </div>
                <input
                  id="payslip-deduction"
                  type="number"
                  min={0}
                  step="any"
                  value={deductionStr}
                  onChange={(e) => setDeductionStr(e.target.value)}
                  placeholder="0.00"
                  className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 font-mono text-sm font-bold tabular-nums text-foreground"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="payslip-adj-note"
                className="text-xs font-semibold text-muted-foreground"
              >
                Adjustment note (optional)
              </label>
              <input
                id="payslip-adj-note"
                type="text"
                maxLength={200}
                value={noteStr}
                onChange={(e) => setNoteStr(e.target.value)}
                placeholder="e.g. Performance bonus, holiday allowance, or cash advance"
                className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 text-sm text-foreground"
              />
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={saveAsDefault}
                onChange={(e) => setSaveAsDefault(e.target.checked)}
                className="size-4 rounded border-border accent-primary"
              />
              <span>
                Save this addition &amp; deduction as {target.staffName}&rsquo;s recurring default
              </span>
            </label>

            {validationError ? (
              <p className="text-xs font-medium text-destructive">{validationError}</p>
            ) : (
              <div className="rounded-lg border border-border/80 bg-background px-3.5 py-2.5 text-xs tabular-nums">
                <div className="flex items-center justify-between gap-2 text-muted-foreground">
                  <span>
                    Effective base{" "}
                    {previewResolution.isBasePayOverridden ? "(overridden)" : "(calculated)"}
                  </span>
                  <span className="font-mono font-semibold text-foreground">
                    {formatExactPayCurrency(previewResolution.effectiveBasePay, currency)}
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between gap-2 text-muted-foreground">
                  <span>Addition / increase</span>
                  <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                    +{formatExactPayCurrency(previewResolution.additionAmount, currency)}
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between gap-2 text-muted-foreground">
                  <span>Deduction</span>
                  <span className="font-mono font-semibold text-rose-600 dark:text-rose-400">
                    -{formatExactPayCurrency(previewResolution.deductionAmount, currency)}
                  </span>
                </div>
                <div className="mt-2 flex items-center justify-between gap-2 border-t border-border pt-2">
                  <span className="font-semibold text-foreground">Resulting net pay</span>
                  <span className="font-mono text-sm font-extrabold text-foreground">
                    {formatExactPayCurrency(previewResolution.netPay, currency)}
                  </span>
                </div>
                {previewResolution.netPayBeforeClamp < 0 ? (
                  <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-400">
                    Deductions exceed pay (
                    {formatExactPayCurrency(previewResolution.netPayBeforeClamp, currency)}); net
                    pay is clamped at {formatExactPayCurrency(0, currency)}.
                  </p>
                ) : null}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
              {target.periodAdjustment ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleResetPeriodOverrides()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted/60 disabled:opacity-50"
                >
                  <RotateCcw className="size-3.5" />
                  Clear period overrides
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
                  {busy ? "Saving..." : "Save pay adjustment"}
                </button>
              </div>
            </div>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

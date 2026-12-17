import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  CreditCard,
  Smartphone,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatExactPayCurrency } from "@/lib/employee-id";
import { financeTrackerQueryKey, loadFinanceTrackerSettings } from "@/lib/finance-settings";
import { DEFAULT_FINANCE_CARDS } from "@/lib/money-projection";
import {
  formatDateRangeLabel,
  formatPayrollPaymentMethodLabel,
  getPayrollPaymentMethodChannel,
  toLocalIsoDate,
  type PayrollEntryMode,
  type PayrollPaymentMethod,
  type PayrollPayoutRecord,
  type StaffPayslipData,
} from "@/lib/payslip";
import { useShopStore } from "@/lib/shop-store";
import { cn } from "@/lib/utils";

export type PayrollDuplicateNotice = {
  staffId: string;
  staffName: string;
  priorPeriodLabel: string;
  priorMethod: string;
  isExactMatch: boolean;
};

const PAYMENT_METHODS: Array<{
  id: PayrollPaymentMethod;
  label: string;
  icon: typeof Wallet;
}> = [
  { id: "Cash", label: "Cash", icon: Wallet },
  { id: "GCash", label: "E-wallet", icon: Smartphone },
  { id: "Bank", label: "Bank", icon: Building2 },
  { id: "Credit card", label: "Credit card", icon: CreditCard },
];

export function PayrollPayoutDialog({
  open,
  onClose,
  onConfirmed,
  startDate,
  endDate,
  currency,
  selectedPayslips,
  duplicateMatches,
}: {
  open: boolean;
  onClose: () => void;
  onConfirmed?: (record: PayrollPayoutRecord) => void;
  startDate: string;
  endDate: string;
  currency: string;
  selectedPayslips: readonly StaffPayslipData[];
  duplicateMatches: readonly PayrollDuplicateNotice[];
}) {
  const { state, confirmPayrollPayout } = useShopStore();
  const [paymentMethod, setPaymentMethod] = useState<PayrollPaymentMethod>("Cash");
  const [payoutDate, setPayoutDate] = useState(() => toLocalIsoDate());
  const [deductFromCashDrawer, setDeductFromCashDrawer] = useState(true);
  const [entryMode, setEntryMode] = useState<PayrollEntryMode>("combined");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const financeQuery = useQuery({
    queryKey: financeTrackerQueryKey(state.businessId),
    enabled: Boolean(open && state.businessId),
    queryFn: () => loadFinanceTrackerSettings(state.businessId!),
  });

  useEffect(() => {
    if (!open) return;
    const todayIso = toLocalIsoDate();
    setPaymentMethod("Cash");
    setPayoutDate(todayIso);
    setDeductFromCashDrawer(Boolean(state.cashDrawerOpen));
    setEntryMode("combined");
    setNote("");
  }, [open, state.cashDrawerOpen]);

  const payableStaff = useMemo(
    () => selectedPayslips.filter((p) => p.netPay > 0),
    [selectedPayslips],
  );

  const totals = useMemo(() => {
    const round = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
    return {
      basePay: round(payableStaff.reduce((s, p) => s + p.effectiveBasePay, 0)),
      additions: round(payableStaff.reduce((s, p) => s + p.additionAmount, 0)),
      deductions: round(payableStaff.reduce((s, p) => s + p.deductionAmount, 0)),
      netPay: round(payableStaff.reduce((s, p) => s + p.netPay, 0)),
    };
  }, [payableStaff]);

  const linkedCardName = useMemo(() => {
    const cards = financeQuery.data?.cards ?? DEFAULT_FINANCE_CARDS;
    const targetChannel = getPayrollPaymentMethodChannel(paymentMethod);
    const matched = cards.find((c) => c.linkedChannel === targetChannel);
    if (matched) return matched.name;
    if (targetChannel === "ewallet") return "GCash / E-Wallet";
    if (targetChannel === "bank") return "Bank / Card";
    return "Cash Drawer";
  }, [financeQuery.data?.cards, paymentMethod]);

  const showCashDrawerOption = paymentMethod === "Cash" && state.cashDrawerOpen;

  async function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    if (busy || payableStaff.length === 0 || totals.netPay <= 0) return;
    if (!payoutDate || !/^\d{4}-\d{2}-\d{2}$/.test(payoutDate)) {
      toast.error("Please select a valid payout date.");
      return;
    }

    setBusy(true);
    try {
      const record = await confirmPayrollPayout({
        startDate,
        endDate,
        payoutDate,
        paymentMethod,
        entryMode,
        deductFromCashDrawer: showCashDrawerOption ? deductFromCashDrawer : false,
        note: note.trim() || null,
        items: payableStaff.map((p) => ({
          staffId: p.staffId,
          staffName: p.name,
          employeeCode: p.employeeCode,
          workedMinutes: p.workedMinutes,
          regularMinutes: p.regularMinutes,
          overtimeMinutes: p.overtimeMinutes,
          regularPay: p.regularPay,
          overtimePay: p.overtimePay,
          effectiveBasePay: p.effectiveBasePay,
          additionAmount: p.additionAmount,
          deductionAmount: p.deductionAmount,
          netPay: p.netPay,
        })),
      });
      toast.success(
        record.cashDrawerDeducted
          ? `Confirmed ${formatExactPayCurrency(record.totalAmount, currency)} payroll via ${formatPayrollPaymentMethodLabel(paymentMethod)} — logged to Cashflow, Finance & Cash Drawer.`
          : `Confirmed ${formatExactPayCurrency(record.totalAmount, currency)} payroll via ${formatPayrollPaymentMethodLabel(paymentMethod)} — logged to Cashflow & Finance.`,
      );
      onConfirmed?.(record);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not record payroll payout.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display text-lg font-bold">
            Confirm payroll payout
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            {formatDateRangeLabel(startDate, endDate)} · {payableStaff.length}{" "}
            {payableStaff.length === 1 ? "staff member" : "staff members"} selected
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleConfirm} className="space-y-4">
          {duplicateMatches.length > 0 ? (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <div className="space-y-1">
                  <p className="font-semibold text-amber-900 dark:text-amber-200">
                    Duplicate or overlapping payout period detected
                  </p>
                  <p className="text-amber-800/90 dark:text-amber-300/90">
                    {duplicateMatches.length === 1
                      ? `${duplicateMatches[0]!.staffName} was already paid (${duplicateMatches[0]!.priorPeriodLabel} via ${duplicateMatches[0]!.priorMethod}).`
                      : `${duplicateMatches.length} selected staff already have payouts overlapping this range (${duplicateMatches
                          .slice(0, 2)
                          .map((d) => `${d.staffName}: ${d.priorPeriodLabel}`)
                          .join(
                            "; ",
                          )}${duplicateMatches.length > 2 ? ` +${duplicateMatches.length - 2} more` : ""}).`}{" "}
                    Confirm only if you intend to issue an additional payout.
                  </p>
                </div>
              </div>
            </div>
          ) : null}

          <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs">
            <div className="flex items-center justify-between text-muted-foreground">
              <span>Base pay ({payableStaff.length} selected)</span>
              <span className="font-mono font-semibold tabular-nums text-foreground">
                {formatExactPayCurrency(totals.basePay, currency)}
              </span>
            </div>
            {totals.additions > 0 ? (
              <div className="mt-1 flex items-center justify-between text-emerald-700 dark:text-emerald-400">
                <span>Additions / increases</span>
                <span className="font-mono font-semibold tabular-nums">
                  +{formatExactPayCurrency(totals.additions, currency)}
                </span>
              </div>
            ) : null}
            {totals.deductions > 0 ? (
              <div className="mt-1 flex items-center justify-between text-rose-700 dark:text-rose-400">
                <span>Deductions</span>
                <span className="font-mono font-semibold tabular-nums">
                  -{formatExactPayCurrency(totals.deductions, currency)}
                </span>
              </div>
            ) : null}
            <div className="mt-2 flex items-center justify-between border-t border-divider pt-2 text-sm font-bold text-foreground">
              <span>Total disbursement</span>
              <span className="font-mono text-base tabular-nums">
                {formatExactPayCurrency(totals.netPay, currency)}
              </span>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-foreground">Payment method</label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {PAYMENT_METHODS.map((m) => {
                const Icon = m.icon;
                const active = paymentMethod === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setPaymentMethod(m.id);
                      if (m.id === "Cash") {
                        setDeductFromCashDrawer(
                          Boolean(state.cashDrawerOpen) && payoutDate === toLocalIsoDate(),
                        );
                      }
                    }}
                    className={cn(
                      "flex h-10 items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-semibold whitespace-nowrap transition-colors",
                      active
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Icon className="size-3.5 shrink-0" />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-muted-foreground">
              Debits <span className="font-semibold text-foreground">{linkedCardName}</span> in
              Money &amp; Finance tracking and records in Expenses.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-foreground">Payout date</span>
              <input
                type="date"
                value={payoutDate}
                onChange={(e) => {
                  const nextDate = e.target.value;
                  setPayoutDate(nextDate);
                  setDeductFromCashDrawer(
                    Boolean(state.cashDrawerOpen) && nextDate === toLocalIsoDate(),
                  );
                }}
                required
                className="h-10 w-full rounded-lg border border-border bg-input-bg px-3 font-mono text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-foreground">
                Reference / note{" "}
                <span className="font-normal text-muted-foreground">(optional)</span>
              </span>
              <input
                type="text"
                maxLength={200}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. Dec 15 cutoff · Bank ref 1042"
                className="h-10 w-full rounded-lg border border-border bg-input-bg px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
            </label>
          </div>

          {showCashDrawerOption ? (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border bg-muted/25 p-3 text-xs">
              <input
                type="checkbox"
                checked={deductFromCashDrawer}
                onChange={(e) => setDeductFromCashDrawer(e.target.checked)}
                className="mt-0.5 size-4 rounded border-border accent-primary"
              />
              <span className="space-y-0.5">
                <span className="block font-semibold text-foreground">
                  Deduct from open cash register drawer
                </span>
                <span className="block text-[11px] text-muted-foreground">
                  {payoutDate === toLocalIsoDate()
                    ? "Logs a Cash Out movement so today’s register till and Daily Close stay balanced."
                    : "Unchecked by default for backdated payouts so today’s till count is not changed."}
                </span>
              </span>
            </label>
          ) : null}

          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-foreground">
              Cashflow &amp; expense ledger mode
            </span>
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
              <button
                type="button"
                onClick={() => setEntryMode("combined")}
                className={cn(
                  "rounded-md px-3 py-1.5 text-xs font-semibold transition-colors",
                  entryMode === "combined"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Combined payroll entry
              </button>
              <button
                type="button"
                onClick={() => setEntryMode("per_staff")}
                className={cn(
                  "rounded-md px-3 py-1.5 text-xs font-semibold transition-colors",
                  entryMode === "per_staff"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Per-staff entries ({payableStaff.length})
              </button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              {entryMode === "combined"
                ? "Logs 1 combined Payroll disbursement row in Cashflow & Expenses."
                : `Logs ${payableStaff.length} individual Payroll expense ${payableStaff.length === 1 ? "row" : "rows"} (one per staff member).`}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="h-10 rounded-lg border border-border bg-background px-4 text-xs font-semibold text-foreground hover:bg-muted/60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || payableStaff.length === 0 || totals.netPay <= 0}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              <CheckCircle2 className="size-3.5" />
              {busy
                ? "Recording payout..."
                : `Confirm & pay · ${formatExactPayCurrency(totals.netPay, currency)}`}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

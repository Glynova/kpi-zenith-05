import { useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Wallet } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { formatCurrencyExact } from "@/lib/format";
import {
  computeCashDrawerTotalsFromSales,
  computeExpectedDrawerCash,
  toBusinessDateStr,
} from "@/lib/pos-readings";
import { useShopStore } from "@/lib/shop-store";
import { useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { cn } from "@/lib/utils";

const PRESET_FLOATS = [1000, 2500, 5000] as const;

export function OpenRegisterDialog({
  open,
  onOpenChange,
  onOpened,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpened?: () => void;
}) {
  const { state, openRegister, formatPhp } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const [amountInput, setAmountInput] = useState(() =>
    state.openingCash > 0 ? String(state.openingCash) : "2500",
  );
  const [busy, setBusy] = useState(false);

  const parsedAmount = Math.max(0, Number(amountInput) || 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md rounded-2xl border border-border">
        <DialogHeader>
          <DialogTitle className="font-display">
            {state.cashDrawerOpen ? "Update opening float" : "Open cash register"}
          </DialogTitle>
        </DialogHeader>

        <ReadOnlyUpgradeNotice actionLabel="open or update the cash register" />

        <div className="space-y-4 py-1">
          <div className="flex flex-wrap gap-2">
            {PRESET_FLOATS.map((amt) => {
              const active = Number(amountInput) === amt;
              return (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setAmountInput(String(amt))}
                  className={cn(
                    "inline-flex h-10 cursor-pointer items-center rounded-xl px-3.5 text-xs font-bold tabular-nums transition",
                    active
                      ? "bg-pill-active text-pill-active-foreground"
                      : "border border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {formatPhp(amt)}
                </button>
              );
            })}
          </div>

          <div>
            <label
              htmlFor="dialog-open-float"
              className="text-xs font-semibold text-muted-foreground"
            >
              Starting drawer cash ({state.currency})
            </label>
            <input
              id="dialog-open-float"
              type="number"
              min={0}
              step="any"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              className="mt-1.5 h-12 w-full rounded-xl border border-border bg-input-bg px-3.5 font-display text-xl font-bold tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </div>
        </div>

        <DialogFooter className="gap-2 sm:justify-end">
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={busy || isReadOnly}
            title={isReadOnly ? "Renew in Billing to open register" : undefined}
            onClick={async () => {
              if (isReadOnly) return;
              if (!state.businessId) {
                toast.error("Set up your shop first.");
                return;
              }
              setBusy(true);
              try {
                await openRegister(parsedAmount);
                toast.success(`Shift started with ${formatPhp(parsedAmount)}.`);
                onOpenChange(false);
                onOpened?.();
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Could not open register.");
              } finally {
                setBusy(false);
              }
            }}
          >
            <Wallet className="mr-1.5 size-4" />
            {busy ? "Saving..." : `Open register · ${formatPhp(parsedAmount)}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CashInOutDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { state, addCashTransaction } = useShopStore();
  const formatMoney = (amount: number) =>
    formatCurrencyExact(amount, state.currencyCode || state.currency || "PHP");
  const { isReadOnly } = useWorkspaceWriteAccess();
  const [kind, setKind] = useState<"cash_in" | "cash_out">("cash_out");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const todayStr = toBusinessDateStr(new Date(), state.timezone || undefined);
  const todaysSales = state.sales.filter(
    (s) => toBusinessDateStr(s.createdAt, state.timezone || undefined) === todayStr,
  );
  const { cashSales, cashRefunds } = computeCashDrawerTotalsFromSales(todaysSales);

  const expectedCash = computeExpectedDrawerCash({
    openingCash: state.openingCash,
    cashSales,
    cashAdded: state.cashAddedToday,
    cashRemoved: state.cashRemovedToday,
    cashRefunds,
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md rounded-2xl border border-border">
        <DialogHeader>
          <DialogTitle className="font-display">Cash in / Cash out</DialogTitle>
        </DialogHeader>

        <ReadOnlyUpgradeNotice actionLabel="record cash in or cash out" />

        <div className="space-y-4 py-1">
          <dl className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-muted/40 p-3 text-xs">
            <div>
              <dt className="text-muted-foreground">Opening</dt>
              <dd className="mt-0.5 font-semibold tabular-nums text-foreground">
                {formatMoney(state.openingCash)}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Cash sales</dt>
              <dd className="mt-0.5 font-semibold tabular-nums text-foreground">
                {formatMoney(cashSales)}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Pay-ins / Pay-outs</dt>
              <dd className="mt-0.5 font-semibold tabular-nums text-foreground">
                +{formatMoney(state.cashAddedToday)} / -{formatMoney(state.cashRemovedToday)}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Expected in till</dt>
              <dd className="mt-0.5 font-bold tabular-nums text-foreground">
                {formatMoney(expectedCash)}
              </dd>
            </div>
          </dl>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setKind("cash_in")}
              className={cn(
                "flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border text-xs font-bold transition",
                kind === "cash_in"
                  ? "border-emerald-700 bg-emerald-700 text-white"
                  : "border-border bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              <ArrowDownLeft className="size-4" />
              Cash in
            </button>
            <button
              type="button"
              onClick={() => setKind("cash_out")}
              className={cn(
                "flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border text-xs font-bold transition",
                kind === "cash_out"
                  ? "border-destructive bg-destructive text-white"
                  : "border-border bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              <ArrowUpRight className="size-4" />
              Cash out
            </button>
          </div>

          <div>
            <label
              htmlFor="dialog-cash-move-amt"
              className="text-xs font-semibold text-muted-foreground"
            >
              Amount ({state.currency})
            </label>
            <input
              id="dialog-cash-move-amt"
              type="number"
              min={1}
              step="any"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
              className="mt-1 h-12 w-full rounded-xl border border-border bg-input-bg px-3.5 font-display text-xl font-bold tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </div>

          <div>
            <label
              htmlFor="dialog-cash-move-reason"
              className="text-xs font-semibold text-muted-foreground"
            >
              Reason
            </label>
            <input
              id="dialog-cash-move-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={
                kind === "cash_in" ? "Change coins or float" : "Supplies, petty cash, or safe drop"
              }
              className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </div>
        </div>

        <DialogFooter className="gap-2 sm:justify-end">
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={busy || isReadOnly}
            title={isReadOnly ? "Renew in Billing to save cash movements" : undefined}
            onClick={async () => {
              if (isReadOnly) return;
              const num = Number(amount);
              if (!Number.isFinite(num) || num <= 0) {
                toast.error("Enter an amount greater than 0.");
                return;
              }
              setBusy(true);
              try {
                await addCashTransaction(
                  kind,
                  num,
                  reason.trim() || (kind === "cash_in" ? "Cash added" : "Cash removed"),
                );
                toast.success("Saved to cash drawer.");
                setAmount("");
                setReason("");
                onOpenChange(false);
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Could not save cash entry.");
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Saving..." : "Save cash entry"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

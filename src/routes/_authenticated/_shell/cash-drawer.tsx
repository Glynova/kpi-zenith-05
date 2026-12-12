import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowDownLeft, ArrowUpRight, Lock } from "lucide-react";
import { toast } from "sonner";

import {
  ActionBar,
  BackHeader,
  GroupCard,
  PageStage,
  PrimaryButton,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { useShopStore } from "@/lib/shop-store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/cash-drawer")({
  component: CashDrawerPage,
});

function CashDrawerPage() {
  const { state, loading, addCashTransaction, formatPhp } = useShopStore();
  const [kind, setKind] = useState<"cash_in" | "cash_out">("cash_out");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  if (loading) {
    return (
      <PageStage size="narrow">
        <BackHeader title="Cash in or out" backTo="/money" />
        <ShopLoadingState label="Loading cash drawer..." />
      </PageStage>
    );
  }

  const todayStr = new Date().toISOString().slice(0, 10);
  const cashSalesToday = state.sales
    .filter(
      (s) =>
        s.status !== "Refunded" && s.createdAt.slice(0, 10) === todayStr && s.method === "Cash",
    )
    .reduce((sum, s) => sum + s.total, 0);

  const expectedCash = Math.max(
    0,
    state.openingCash + cashSalesToday + state.cashAddedToday - state.cashRemovedToday,
  );

  return (
    <PageStage size="narrow">
      <BackHeader
        title="Cash in or out"
        subtitle="Record cash added to or taken out of your till without a sale."
        backTo="/money"
        right={
          <Link
            to="/daily-close"
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-card px-3.5 text-xs font-bold text-foreground ring-1 ring-border hover:bg-muted/60"
          >
            <Lock className="size-3.5 text-primary" />
            Close day
          </Link>
        }
      />

      <div className="shop-navy-card grid grid-cols-2 gap-4 p-5 sm:grid-cols-4">
        <div>
          <p className="text-xs text-white/75">Opening</p>
          <p className="mt-1 font-display text-lg font-extrabold tabular-nums">
            {formatPhp(state.openingCash)}
          </p>
        </div>
        <div>
          <p className="text-xs text-white/75">Cash sales</p>
          <p className="mt-1 font-display text-lg font-extrabold tabular-nums">
            {formatPhp(cashSalesToday)}
          </p>
        </div>
        <div>
          <p className="text-xs text-white/75">In / Out</p>
          <p className="mt-1 font-display text-lg font-extrabold tabular-nums">
            +{formatPhp(state.cashAddedToday)} / -{formatPhp(state.cashRemovedToday)}
          </p>
        </div>
        <div>
          <p className="text-xs text-white/75">In drawer now</p>
          <p className="mt-1 font-display text-lg font-extrabold tabular-nums text-gold">
            {formatPhp(expectedCash)}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => setKind("cash_in")}
          className={cn(
            "flex h-14 items-center justify-center gap-2 rounded-[12px] text-sm font-bold transition",
            kind === "cash_in"
              ? "bg-success text-success-foreground"
              : "border border-border bg-card text-muted-foreground hover:text-foreground",
          )}
        >
          <ArrowDownLeft className="size-4.5" />
          Cash in
        </button>
        <button
          type="button"
          onClick={() => setKind("cash_out")}
          className={cn(
            "flex h-14 items-center justify-center gap-2 rounded-[12px] text-sm font-bold transition",
            kind === "cash_out"
              ? "bg-pill-active text-pill-active-foreground"
              : "border border-border bg-card text-muted-foreground hover:text-foreground",
          )}
        >
          <ArrowUpRight className="size-4.5" />
          Cash out
        </button>
      </div>

      <GroupCard className="space-y-4 p-5">
        <div className="flex items-center justify-between">
          <span className="text-sm font-extrabold text-foreground">Entry details</span>
          <StatusPill tone={kind === "cash_in" ? "green" : "amber"}>
            {kind === "cash_in" ? "Add to till" : "Remove from till"}
          </StatusPill>
        </div>
        <div>
          <label htmlFor="cash-move-amt" className="block text-xs font-bold text-muted-foreground">
            Amount ({state.currency})
          </label>
          <input
            id="cash-move-amt"
            type="number"
            min={1}
            step="any"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0"
            className="mt-1.5 h-14 w-full rounded-[16px] border border-border bg-input-bg px-4 font-display text-2xl font-extrabold tabular-nums text-foreground focus:border-primary focus:outline-none"
          />
        </div>
        <div>
          <label
            htmlFor="cash-move-reason"
            className="block text-xs font-bold text-muted-foreground"
          >
            Why?
          </label>
          <input
            id="cash-move-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={
              kind === "cash_in" ? "Change coins or float" : "Bank deposit or petty cash"
            }
            className="mt-1.5 h-13 w-full rounded-[16px] border border-border bg-input-bg px-4 text-sm font-semibold text-foreground focus:border-primary focus:outline-none"
          />
        </div>
      </GroupCard>

      <ActionBar>
        <PrimaryButton
          inline
          disabled={busy}
          onClick={async () => {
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
              toast.success("Saved to cash drawer!");
              setAmount("");
              setReason("");
            } catch (err) {
              toast.error(err instanceof Error ? err.message : "Could not save cash entry.");
            } finally {
              setBusy(false);
            }
          }}
        >
          Save
        </PrimaryButton>
      </ActionBar>
    </PageStage>
  );
}

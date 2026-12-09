import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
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

export const Route = createFileRoute("/_authenticated/_shell/daily-close")({
  component: DailyClosePage,
});

function DailyClosePage() {
  const { state, loading, openRegister, addCashTransaction, closeDay, formatPhp } = useShopStore();
  const [tab, setTab] = useState<"close" | "start" | "cash">("close");
  const [countedCash, setCountedCash] = useState("");
  const [openingCashInput, setOpeningCashInput] = useState("");
  const [cashMoveType, setCashMoveType] = useState<"in" | "out">("out");
  const [cashMoveAmt, setCashMoveAmt] = useState("");
  const [cashMoveReason, setCashMoveReason] = useState("");
  const [busy, setBusy] = useState(false);

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Close the day" backTo="/tax" />
        <ShopLoadingState />
      </PageStage>
    );
  }

  const todayStr = new Date().toISOString().slice(0, 10);
  const todaysSalesList = state.sales.filter(
    (s) => s.status !== "Refunded" && s.createdAt.slice(0, 10) === todayStr,
  );
  const liveSales = todaysSalesList.reduce((s, r) => s + r.total, 0);
  const cashSales = todaysSalesList
    .filter((s) => s.method === "Cash")
    .reduce((s, r) => s + r.total, 0);

  const expectedCash = Math.max(
    0,
    state.openingCash + cashSales + state.cashAddedToday - state.cashRemovedToday,
  );
  const counted = countedCash === "" ? expectedCash : Number(countedCash) || 0;
  const diff = counted - expectedCash;

  return (
    <PageStage size="balanced">
      <BackHeader
        title={
          tab === "close" ? "Close the day" : tab === "start" ? "Start your day" : "Cash in or out"
        }
        backTo="/tax"
      />

      {/* Segmented Switcher */}
      <div className="grid max-w-xl grid-cols-3 rounded-2xl bg-card p-1.5 shadow-sm ring-1 ring-border">
        {[
          { id: "close" as const, label: "Close day" },
          { id: "start" as const, label: "Start day" },
          { id: "cash" as const, label: "Cash in/out" },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={cn(
              "h-10 rounded-xl text-xs font-semibold sm:text-sm",
              tab === t.id
                ? "bg-pill-active text-pill-active-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "close" && (
        <div className="grid gap-5 md:grid-cols-2 md:items-start">
          <div className="shop-navy-card space-y-4 p-6">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-xs text-white/75">Today&apos;s sales</p>
                <p className="mt-1 font-display text-3xl font-extrabold tabular-nums">
                  {formatPhp(liveSales)}
                </p>
              </div>
              <StatusPill tone={state.cashDrawerOpen ? "amber" : "green"}>
                {state.cashDrawerOpen ? "Drawer open" : "Ready"}
              </StatusPill>
            </div>
            <div className="grid grid-cols-2 gap-3 border-t border-white/15 pt-4 text-xs">
              <div>
                <p className="text-white/70">Started drawer with</p>
                <p className="mt-0.5 font-display text-base font-bold tabular-nums">
                  {formatPhp(state.openingCash)}
                </p>
              </div>
              <div>
                <p className="text-white/70">Expected cash now</p>
                <p className="mt-0.5 font-display text-base font-bold tabular-nums text-[#E0A32E]">
                  {formatPhp(expectedCash)}
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <GroupCard className="space-y-3 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-sm font-semibold text-foreground">
                  Count the cash in your drawer
                </label>
                <StatusPill tone={diff === 0 ? "green" : diff < 0 ? "red" : "blue"}>
                  {diff === 0
                    ? "Exact match"
                    : diff < 0
                      ? `${formatPhp(Math.abs(diff))} short`
                      : `+${formatPhp(diff)} over`}
                </StatusPill>
              </div>
              <input
                type="number"
                min={0}
                step="any"
                value={countedCash}
                onChange={(e) => setCountedCash(e.target.value)}
                placeholder={String(expectedCash)}
                className="h-13 w-full rounded-2xl border border-border bg-input-bg px-4 font-display text-2xl font-bold tabular-nums text-foreground"
              />
            </GroupCard>

            <ActionBar>
              <PrimaryButton
                inline
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await closeDay(counted, "End of day close");
                    toast.success("Day closed! Z-reading saved.");
                    setCountedCash("");
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Could not close day.");
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Close the day
              </PrimaryButton>
            </ActionBar>
          </div>
        </div>
      )}

      {tab === "start" && (
        <div className="max-w-lg space-y-4">
          <GroupCard className="space-y-4 p-5">
            <label className="text-sm font-semibold text-foreground">
              How much cash is in the drawer to start?
            </label>
            <input
              type="number"
              min={0}
              step="any"
              value={openingCashInput}
              onChange={(e) => setOpeningCashInput(e.target.value)}
              placeholder={String(state.openingCash || 0)}
              className="h-13 w-full rounded-2xl border border-border bg-input-bg px-4 font-display text-2xl font-bold tabular-nums text-foreground"
            />
            <div className="flex flex-wrap gap-2">
              {[1000, 2500, 5000].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setOpeningCashInput(String(v))}
                  className="h-10 rounded-full bg-muted px-4 text-sm font-semibold text-foreground ring-1 ring-border hover:bg-secondary"
                >
                  {formatPhp(v)}
                </button>
              ))}
            </div>
          </GroupCard>
          <ActionBar>
            <PrimaryButton
              inline
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await openRegister(Math.max(0, Number(openingCashInput) || 0));
                  toast.success("Shift opened!");
                  setOpeningCashInput("");
                  setTab("close");
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Could not open register.");
                } finally {
                  setBusy(false);
                }
              }}
            >
              Open shift
            </PrimaryButton>
          </ActionBar>
        </div>
      )}

      {tab === "cash" && (
        <div className="max-w-lg space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setCashMoveType("in")}
              className={cn(
                "flex h-14 items-center justify-center gap-2 rounded-2xl text-sm font-semibold",
                cashMoveType === "in"
                  ? "bg-emerald-600 text-white"
                  : "bg-card text-muted-foreground ring-1 ring-border hover:text-foreground",
              )}
            >
              <ArrowDownLeft className="size-4" /> Cash in
            </button>
            <button
              type="button"
              onClick={() => setCashMoveType("out")}
              className={cn(
                "flex h-14 items-center justify-center gap-2 rounded-2xl text-sm font-semibold",
                cashMoveType === "out"
                  ? "bg-destructive text-white"
                  : "bg-card text-muted-foreground ring-1 ring-border hover:text-foreground",
              )}
            >
              <ArrowUpRight className="size-4" /> Cash out
            </button>
          </div>

          <GroupCard className="space-y-4 p-5">
            <div>
              <label className="text-xs font-semibold text-muted-foreground">Amount (₱)</label>
              <input
                type="number"
                min={1}
                step="any"
                value={cashMoveAmt}
                onChange={(e) => setCashMoveAmt(e.target.value)}
                placeholder="0"
                className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 font-display text-xl font-bold tabular-nums text-foreground"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-muted-foreground">Reason</label>
              <input
                value={cashMoveReason}
                onChange={(e) => setCashMoveReason(e.target.value)}
                placeholder="Supplies, petty cash, or deposit"
                className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-sm text-foreground"
              />
            </div>
          </GroupCard>

          <ActionBar>
            <PrimaryButton
              inline
              disabled={busy}
              onClick={async () => {
                const amt = Number(cashMoveAmt);
                if (!Number.isFinite(amt) || amt <= 0) {
                  toast.error("Enter an amount greater than 0.");
                  return;
                }
                setBusy(true);
                try {
                  await addCashTransaction(
                    cashMoveType === "in" ? "cash_in" : "cash_out",
                    amt,
                    cashMoveReason.trim() ||
                      (cashMoveType === "in" ? "Cash added" : "Cash removed"),
                  );
                  toast.success("Cash entry saved!");
                  setCashMoveAmt("");
                  setCashMoveReason("");
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Could not save cash entry.");
                } finally {
                  setBusy(false);
                }
              }}
            >
              Save cash entry
            </PrimaryButton>
          </ActionBar>
        </div>
      )}
    </PageStage>
  );
}

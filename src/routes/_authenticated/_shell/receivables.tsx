import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { X } from "lucide-react";
import { toast } from "sonner";

import {
  BackHeader,
  FilterPills,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  PrimaryButton,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { useShopStore, type ShopCustomer } from "@/lib/shop-store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/receivables")({
  component: OwedToYouPage,
});

export function OwedToYouPage() {
  const { state, loading, collectCustomerBalance, formatPhp } = useShopStore();
  const [bucket, setBucket] = useState<"all" | "1-30" | "30+">("all");
  const [collectingFor, setCollectingFor] = useState<ShopCustomer | null>(null);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<"Cash" | "GCash" | "Bank">("Cash");
  const [saving, setSaving] = useState(false);

  if (loading) {
    return <ShopLoadingState label="Loading receivables..." />;
  }

  const owing = state.customers.filter((c) => c.balanceOwed > 0);
  const totalOwed = owing.reduce((s, c) => s + c.balanceOwed, 0);

  const filtered = owing.filter((c) => {
    if (bucket === "1-30") return c.daysOverdue <= 30;
    if (bucket === "30+") return c.daysOverdue > 30;
    return true;
  });

  async function confirmCollect(e: React.FormEvent) {
    e.preventDefault();
    if (!collectingFor) return;
    const val = Number(amount) || collectingFor.balanceOwed;
    setSaving(true);
    try {
      await collectCustomerBalance(collectingFor.id, val);
      toast.success(`Collected ${formatPhp(val)} from ${collectingFor.name} (${method})`);
      setCollectingFor(null);
      setAmount("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not record payment.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Owed to you"
        subtitle="Tap a customer when they pay back their balance."
        backTo="/money"
      />

      <div className="grid gap-5 md:grid-cols-[0.82fr_1.18fr] md:items-start">
        <div className="min-w-0 space-y-4">
          <div className="shop-navy-card p-5">
            <p className="text-xs text-white/70">Total waiting to collect</p>
            <p className="shop-hero-fluid mt-1 font-display font-extrabold tabular-nums">
              {formatPhp(totalOwed)}
            </p>
            <p className="mt-1 text-xs text-[#E0A32E]">From {owing.length} customers</p>
          </div>

          <FilterPills
            value={bucket}
            onChange={setBucket}
            options={[
              { id: "all", label: `All ${owing.length}` },
              { id: "1-30", label: "1 to 30 days late" },
              { id: "30+", label: "Over 30 days late" },
            ]}
          />
        </div>

        <GroupCard>
          {filtered.length === 0 ? (
            <div className="p-8 text-center">
              <p className="font-display text-lg font-bold text-foreground">Nobody owes anything</p>
              <p className="mt-1 text-sm text-muted-foreground">All customer tabs are paid up.</p>
            </div>
          ) : (
            filtered.map((cust) => (
              <ListRow
                key={cust.id}
                onClick={() => {
                  setCollectingFor(cust);
                  setAmount(String(cust.balanceOwed));
                }}
                leading={
                  <IconTile tone={cust.daysOverdue > 30 ? "red" : "amber"} rounded="full">
                    {cust.name
                      .split(" ")
                      .slice(0, 2)
                      .map((w) => w[0])
                      .join("")
                      .toUpperCase()}
                  </IconTile>
                }
                title={cust.name}
                subtitle={`${cust.daysOverdue} days ago · Last visit ${cust.lastVisit}`}
                trailing={
                  <StatusPill tone={cust.daysOverdue > 30 ? "red" : "amber"}>
                    {formatPhp(cust.balanceOwed)} · Collect
                  </StatusPill>
                }
                showChevron
              />
            ))
          )}
        </GroupCard>
      </div>

      {collectingFor && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-4 backdrop-blur-xs sm:items-center">
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-[28px] border border-border/80 bg-background p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-foreground">Get paid</h2>
              <button
                type="button"
                onClick={() => setCollectingFor(null)}
                className="grid size-10 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted"
              >
                <X className="size-5" />
              </button>
            </div>
            <form onSubmit={confirmCollect} className="space-y-4">
              <GroupCard className="space-y-3.5 p-4">
                <p className="text-sm font-bold text-foreground">
                  {collectingFor.name} owes {formatPhp(collectingFor.balanceOwed)}
                </p>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    Amount received ({state.currency})
                  </label>
                  <input
                    type="number"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="mt-1 h-12 w-full rounded-xl border border-border bg-input-bg px-3.5 font-display text-xl font-bold tabular-nums text-foreground"
                  />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(["Cash", "GCash", "Bank"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMethod(m)}
                      className={cn(
                        "h-10 rounded-xl text-xs font-semibold",
                        method === m
                          ? "bg-pill-active text-pill-active-foreground"
                          : "bg-muted text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </GroupCard>
              <PrimaryButton type="submit" disabled={saving}>
                {saving ? "Saving..." : "Mark as paid"}
              </PrimaryButton>
            </form>
          </div>
        </div>
      )}
    </PageStage>
  );
}

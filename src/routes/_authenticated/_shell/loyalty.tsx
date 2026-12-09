import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Gift, Plus, Settings2, Star } from "lucide-react";
import { toast } from "sonner";

import {
  ActionBar,
  BackHeader,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  PrimaryButton,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import {
  DEFAULT_LOYALTY_CONFIG,
  RETAIL_TABLES,
  appendLoyaltyEntry,
  fetchRetailModules,
  getCustomerPointsMap,
  saveLoyaltyConfig,
  type LoyaltyProgramConfig,
} from "@/lib/retail-modules";
import { useShopStore } from "@/lib/shop-store";

export const Route = createFileRoute("/_authenticated/_shell/loyalty")({
  component: LoyaltyPage,
});

function LoyaltyPage() {
  const queryClient = useQueryClient();
  const { state, loading } = useShopStore();
  const [view, setView] = useState<"overview" | "setup" | "customer">("overview");
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [adjustPoints, setAdjustPoints] = useState("10");
  const [adjustNote, setAdjustNote] = useState("");
  const [saving, setSaving] = useState(false);

  const retailQuery = useQuery({
    queryKey: ["retail-modules", state.businessId],
    enabled: !!state.businessId,
    queryFn: () => fetchRetailModules(state.businessId!),
  });

  const [draftConfig, setDraftConfig] = useState<LoyaltyProgramConfig | null>(null);

  if (loading || retailQuery.isLoading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Customer rewards" backTo="/more" />
        <ShopLoadingState label="Loading loyalty points..." />
      </PageStage>
    );
  }

  const snap = retailQuery.data;
  const config = draftConfig ?? snap?.loyaltyConfig ?? DEFAULT_LOYALTY_CONFIG;
  const ledger = snap?.loyaltyLedger ?? [];
  const pointsMap = getCustomerPointsMap(ledger);
  const needsMigration =
    snap?.missingTables.includes(RETAIL_TABLES.loyaltyPrograms) ||
    snap?.missingTables.includes(RETAIL_TABLES.loyaltyLedger);

  const selectedCustomer = state.customers.find((c) => c.id === selectedCustomerId) ?? null;

  if (view === "customer" && selectedCustomer) {
    const pts = Math.max(0, pointsMap.get(selectedCustomer.id) ?? 0);
    const pct = Math.min(100, Math.round((pts / Math.max(1, config.rewardThreshold)) * 100));
    const remaining = Math.max(0, config.rewardThreshold - pts);
    const customerHistory = ledger.filter((e) => e.customerId === selectedCustomer.id);

    return (
      <PageStage size="narrow">
        <BackHeader
          title="Points"
          subtitle={selectedCustomer.name}
          onBack={() => setView("overview")}
        />

        <div className="shop-navy-card space-y-3 p-6">
          <p className="text-xs font-semibold text-white/80">{selectedCustomer.name} has</p>
          <p className="font-display text-4xl font-extrabold tabular-nums text-white">
            {pts.toLocaleString()} points
          </p>
          <p className="text-sm text-white/90">
            Worth ₱{Math.round(pts * config.redeemPesoPerPoint).toLocaleString()} off
          </p>
          <div className="h-2 w-full overflow-hidden rounded-full bg-white/20">
            <div className="h-full rounded-full bg-[#E3B055]" style={{ width: `${pct}%` }} />
          </div>
          <p className="text-xs text-white/80">
            {remaining === 0
              ? `Ready for ${config.rewardDescription}!`
              : `${remaining} more points for ${config.rewardDescription}`}
          </p>
        </div>

        <GroupCard className="space-y-3 p-5">
          <p className="text-sm font-extrabold text-foreground">Add or adjust points</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              type="number"
              value={adjustPoints}
              onChange={(e) => setAdjustPoints(e.target.value)}
              placeholder="Points (e.g. 20 or -50)"
              className="h-12 rounded-[14px] border border-border bg-input-bg px-4 text-sm font-bold tabular-nums text-foreground"
            />
            <input
              value={adjustNote}
              onChange={(e) => setAdjustNote(e.target.value)}
              placeholder="Reason (bonus, order, redeemed)"
              className="h-12 rounded-[14px] border border-border bg-input-bg px-4 text-sm font-semibold text-foreground"
            />
          </div>
          <PrimaryButton
            inline
            disabled={saving}
            onClick={async () => {
              if (!state.businessId) return;
              const delta = Math.round(Number(adjustPoints) || 0);
              if (delta === 0) {
                toast.error("Enter non-zero points.");
                return;
              }
              setSaving(true);
              try {
                await appendLoyaltyEntry(state.businessId, {
                  customerId: selectedCustomer.id,
                  customerName: selectedCustomer.name,
                  points: delta,
                  note: adjustNote.trim() || (delta > 0 ? "Points added" : "Points redeemed"),
                  userId: state.userId,
                });
                await queryClient.invalidateQueries({
                  queryKey: ["retail-modules", state.businessId],
                });
                toast.success(`Updated ${selectedCustomer.name}'s points!`);
                setAdjustNote("");
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Could not update points.");
              } finally {
                setSaving(false);
              }
            }}
          >
            <Plus className="size-4" />
            Save points entry
          </PrimaryButton>
        </GroupCard>

        <div className="space-y-2">
          <h2 className="font-display text-base font-extrabold text-foreground">History</h2>
          <GroupCard>
            {customerHistory.length === 0 ? (
              <div className="p-6 text-center text-sm text-muted-foreground">
                No points history yet for {selectedCustomer.name}.
              </div>
            ) : (
              customerHistory.map((h) => (
                <ListRow
                  key={h.id}
                  title={h.note || (h.points >= 0 ? "Points earned" : "Used on a sale")}
                  subtitle={new Date(h.createdAt).toLocaleDateString("en-PH", {
                    month: "short",
                    day: "numeric",
                  })}
                  trailing={
                    <span
                      className={
                        h.points >= 0
                          ? "font-display text-sm font-extrabold tabular-nums text-[#07684E] dark:text-[#5EE0B5]"
                          : "font-display text-sm font-extrabold tabular-nums text-[#C73440] dark:text-[#FF8089]"
                      }
                    >
                      {h.points >= 0 ? `+${h.points}` : h.points}
                    </span>
                  }
                />
              ))
            )}
          </GroupCard>
        </div>
      </PageStage>
    );
  }

  if (view === "setup") {
    return (
      <PageStage size="narrow">
        <BackHeader
          title="Customer rewards"
          subtitle="Give regular customers points they can use next time."
          onBack={() => setView("overview")}
        />

        <GroupCard className="space-y-4 p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-extrabold text-foreground">Rewards program</p>
              <p className="text-xs text-muted-foreground">
                Customers earn points automatically on sales
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDraftConfig({ ...config, enabled: !config.enabled })}
              className={`inline-flex h-10 items-center rounded-full px-4 text-xs font-extrabold transition ${
                config.enabled
                  ? "bg-[#DFF5EC] text-[#07684E] dark:bg-[#0F3A33] dark:text-[#5EE0B5]"
                  : "bg-muted text-muted-foreground"
              }`}
            >
              {config.enabled ? "Active" : "Paused"}
            </button>
          </div>

          <div>
            <label className="block text-xs font-extrabold text-muted-foreground">
              How do they earn? (₱ spent per 1 point)
            </label>
            <input
              type="number"
              min={1}
              value={config.earnPesoPerPoint}
              onChange={(e) =>
                setDraftConfig({
                  ...config,
                  earnPesoPerPoint: Math.max(1, Number(e.target.value) || 10),
                })
              }
              className="mt-1.5 h-12 w-full rounded-[14px] border border-border bg-input-bg px-4 text-sm font-bold tabular-nums text-foreground"
            />
          </div>

          <div>
            <label className="block text-xs font-extrabold text-muted-foreground">
              What is 1 point worth when redeeming? (₱)
            </label>
            <input
              type="number"
              min={0.5}
              step="0.5"
              value={config.redeemPesoPerPoint}
              onChange={(e) =>
                setDraftConfig({
                  ...config,
                  redeemPesoPerPoint: Math.max(0.5, Number(e.target.value) || 1),
                })
              }
              className="mt-1.5 h-12 w-full rounded-[14px] border border-border bg-input-bg px-4 text-sm font-bold tabular-nums text-foreground"
            />
          </div>

          <div>
            <label className="block text-xs font-extrabold text-muted-foreground">
              Points goal for a free reward
            </label>
            <input
              type="number"
              min={10}
              value={config.rewardThreshold}
              onChange={(e) =>
                setDraftConfig({
                  ...config,
                  rewardThreshold: Math.max(10, Number(e.target.value) || 300),
                })
              }
              className="mt-1.5 h-12 w-full rounded-[14px] border border-border bg-input-bg px-4 text-sm font-bold tabular-nums text-foreground"
            />
          </div>

          <div>
            <label className="block text-xs font-extrabold text-muted-foreground">
              Reward milestone label
            </label>
            <input
              value={config.rewardDescription}
              onChange={(e) => setDraftConfig({ ...config, rewardDescription: e.target.value })}
              className="mt-1.5 h-12 w-full rounded-[14px] border border-border bg-input-bg px-4 text-sm font-semibold text-foreground"
            />
          </div>
        </GroupCard>

        <ActionBar>
          <PrimaryButton
            inline
            disabled={saving}
            onClick={async () => {
              if (!state.businessId) return;
              setSaving(true);
              try {
                await saveLoyaltyConfig(state.businessId, config);
                await queryClient.invalidateQueries({
                  queryKey: ["retail-modules", state.businessId],
                });
                toast.success("Rewards settings saved!");
                setDraftConfig(null);
                setView("overview");
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Could not save settings.");
              } finally {
                setSaving(false);
              }
            }}
          >
            {saving ? "Saving..." : "Save"}
          </PrimaryButton>
        </ActionBar>
      </PageStage>
    );
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Customer rewards"
        subtitle={`Spend ₱${config.earnPesoPerPoint} = 1 point · 1 point = ₱${config.redeemPesoPerPoint} off`}
        backTo="/more"
        right={
          <button
            type="button"
            onClick={() => setView("setup")}
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-card px-4 text-xs font-bold text-foreground ring-1 ring-border hover:bg-muted/60"
          >
            <Settings2 className="size-3.5 text-primary" />
            Rules
          </button>
        }
      />

      {needsMigration && (
        <GroupCard className="p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-muted-foreground">
              Dedicated loyalty tables (`loyalty_programs`, `loyalty_ledger`) are pending database
              migration; rules and points are safely synced via your shop settings storage.
            </p>
            <StatusPill tone="amber">Settings sync</StatusPill>
          </div>
        </GroupCard>
      )}

      <div className="shop-navy-card flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6">
        <div className="space-y-1">
          <p className="text-xs font-semibold text-white/80">Program status</p>
          <p className="font-display text-2xl font-extrabold text-white">
            {config.enabled ? "Active rewards" : "Rewards paused"}
          </p>
          <p className="text-xs text-white/80">
            Free reward at {config.rewardThreshold} points ({config.rewardDescription})
          </p>
        </div>
        <PrimaryButton
          inline
          variant="white"
          onClick={() => setView("setup")}
          className="bg-white/15 text-white ring-0 hover:bg-white/25"
        >
          <Gift className="size-4" />
          Edit rules
        </PrimaryButton>
      </div>

      <div className="space-y-2.5">
        <h2 className="font-display text-base font-extrabold text-foreground">
          Customer point balances
        </h2>
        <GroupCard>
          {state.customers.length === 0 ? (
            <div className="p-7 text-center">
              <p className="font-display text-base font-extrabold text-foreground">
                No customers yet
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                Add customers under Customers so they can collect and spend reward points.
              </p>
            </div>
          ) : (
            state.customers.map((cust) => {
              const pts = Math.max(0, pointsMap.get(cust.id) ?? 0);
              return (
                <ListRow
                  key={cust.id}
                  onClick={() => {
                    setSelectedCustomerId(cust.id);
                    setView("customer");
                  }}
                  leading={
                    <IconTile tone="amber">
                      <Star className="size-5" />
                    </IconTile>
                  }
                  title={cust.name}
                  subtitle={cust.phone || `Last visit ${cust.lastVisit}`}
                  trailing={<StatusPill tone={pts > 0 ? "blue" : "slate"}>{pts} pts</StatusPill>}
                  showChevron
                />
              );
            })
          )}
        </GroupCard>
      </div>
    </PageStage>
  );
}

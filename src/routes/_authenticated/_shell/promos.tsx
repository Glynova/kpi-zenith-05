import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";

import {
  ActionBar,
  BackHeader,
  GroupCard,
  IconTile,
  InlineAddButton,
  ListRow,
  PageStage,
  PrimaryButton,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import {
  RETAIL_TABLES,
  createShopPromotion,
  fetchRetailModules,
  toggleShopPromotion,
  type ShopPromoRecord,
} from "@/lib/retail-modules";
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/promos")({
  component: PromosPage,
});

function PromosPage() {
  const queryClient = useQueryClient();
  const { state, loading, formatPhp } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const [view, setView] = useState<"list" | "new">("list");
  const [name, setName] = useState("");
  const [promoType, setPromoType] = useState<ShopPromoRecord["promoType"]>("percent");
  const [value, setValue] = useState("10");
  const [scope, setScope] = useState<ShopPromoRecord["scope"]>("all");
  const [scopeLabel, setScopeLabel] = useState("All items");
  const [schedule, setSchedule] = useState<ShopPromoRecord["schedule"]>("every_day");
  const [timeWindow, setTimeWindow] = useState("All day");
  const [saving, setSaving] = useState(false);

  const retailQuery = useQuery({
    queryKey: ["retail-modules", state.businessId],
    enabled: !!state.businessId,
    queryFn: () => fetchRetailModules(state.businessId!),
  });

  if (loading || retailQuery.isLoading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Promos" backTo="/more" />
        <ShopLoadingState label="Loading promos..." />
      </PageStage>
    );
  }

  const snap = retailQuery.data;
  const promos = snap?.promotions ?? [];
  const needsMigration = snap?.missingTables.includes(RETAIL_TABLES.shopPromotions);

  if (view === "new") {
    return (
      <PageStage size="narrow">
        <BackHeader title="New promo" onBack={() => setView("list")} />

        <GroupCard className="space-y-4 p-5">
          <div>
            <label
              htmlFor="promo-name"
              className="block text-xs font-extrabold text-muted-foreground"
            >
              Name
            </label>
            <input
              id="promo-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Happy hour, Weekend treat, Bundle deal..."
              className="mt-1.5 h-12 w-full rounded-[14px] border border-border bg-input-bg px-4 text-sm font-semibold text-foreground"
            />
          </div>

          <div>
            <span className="mb-2 block text-xs font-extrabold text-muted-foreground">
              What is the deal?
            </span>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: "percent", label: "Percent off" },
                  { id: "amount", label: "Peso off" },
                  { id: "bxgy", label: "Buy 2 get 1" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPromoType(opt.id)}
                  className={cn(
                    "inline-flex h-11 items-center rounded-[22px] px-4.5 text-sm font-bold transition",
                    promoType === opt.id
                      ? "bg-pill-active text-pill-active-foreground"
                      : "border border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {promoType !== "bxgy" && (
            <div>
              <label className="block text-xs font-extrabold text-muted-foreground">
                {promoType === "percent"
                  ? "How much off? (%)"
                  : `How much off? (${state.currency})`}
              </label>
              <input
                type="number"
                min={1}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                className="mt-1.5 h-12 w-full rounded-[14px] border border-border bg-input-bg px-4 text-base font-bold tabular-nums text-foreground"
              />
            </div>
          )}

          <div>
            <span className="mb-2 block text-xs font-extrabold text-muted-foreground">
              Which items?
            </span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setScope("all");
                  setScopeLabel("All items");
                }}
                className={cn(
                  "inline-flex h-11 items-center rounded-[22px] px-4.5 text-sm font-bold transition",
                  scope === "all"
                    ? "bg-pill-active text-pill-active-foreground"
                    : "border border-border bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                All items
              </button>
              {state.categories.slice(0, 4).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setScope("category");
                    setScopeLabel(c.name);
                  }}
                  className={cn(
                    "inline-flex h-11 items-center rounded-[22px] px-4.5 text-sm font-bold transition",
                    scope === "category" && scopeLabel === c.name
                      ? "bg-pill-active text-pill-active-foreground"
                      : "border border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {c.name}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="mb-2 block text-xs font-extrabold text-muted-foreground">When?</span>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: "every_day", label: "Every day" },
                  { id: "weekdays", label: "Weekdays" },
                  { id: "weekends", label: "Weekends" },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSchedule(s.id)}
                  className={cn(
                    "inline-flex h-11 items-center rounded-[22px] px-4.5 text-sm font-bold transition",
                    schedule === s.id
                      ? "bg-pill-active text-pill-active-foreground"
                      : "border border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-extrabold text-muted-foreground">Time note</label>
            <input
              value={timeWindow}
              onChange={(e) => setTimeWindow(e.target.value)}
              placeholder="e.g. 3:00 PM to 5:00 PM or All day"
              className="mt-1.5 h-12 w-full rounded-[14px] border border-border bg-input-bg px-4 text-sm font-semibold text-foreground"
            />
          </div>
        </GroupCard>

        <ActionBar>
          <PrimaryButton
            inline
            disabled={saving || isReadOnly}
            title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            onClick={async () => {
              if (isReadOnly) {
                toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
                return;
              }
              if (!state.businessId) return;
              if (!name.trim()) {
                toast.error("Enter a promo name.");
                return;
              }
              setSaving(true);
              try {
                await createShopPromotion(state.businessId, {
                  name: name.trim(),
                  promoType,
                  value: promoType === "bxgy" ? 1 : Math.max(1, Number(value) || 10),
                  scope,
                  scopeLabel,
                  schedule,
                  timeWindow: timeWindow.trim() || "All day",
                  active: true,
                  userId: state.userId,
                });
                await queryClient.invalidateQueries({
                  queryKey: ["retail-modules", state.businessId],
                });
                toast.success(`Saved promo "${name.trim()}"`);
                setName("");
                setView("list");
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Could not save promo.");
              } finally {
                setSaving(false);
              }
            }}
          >
            {saving ? "Saving..." : "Save promo"}
          </PrimaryButton>
        </ActionBar>
      </PageStage>
    );
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Promos"
        backTo="/more"
        right={
          <InlineAddButton
            label="New promo"
            disabled={isReadOnly}
            title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            onClick={() => setView("new")}
          />
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="create or toggle promos" />

      {needsMigration && (
        <GroupCard className="p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-muted-foreground">
              Active promos are synced via shop settings storage.
            </span>
            <StatusPill tone="amber">Settings sync</StatusPill>
          </div>
        </GroupCard>
      )}

      <GroupCard>
        {promos.length === 0 ? (
          <div className="p-7 text-center">
            <h3 className="font-display text-base font-extrabold text-foreground">No promos yet</h3>
          </div>
        ) : (
          promos.map((p) => (
            <ListRow
              key={p.id}
              disabled={isReadOnly}
              onClick={
                isReadOnly
                  ? undefined
                  : async () => {
                      if (!state.businessId) return;
                      try {
                        await toggleShopPromotion(state.businessId, p.id, !p.active);
                        await queryClient.invalidateQueries({
                          queryKey: ["retail-modules", state.businessId],
                        });
                        toast.success(p.active ? `Paused ${p.name}` : `Activated ${p.name}`);
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : "Could not update promo.");
                      }
                    }
              }
              leading={
                <IconTile tone={p.active ? "blue" : "slate"}>
                  <Sparkles className="size-5" />
                </IconTile>
              }
              title={p.name}
              subtitle={`${
                p.promoType === "percent"
                  ? `${p.value}% off`
                  : p.promoType === "amount"
                    ? `${formatPhp(p.value)} off`
                    : "Buy 2 get 1"
              } · ${p.scopeLabel} · ${p.timeWindow || p.schedule.replace("_", " ")}`}
              trailing={
                <StatusPill tone={p.active ? "green" : "slate"}>
                  {p.active ? "Running" : "Off"}
                </StatusPill>
              }
            />
          ))
        )}
      </GroupCard>
    </PageStage>
  );
}

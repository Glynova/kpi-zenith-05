import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, CreditCard } from "lucide-react";
import { toast } from "sonner";

import {
  ActionBar,
  BackHeader,
  FilterPills,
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
  fetchRetailModules,
  issueGiftCard,
  type GiftCardRecord,
} from "@/lib/retail-modules";
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/gift-cards")({
  component: GiftCardsPage,
});

const AMOUNTS = [200, 500, 1000] as const;

function GiftCardsPage() {
  const queryClient = useQueryClient();
  const { state, loading, formatPhp } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const [view, setView] = useState<"list" | "new">("list");
  const [filter, setFilter] = useState<"all" | "active" | "used">("all");
  const [amountMode, setAmountMode] = useState<number | "other">(500);
  const [customAmount, setCustomAmount] = useState("500");
  const [recipient, setRecipient] = useState("");
  const [method, setMethod] = useState<"Cash" | "GCash" | "Card">("Cash");
  const [saving, setSaving] = useState(false);

  const retailQuery = useQuery({
    queryKey: ["retail-modules", state.businessId],
    enabled: !!state.businessId,
    queryFn: () => fetchRetailModules(state.businessId!),
  });

  if (loading || retailQuery.isLoading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Gift cards" backTo="/more" />
        <ShopLoadingState label="Loading gift cards..." />
      </PageStage>
    );
  }

  const snap = retailQuery.data;
  const cards: GiftCardRecord[] = snap?.giftCards ?? [];
  const activeCount = cards.filter((c) => c.status === "active").length;
  const usedCount = cards.filter((c) => c.status === "used").length;
  const activeBalance = cards
    .filter((c) => c.status === "active")
    .reduce((s, c) => s + c.remainingBalance, 0);

  const visible = cards.filter((c) => {
    if (filter === "active") return c.status === "active";
    if (filter === "used") return c.status === "used";
    return true;
  });

  const needsMigration = snap?.missingTables.includes(RETAIL_TABLES.giftCards);
  const finalAmount = Math.max(0, Number(customAmount) || 0);

  if (view === "new") {
    return (
      <PageStage size="narrow">
        <BackHeader title="Sell a gift card" onBack={() => setView("list")} />

        <GroupCard className="space-y-4 p-5">
          <div>
            <span className="mb-2 block text-sm font-extrabold text-foreground">
              How much is on the card?
            </span>
            <div className="flex flex-wrap gap-2">
              {AMOUNTS.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => {
                    setAmountMode(amt);
                    setCustomAmount(String(amt));
                  }}
                  className={cn(
                    "inline-flex h-11 items-center rounded-[22px] px-4.5 text-sm font-bold transition",
                    amountMode === amt
                      ? "bg-pill-active text-pill-active-foreground"
                      : "border border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {formatPhp(amt)}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setAmountMode("other")}
                className={cn(
                  "inline-flex h-11 items-center rounded-[22px] px-4.5 text-sm font-bold transition",
                  amountMode === "other"
                    ? "bg-pill-active text-pill-active-foreground"
                    : "border border-border bg-card text-muted-foreground hover:text-foreground",
                )}
              >
                Other
              </button>
            </div>
          </div>

          {amountMode === "other" && (
            <div>
              <label className="block text-xs font-extrabold text-muted-foreground">
                Card amount ({state.currency})
              </label>
              <input
                type="number"
                min={1}
                value={customAmount}
                onChange={(e) => setCustomAmount(e.target.value)}
                className="mt-1.5 h-12 w-full rounded-[14px] border border-border bg-input-bg px-4 text-base font-bold tabular-nums text-foreground"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="gift-recipient"
              className="block text-xs font-extrabold text-muted-foreground"
            >
              Who is it for? (optional)
            </label>
            <input
              id="gift-recipient"
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              placeholder="Recipient name"
              className="mt-1.5 h-12 w-full rounded-[14px] border border-border bg-input-bg px-4 text-sm font-semibold text-foreground"
            />
          </div>

          <div>
            <span className="mb-2 block text-xs font-extrabold text-muted-foreground">
              How is the customer paying?
            </span>
            <div className="flex flex-wrap gap-2">
              {(["Cash", "GCash", "Card"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMethod(m)}
                  className={cn(
                    "inline-flex h-11 items-center rounded-[22px] px-4.5 text-sm font-bold transition",
                    method === m
                      ? "bg-pill-active text-pill-active-foreground"
                      : "border border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
        </GroupCard>

        <ActionBar>
          <PrimaryButton
            inline
            disabled={saving || finalAmount <= 0 || isReadOnly}
            title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            onClick={async () => {
              if (isReadOnly) {
                toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
                return;
              }
              if (!state.businessId) return;
              setSaving(true);
              try {
                const issued = await issueGiftCard(state.businessId, {
                  amount: finalAmount,
                  recipientName: recipient,
                  paymentMethod: method,
                  userId: state.userId,
                });
                await queryClient.invalidateQueries({
                  queryKey: ["retail-modules", state.businessId],
                });
                toast.success(`Issued gift card ${issued.code} (${formatPhp(finalAmount)})`);
                setRecipient("");
                setView("list");
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Could not create gift card.");
              } finally {
                setSaving(false);
              }
            }}
          >
            {saving ? "Issuing..." : `Sell gift card ${formatPhp(finalAmount)}`}
          </PrimaryButton>
        </ActionBar>
      </PageStage>
    );
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Gift cards"
        subtitle={`${activeCount} active · ${formatPhp(activeBalance)} open balance`}
        backTo="/more"
        right={
          <InlineAddButton
            label="Sell card"
            disabled={isReadOnly}
            title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            onClick={() => setView("new")}
          />
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="sell gift cards" />

      {needsMigration && (
        <GroupCard className="p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-muted-foreground">
              Issued cards are synced via shop settings storage.
            </span>
            <StatusPill tone="amber">Settings sync</StatusPill>
          </div>
        </GroupCard>
      )}

      <FilterPills
        value={filter}
        onChange={setFilter}
        options={[
          { id: "all", label: `All ${cards.length}` },
          { id: "active", label: `Active ${activeCount}` },
          { id: "used", label: `Used ${usedCount}` },
        ]}
      />

      <GroupCard>
        {visible.length === 0 ? (
          <div className="p-7 text-center">
            <h3 className="font-display text-base font-extrabold text-foreground">
              No gift cards yet
            </h3>
          </div>
        ) : (
          visible.map((card) => (
            <ListRow
              key={card.id}
              onClick={() => {
                navigator.clipboard?.writeText(card.code);
                toast.success(`Copied ${card.code}`);
              }}
              leading={
                <IconTile tone={card.status === "active" ? "green" : "slate"}>
                  <CreditCard className="size-5" />
                </IconTile>
              }
              title={`Card ${card.code}`}
              subtitle={`${card.recipientName || "Walk-in guest"} · Loaded ${formatPhp(card.initialBalance)}`}
              trailing={
                <div className="flex items-center gap-2">
                  <StatusPill tone={card.status === "active" ? "green" : "slate"}>
                    {card.status === "active" ? `${formatPhp(card.remainingBalance)} left` : "Used"}
                  </StatusPill>
                  <Copy className="size-4 text-muted-foreground" />
                </div>
              }
            />
          ))
        )}
      </GroupCard>
    </PageStage>
  );
}

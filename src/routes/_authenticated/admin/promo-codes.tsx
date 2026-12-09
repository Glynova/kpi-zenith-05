import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ticket, X } from "lucide-react";
import { toast } from "sonner";
import {
  BackHeader,
  FabPill,
  GroupCard,
  IconTile,
  InlineAddButton,
  ListRow,
  PageStage,
  PrimaryButton,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { PortalErrorState, PortalGuidanceCard } from "@/components/portal-states";
import {
  adminPromoCodes,
  setPromoCodeActive,
  upsertPromoCode,
} from "@/lib/platform-admin.functions";

export const Route = createFileRoute("/_authenticated/admin/promo-codes")({
  component: AdminPromoCodesPage,
});

function AdminPromoCodesPage() {
  const queryClient = useQueryClient();
  const [openAdd, setOpenAdd] = useState(false);
  const [newCode, setNewCode] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [discountType, setDiscountType] = useState<"percentage" | "fixed">("percentage");
  const [discountValue, setDiscountValue] = useState("");
  const [duration, setDuration] = useState<
    "first_payment" | "forever" | "12_months" | "6_months" | "3_months"
  >("first_payment");
  const [saving, setSaving] = useState(false);

  const query = useQuery({
    queryKey: ["admin", "promo-codes"],
    queryFn: () => adminPromoCodes(),
  });

  if (query.isLoading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Promo codes" backTo="/admin" />
        <ShopLoadingState label="Loading promo codes..." />
      </PageStage>
    );
  }

  if (query.isError) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Promo codes" backTo="/admin" />
        <PortalErrorState error={query.error} />
      </PageStage>
    );
  }

  const codes = (query.data?.codes ?? []) as Array<{
    id: string;
    code: string;
    description?: string | null;
    discount_type: "percentage" | "fixed";
    discount_value: number;
    active: boolean;
  }>;
  const redemptions = (query.data?.redemptions ?? []) as Array<{ promo_code_id: string }>;
  const usesByPromo = new Map<string, number>();
  for (const r of redemptions) {
    usesByPromo.set(r.promo_code_id, (usesByPromo.get(r.promo_code_id) ?? 0) + 1);
  }

  async function handleSaveCode(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newCode.trim().toUpperCase();
    const val = Number(discountValue);
    if (trimmed.length < 3) {
      toast.error("Promo code must be at least 3 characters.");
      return;
    }
    if (!Number.isFinite(val) || val <= 0) {
      toast.error("Enter a valid discount amount.");
      return;
    }
    setSaving(true);
    try {
      await upsertPromoCode({
        data: {
          code: trimmed,
          description: newDesc.trim() || undefined,
          discountType,
          discountValue: val,
          duration,
          applicablePlans: ["pro", "business"],
          active: true,
        },
      });
      await queryClient.invalidateQueries({ queryKey: ["admin"] });
      toast.success(`Saved promo code ${trimmed}`);
      setNewCode("");
      setNewDesc("");
      setDiscountValue("");
      setOpenAdd(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save promo code.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Promo codes"
        subtitle={`${codes.length} configured code${codes.length === 1 ? "" : "s"}`}
        backTo="/admin"
        right={<InlineAddButton label="New promo" onClick={() => setOpenAdd(true)} />}
      />

      {codes.length === 0 ? (
        <PortalGuidanceCard
          icon={Ticket}
          title="No promo codes created yet"
          description="Create percentage or fixed subscription discounts for partner campaigns and launches."
          actionLabel="Create first promo"
          onAction={() => setOpenAdd(true)}
        />
      ) : (
        <GroupCard>
          {codes.map((c) => {
            const uses = usesByPromo.get(c.id) ?? 0;
            const summary =
              c.discount_type === "percentage"
                ? `${c.discount_value}% off`
                : `₱${Number(c.discount_value).toLocaleString("en-PH")} off`;
            return (
              <ListRow
                key={c.id}
                onClick={async () => {
                  try {
                    await setPromoCodeActive({ data: { id: c.id, active: !c.active } });
                    await queryClient.invalidateQueries({ queryKey: ["admin"] });
                    toast.success(`${c.code} ${c.active ? "paused" : "activated"}`);
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Could not update code.");
                  }
                }}
                leading={
                  <IconTile tone="blue">
                    <Ticket className="size-5" />
                  </IconTile>
                }
                title={c.code}
                subtitle={`${c.description || summary} · ${uses} redemption${uses === 1 ? "" : "s"}`}
                trailing={
                  <StatusPill tone={c.active ? "green" : "slate"}>
                    {c.active ? "Active" : "Paused"}
                  </StatusPill>
                }
              />
            );
          })}
        </GroupCard>
      )}

      <FabPill label="New promo" onClick={() => setOpenAdd(true)} />

      {openAdd && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-3 backdrop-blur-xs sm:items-center">
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-[28px] border border-border/80 bg-background p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-foreground">New promo code</h2>
              <button
                type="button"
                onClick={() => setOpenAdd(false)}
                className="grid size-10 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border"
              >
                <X className="size-5" />
              </button>
            </div>
            <form onSubmit={handleSaveCode} className="space-y-4">
              <GroupCard className="space-y-3 p-4">
                <input
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value)}
                  placeholder="Promo code"
                  className="h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm font-bold uppercase text-foreground"
                />
                <input
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Description (optional)"
                  className="h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                />
                <div className="grid grid-cols-2 gap-2.5">
                  <select
                    value={discountType}
                    onChange={(e) => setDiscountType(e.target.value as "percentage" | "fixed")}
                    className="h-11 rounded-xl border border-border bg-input-bg px-3 text-sm font-semibold text-foreground"
                  >
                    <option value="percentage">Percentage (%)</option>
                    <option value="fixed">Fixed amount (₱)</option>
                  </select>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    value={discountValue}
                    onChange={(e) => setDiscountValue(e.target.value)}
                    placeholder={discountType === "percentage" ? "Percent" : "Amount"}
                    className="h-11 rounded-xl border border-border bg-input-bg px-3.5 text-sm font-bold tabular-nums text-foreground"
                  />
                </div>
                <select
                  value={duration}
                  onChange={(e) => setDuration(e.target.value as typeof duration)}
                  className="h-11 w-full rounded-xl border border-border bg-input-bg px-3 text-sm font-semibold text-foreground"
                >
                  <option value="first_payment">First payment only</option>
                  <option value="3_months">First 3 months</option>
                  <option value="6_months">First 6 months</option>
                  <option value="12_months">First 12 months</option>
                  <option value="forever">Forever</option>
                </select>
              </GroupCard>
              <PrimaryButton type="submit" disabled={saving}>
                {saving ? "Saving..." : "Save code"}
              </PrimaryButton>
            </form>
          </div>
        </div>
      )}
    </PageStage>
  );
}

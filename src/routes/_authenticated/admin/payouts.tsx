import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Banknote, Lock } from "lucide-react";
import { toast } from "sonner";
import {
  BackHeader,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { PortalErrorState, PortalGuidanceCard } from "@/components/portal-states";
import {
  adminAffiliates,
  createAffiliatePayout,
  updateAffiliatePayout,
} from "@/lib/platform-admin.functions";
import { useAdminSession } from "@/lib/use-admin-session";

export const Route = createFileRoute("/_authenticated/admin/payouts")({
  component: AdminPayoutsPage,
});

function AdminPayoutsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { capabilities } = useAdminSession();
  const canManagePayouts = capabilities.canManagePayouts;
  const [busyId, setBusyId] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ["admin", "affiliates"],
    queryFn: () => adminAffiliates(),
  });

  if (query.isLoading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Partner payouts" backTo="/admin" />
        <ShopLoadingState label="Loading partner payouts..." />
      </PageStage>
    );
  }

  if (query.isError) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Partner payouts" backTo="/admin" />
        <PortalErrorState error={query.error} />
      </PageStage>
    );
  }

  const partners = (query.data?.partners ?? []) as Array<{
    id: string;
    display_name: string;
    payout_method?: string | null;
    payout_balance: number;
  }>;
  const payouts = (query.data?.payouts ?? []) as Array<{
    id: string;
    partner_id: string;
    amount: number;
    status: string;
    method?: string | null;
    reference?: string | null;
    created_at: string;
  }>;

  const partnerMap = new Map(partners.map((p) => [p.id, p]));
  const unpaidPartners = partners.filter((p) => p.payout_balance > 0);

  async function handleCreateBatch(partnerId: string, name: string) {
    setBusyId(partnerId);
    try {
      const res = await createAffiliatePayout({ data: { partnerId } });
      await queryClient.invalidateQueries({ queryKey: ["admin"] });
      toast.success(
        `Created ₱${Math.round(res.amount).toLocaleString("en-PH")} payout batch for ${name}`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create payout batch.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleMarkPaid(
    payoutId: string,
    partnerName: string,
    amount: number,
    method?: string | null,
  ) {
    setBusyId(payoutId);
    try {
      await updateAffiliatePayout({
        data: {
          payoutId,
          status: "paid",
          method: method || undefined,
        },
      });
      await queryClient.invalidateQueries({ queryKey: ["admin"] });
      toast.success(`Marked ₱${Math.round(amount).toLocaleString("en-PH")} paid to ${partnerName}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update payout.");
    } finally {
      setBusyId(null);
    }
  }

  const isEmpty = unpaidPartners.length === 0 && payouts.length === 0;

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Partner payouts"
        subtitle="Create commission batches and mark completed transfers."
        backTo="/admin"
      />

      {!canManagePayouts && (
        <div className="flex items-start gap-2.5 rounded-xl border border-border bg-card px-4 py-3 text-xs text-muted-foreground">
          <Lock className="mt-0.5 size-4 shrink-0 text-primary" />
          <span>
            Creating payout batches and settling partner transfers require{" "}
            <strong className="font-semibold text-foreground">Superadmin</strong> access.
          </span>
        </div>
      )}

      {isEmpty ? (
        <PortalGuidanceCard
          icon={Banknote}
          title="No partner payouts due yet"
          description="When referred businesses pay for subscriptions, partner commissions become eligible for payout batches here."
          actionLabel="View partners"
          onAction={() => navigate({ to: "/admin/affiliates" })}
        />
      ) : (
        <div className="space-y-5">
          {unpaidPartners.length > 0 && (
            <section className="space-y-2">
              <h2 className="px-1 text-xs font-bold uppercase tracking-[0.06em] text-muted-foreground">
                Ready for payout batch
              </h2>
              <GroupCard>
                {unpaidPartners.map((p) => (
                  <ListRow
                    key={p.id}
                    onClick={
                      canManagePayouts
                        ? () => {
                            if (!busyId) void handleCreateBatch(p.id, p.display_name);
                          }
                        : undefined
                    }
                    leading={
                      <IconTile tone="amber">
                        <Banknote className="size-5" />
                      </IconTile>
                    }
                    title={p.display_name}
                    subtitle={p.payout_method || "Payout method not set"}
                    trailing={
                      <StatusPill tone={canManagePayouts ? "amber" : "slate"}>
                        {busyId === p.id
                          ? "Creating..."
                          : canManagePayouts
                            ? `Create batch · ₱${Math.round(p.payout_balance).toLocaleString("en-PH")}`
                            : `Due · ₱${Math.round(p.payout_balance).toLocaleString("en-PH")}`}
                      </StatusPill>
                    }
                  />
                ))}
              </GroupCard>
            </section>
          )}

          {payouts.length > 0 && (
            <section className="space-y-2">
              <h2 className="px-1 text-xs font-bold uppercase tracking-[0.06em] text-muted-foreground">
                Payout batches
              </h2>
              <GroupCard>
                {payouts.map((p) => {
                  const partner = partnerMap.get(p.partner_id);
                  const partnerName = partner?.display_name ?? "Partner";
                  const isPaid = p.status === "paid";
                  return (
                    <ListRow
                      key={p.id}
                      onClick={
                        canManagePayouts && !isPaid
                          ? () => {
                              if (!busyId) {
                                void handleMarkPaid(
                                  p.id,
                                  partnerName,
                                  Number(p.amount),
                                  partner?.payout_method,
                                );
                              }
                            }
                          : undefined
                      }
                      leading={
                        <IconTile tone={isPaid ? "green" : "amber"}>
                          <Banknote className="size-5" />
                        </IconTile>
                      }
                      title={partnerName}
                      subtitle={`${p.method || partner?.payout_method || "Transfer"} · ${new Date(p.created_at).toLocaleDateString("en-PH", { month: "short", day: "numeric" })}`}
                      trailing={
                        <StatusPill tone={isPaid ? "green" : "amber"}>
                          ₱{Math.round(Number(p.amount)).toLocaleString("en-PH")} ·{" "}
                          {isPaid
                            ? "Paid"
                            : canManagePayouts
                              ? "Tap to mark paid"
                              : "Pending Superadmin"}
                        </StatusPill>
                      }
                    />
                  );
                })}
              </GroupCard>
            </section>
          )}
        </div>
      )}
    </PageStage>
  );
}

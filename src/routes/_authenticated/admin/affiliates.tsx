import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Handshake } from "lucide-react";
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
  reviewAffiliateApplication,
  updateAffiliatePartner,
} from "@/lib/platform-admin.functions";
import { useAdminSession } from "@/lib/use-admin-session";

export const Route = createFileRoute("/_authenticated/admin/affiliates")({
  component: AdminAffiliatesPage,
});

function AdminAffiliatesPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { capabilities } = useAdminSession();
  const canManageAffiliates = capabilities.canManageAffiliates;
  const [busyId, setBusyId] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ["admin", "affiliates"],
    queryFn: () => adminAffiliates(),
  });

  if (query.isLoading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Partners" backTo="/admin" />
        <ShopLoadingState label="Loading partners & applications..." />
      </PageStage>
    );
  }

  if (query.isError) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Partners" backTo="/admin" />
        <PortalErrorState error={query.error} />
      </PageStage>
    );
  }

  const applications = (
    (query.data?.applications ?? []) as Array<{
      id: string;
      full_name: string;
      email: string;
      company?: string | null;
      status: string;
    }>
  ).filter((a) => a.status === "pending");

  const partners = (query.data?.partners ?? []) as Array<{
    id: string;
    display_name: string;
    referral_code: string;
    status: "active" | "suspended" | "revoked";
    referral_count: number;
    lifetime_commission: number;
    payout_balance: number;
  }>;

  async function handleReview(
    applicationId: string,
    name: string,
    decision: "approved" | "rejected",
  ) {
    setBusyId(applicationId);
    try {
      await reviewAffiliateApplication({ data: { applicationId, decision } });
      await queryClient.invalidateQueries({ queryKey: ["admin"] });
      toast.success(decision === "approved" ? `Approved ${name}` : `Declined ${name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update application.");
    } finally {
      setBusyId(null);
    }
  }

  async function togglePartnerStatus(partner: (typeof partners)[number]) {
    const nextStatus = partner.status === "active" ? "suspended" : "active";
    setBusyId(partner.id);
    try {
      await updateAffiliatePartner({ data: { partnerId: partner.id, status: nextStatus } });
      await queryClient.invalidateQueries({ queryKey: ["admin"] });
      toast.success(`${partner.display_name} marked ${nextStatus}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update partner.");
    } finally {
      setBusyId(null);
    }
  }

  const hasNothing = applications.length === 0 && partners.length === 0;

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Partners"
        subtitle={`${partners.length} partner${partners.length === 1 ? "" : "s"} · ${applications.length} pending application${applications.length === 1 ? "" : "s"}`}
        backTo="/admin"
      />

      {hasNothing ? (
        <PortalGuidanceCard
          icon={Handshake}
          title="No partners or applications yet"
          description="When creators, accountants, or community leads apply via the partner program, review and approve them here."
          actionLabel="Manage promo codes"
          onAction={() => navigate({ to: "/admin/promo-codes" })}
        />
      ) : (
        <div className="space-y-5">
          {applications.length > 0 && (
            <section className="space-y-2">
              <h2 className="px-1 text-xs font-bold uppercase tracking-[0.06em] text-muted-foreground">
                Pending applications
              </h2>
              <GroupCard>
                {applications.map((app) => (
                  <ListRow
                    key={app.id}
                    leading={
                      <IconTile tone="amber" rounded="full">
                        {app.full_name.slice(0, 2).toUpperCase()}
                      </IconTile>
                    }
                    title={app.full_name}
                    subtitle={app.company ? `${app.email} · ${app.company}` : app.email}
                    trailing={
                      canManageAffiliates ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyId === app.id}
                            onClick={() => void handleReview(app.id, app.full_name, "approved")}
                            className="rounded-full bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={busyId === app.id}
                            onClick={() => void handleReview(app.id, app.full_name, "rejected")}
                            className="rounded-full bg-muted px-3 py-1 text-xs font-semibold text-foreground hover:bg-destructive/15 hover:text-destructive"
                          >
                            Decline
                          </button>
                        </div>
                      ) : (
                        <StatusPill tone="amber">Pending</StatusPill>
                      )
                    }
                  />
                ))}
              </GroupCard>
            </section>
          )}

          {partners.length > 0 && (
            <section className="space-y-2">
              <h2 className="px-1 text-xs font-bold uppercase tracking-[0.06em] text-muted-foreground">
                Approved partners
              </h2>
              <GroupCard>
                {partners.map((p) => (
                  <ListRow
                    key={p.id}
                    onClick={
                      canManageAffiliates
                        ? () => {
                            if (busyId === null) void togglePartnerStatus(p);
                          }
                        : undefined
                    }
                    leading={
                      <IconTile tone={p.status === "active" ? "violet" : "slate"} rounded="full">
                        {p.display_name.slice(0, 2).toUpperCase()}
                      </IconTile>
                    }
                    title={p.display_name}
                    subtitle={`Code ${p.referral_code} · ${p.referral_count} referral${p.referral_count === 1 ? "" : "s"} · ₱${Math.round(p.payout_balance).toLocaleString("en-PH")} due`}
                    trailing={
                      <StatusPill
                        tone={
                          p.status === "active"
                            ? "green"
                            : p.status === "suspended"
                              ? "amber"
                              : "red"
                        }
                      >
                        {p.status}
                      </StatusPill>
                    }
                  />
                ))}
              </GroupCard>
            </section>
          )}
        </div>
      )}
    </PageStage>
  );
}

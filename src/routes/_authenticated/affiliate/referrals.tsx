import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Users } from "lucide-react";
import { GroupCard, IconTile, ListRow, StatusPill } from "@/components/shop-ui";
import { PartnerPortalView } from "@/components/partner-portal-guard";
import { PortalGuidanceCard } from "@/components/portal-states";
import { REFERRAL_STATUS_LABEL, type ReferralStatus } from "@/lib/affiliate";

export const Route = createFileRoute("/_authenticated/affiliate/referrals")({
  component: PartnerReferralsPage,
});

function PartnerReferralsPage() {
  const navigate = useNavigate();

  return (
    <PartnerPortalView title="Signups">
      {(data) => {
        if (data.referrals.length === 0) {
          return (
            <PortalGuidanceCard
              icon={Users}
              title="No referred shops yet"
              description="Share your referral link or QR code with business owners. Every shop that signs up from your link appears here."
              actionLabel="Get my share link"
              onAction={() => navigate({ to: "/affiliate/link" })}
            />
          );
        }

        const bizMap = new Map(data.businesses.map((b) => [b.id, b]));
        const subMap = new Map(data.subscriptions.map((s) => [s.business_id, s]));

        return (
          <GroupCard>
            {data.referrals.map((r) => {
              const biz = bizMap.get(r.business_id);
              const sub = subMap.get(r.business_id);
              const statusKey = (sub?.status ?? r.status ?? "signed_up") as ReferralStatus;
              const label = REFERRAL_STATUS_LABEL[statusKey] ?? String(statusKey);
              const isPaying = statusKey === "active" || statusKey === "paid";

              return (
                <ListRow
                  key={r.id}
                  leading={
                    <IconTile tone="blue">
                      <Users className="size-5" />
                    </IconTile>
                  }
                  title={biz?.name ?? "Referred shop"}
                  subtitle={`Joined ${new Date(r.created_at).toLocaleDateString("en-PH", {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })}`}
                  trailing={<StatusPill tone={isPaying ? "green" : "amber"}>{label}</StatusPill>}
                />
              );
            })}
          </GroupCard>
        );
      }}
    </PartnerPortalView>
  );
}

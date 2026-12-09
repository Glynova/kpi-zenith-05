import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { BadgeDollarSign } from "lucide-react";
import { GroupCard, IconTile, ListRow, StatusPill } from "@/components/shop-ui";
import { PartnerPortalView } from "@/components/partner-portal-guard";
import { PortalGuidanceCard } from "@/components/portal-states";
import { COMMISSION_STATUS_LABEL, type CommissionStatus } from "@/lib/affiliate";

export const Route = createFileRoute("/_authenticated/affiliate/commissions")({
  component: PartnerCommissionsPage,
});

function PartnerCommissionsPage() {
  const navigate = useNavigate();

  return (
    <PartnerPortalView title="Earnings">
      {(data) => {
        if (data.commissions.length === 0) {
          return (
            <PortalGuidanceCard
              icon={BadgeDollarSign}
              title="No commission entries yet"
              description="Every collected subscription payment from a shop you referred creates an auditable commission entry here."
              actionLabel="Copy referral link"
              onAction={() => navigate({ to: "/affiliate/link" })}
            />
          );
        }

        const bizMap = new Map(data.businesses.map((b) => [b.id, b]));

        return (
          <GroupCard>
            {data.commissions.map((c) => {
              const biz = bizMap.get(c.business_id);
              const amt = Number(c.commission_amount ?? 0);
              const status = String(c.status) as CommissionStatus;
              const label = COMMISSION_STATUS_LABEL[status] ?? status;
              const tone =
                status === "paid"
                  ? ("green" as const)
                  : status === "reversed" || status === "cancelled"
                    ? ("red" as const)
                    : ("blue" as const);

              return (
                <ListRow
                  key={c.id}
                  leading={
                    <IconTile tone={tone}>
                      <BadgeDollarSign className="size-5" />
                    </IconTile>
                  }
                  title={`${biz?.name ?? "Subscription payment"} · ${new Date(c.created_at).toLocaleDateString("en-PH", { month: "short", day: "numeric" })}`}
                  subtitle={`${c.entry_type ?? "earning"} · ${Number(c.commission_rate ?? data.partner.commission_rate ?? 0)}% of ₱${Math.round(Number(c.net_amount ?? 0)).toLocaleString("en-PH")}`}
                  trailing={
                    <StatusPill tone={tone}>
                      ₱{Math.round(amt).toLocaleString("en-PH")} · {label}
                    </StatusPill>
                  }
                />
              );
            })}
          </GroupCard>
        );
      }}
    </PartnerPortalView>
  );
}

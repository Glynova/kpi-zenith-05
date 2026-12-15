import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Store } from "lucide-react";
import { GroupCard, IconTile, ListRow, StatusPill } from "@/components/shop-ui";
import { PartnerPortalView } from "@/components/partner-portal-guard";
import { PortalGuidanceCard } from "@/components/portal-states";
import {
  computeCommissionSplit,
  formatCommissionMoney,
  normalizeCommissionCurrency,
  toPhpEquivalent,
} from "@/lib/affiliate";

export const Route = createFileRoute("/_authenticated/affiliate/customers")({
  component: PartnerCustomersPage,
});

function PartnerCustomersPage() {
  const navigate = useNavigate();

  return (
    <PartnerPortalView title="Paying shops">
      {(data) => {
        const rate = Number(data.partner.commission_rate ?? 20);
        const bizMap = new Map(data.businesses.map((b) => [b.id, b]));
        const paying = data.subscriptions.filter((s) => s.status === "active");

        if (paying.length === 0) {
          return (
            <PortalGuidanceCard
              icon={Store}
              title="No paying referred shops yet"
              description="Commissions start accruing automatically as soon as one of your referred shops activates a paid All-Access plan."
              actionLabel="View share kit"
              onAction={() => navigate({ to: "/affiliate/assets" })}
            />
          );
        }

        return (
          <GroupCard>
            {paying.map((s) => {
              const biz = bizMap.get(s.business_id);
              const plan = s.subscription_plans as {
                name?: string;
                price?: number;
                currency?: string;
              } | null;
              const price = Number(plan?.price ?? 0);
              const currency = normalizeCommissionCurrency(plan?.currency ?? "USD");
              const split = computeCommissionSplit(price, rate);
              const sharePhp = toPhpEquivalent(split.partnerShare, currency, data.fxRate);
              const equivText =
                currency === "USD" ? ` · ≈ ${formatCommissionMoney(sharePhp, "PHP")}` : "";

              return (
                <ListRow
                  key={s.business_id}
                  leading={
                    <IconTile tone="green">
                      <Store className="size-5" />
                    </IconTile>
                  }
                  title={biz?.name ?? "Shop"}
                  subtitle={`${plan?.name ?? "All-Access"} ${formatCommissionMoney(price, currency)} · Split ${rate}% partner / ${split.platformRate}% Daraven${equivText}`}
                  trailing={
                    <StatusPill tone="green">
                      {formatCommissionMoney(split.partnerShare, currency)} ({rate}%)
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

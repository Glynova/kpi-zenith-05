import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { BadgeDollarSign } from "lucide-react";
import { GroupCard, IconTile, ListRow, StatusPill } from "@/components/shop-ui";
import { PartnerPortalView } from "@/components/partner-portal-guard";
import { PortalGuidanceCard } from "@/components/portal-states";
import {
  COMMISSION_STATUS_LABEL,
  computeCommissionSplit,
  formatCommissionMoney,
  formatCurrencyBucket,
  normalizeCommissionCurrency,
  toPhpEquivalent,
  type CommissionStatus,
} from "@/lib/affiliate";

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
        const breakdown = data.totals.breakdown;
        const netRevLabel = formatCurrencyBucket(breakdown.attributedRevenue);
        const earnedLabel = formatCurrencyBucket(breakdown.lifetime);
        const unpaidLabel = formatCurrencyBucket(breakdown.unpaid);

        return (
          <div className="space-y-4">
            <dl className="grid grid-cols-1 gap-3 rounded-2xl border border-border bg-card p-4 sm:grid-cols-3">
              <div>
                <dt className="text-xs text-muted-foreground">Net attributed sales</dt>
                <dd className="mt-1 font-display text-lg font-bold text-foreground tabular-nums">
                  {netRevLabel.primary}
                </dd>
                {netRevLabel.detail && (
                  <dd className="text-[11px] text-muted-foreground tabular-nums">
                    {netRevLabel.detail}
                  </dd>
                )}
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">
                  Your earned share ({Number(data.partner.commission_rate ?? 20)}%)
                </dt>
                <dd className="mt-1 font-display text-lg font-bold text-foreground tabular-nums">
                  {earnedLabel.primary}
                </dd>
                {earnedLabel.detail && (
                  <dd className="text-[11px] text-muted-foreground tabular-nums">
                    {earnedLabel.detail}
                  </dd>
                )}
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Unpaid balance</dt>
                <dd className="mt-1 font-display text-lg font-bold text-primary tabular-nums">
                  {unpaidLabel.primary}
                </dd>
                {unpaidLabel.detail && (
                  <dd className="text-[11px] text-muted-foreground tabular-nums">
                    {unpaidLabel.detail}
                  </dd>
                )}
              </div>
            </dl>

            <GroupCard>
              {data.commissions.map((c) => {
                const biz = bizMap.get(c.business_id);
                const currency = normalizeCommissionCurrency(c.currency);
                const amt = Number(c.commission_amount ?? 0);
                const netAmt = Number(c.net_amount ?? 0);
                const rate = Number(c.commission_rate ?? data.partner.commission_rate ?? 20);
                const split = computeCommissionSplit(netAmt, rate);
                const phpEquiv = toPhpEquivalent(amt, currency, data.fxRate);
                const status = String(c.status) as CommissionStatus;
                const label = COMMISSION_STATUS_LABEL[status] ?? status;
                const tone =
                  status === "paid"
                    ? ("green" as const)
                    : status === "reversed" || status === "cancelled"
                      ? ("red" as const)
                      : ("blue" as const);

                const equivHint =
                  currency === "USD" ? ` (≈ ${formatCommissionMoney(phpEquiv, "PHP")})` : "";

                return (
                  <ListRow
                    key={c.id}
                    leading={
                      <IconTile tone={tone}>
                        <BadgeDollarSign className="size-5" />
                      </IconTile>
                    }
                    title={`${biz?.name ?? "Subscription payment"} · ${new Date(c.created_at).toLocaleDateString("en-PH", { month: "short", day: "numeric" })}`}
                    subtitle={`${c.entry_type ?? "earning"} · Net ${formatCommissionMoney(netAmt, currency)} · Split ${rate}% you (${formatCommissionMoney(amt, currency)}${equivHint}) / ${split.platformRate}% Daraven (${formatCommissionMoney(split.platformShare, currency)})`}
                    trailing={
                      <StatusPill tone={tone}>
                        {formatCommissionMoney(amt, currency)} · {label}
                      </StatusPill>
                    }
                  />
                );
              })}
            </GroupCard>
          </div>
        );
      }}
    </PartnerPortalView>
  );
}

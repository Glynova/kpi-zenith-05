import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Banknote } from "lucide-react";
import { GroupCard, IconTile, ListRow, PrimaryButton, StatusPill } from "@/components/shop-ui";
import { PartnerPortalView } from "@/components/partner-portal-guard";
import { PortalGuidanceCard } from "@/components/portal-states";

export const Route = createFileRoute("/_authenticated/affiliate/payouts")({
  component: PartnerPayoutsPage,
});

function formatPhp(n: number) {
  return `₱${Math.round(n).toLocaleString("en-PH")}`;
}

function PartnerPayoutsPage() {
  const navigate = useNavigate();

  return (
    <PartnerPortalView title="Payouts">
      {(data) => {
        const partner = data.partner;
        const details = (partner.payout_details ?? {}) as Record<string, string>;
        const destination = partner.payout_method
          ? `${partner.payout_method}${details.account_number ? ` · ${details.account_number}` : ""}`
          : "No payout method saved yet";
        const unpaidBalance = data.totals.pending ?? 0;

        return (
          <div className="grid gap-4 md:grid-cols-[0.88fr_1.12fr] md:items-start md:gap-5">
            <div className="space-y-4">
              <div className="shop-navy-card p-5 sm:p-6">
                <p className="text-xs text-white/70">Unpaid commission balance</p>
                <p className="mt-1 font-display text-3xl font-extrabold tabular-nums">
                  {formatPhp(unpaidBalance)}
                </p>
                <p className="mt-1 text-xs text-[#E3B055]">{destination}</p>
              </div>

              <GroupCard className="space-y-3 p-4">
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Payout batches are issued by platform billing once commissions clear. Keep your
                  payout destination current so transfers arrive smoothly.
                </p>
                <PrimaryButton
                  variant={partner.payout_method ? "soft" : "primary"}
                  onClick={() => navigate({ to: "/affiliate/settings" })}
                >
                  {partner.payout_method ? "Update payout info" : "Set up payout info"}
                </PrimaryButton>
              </GroupCard>
            </div>

            {data.payouts.length === 0 ? (
              <PortalGuidanceCard
                icon={Banknote}
                title="No payout batches yet"
                description="Completed and scheduled commission payouts appear here once generated."
              />
            ) : (
              <GroupCard>
                {data.payouts.map((p) => {
                  const isPaid = p.status === "paid";
                  return (
                    <ListRow
                      key={p.id}
                      leading={
                        <IconTile tone={isPaid ? "green" : "amber"}>
                          <Banknote className="size-5" />
                        </IconTile>
                      }
                      title={`${p.method || partner.payout_method || "Commission"} payout`}
                      subtitle={`${new Date(p.created_at).toLocaleDateString("en-PH", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })}${p.reference ? ` · Ref ${p.reference}` : ""}`}
                      trailing={
                        <StatusPill tone={isPaid ? "green" : "amber"}>
                          {formatPhp(Number(p.amount ?? 0))} · {p.status}
                        </StatusPill>
                      }
                    />
                  );
                })}
              </GroupCard>
            )}
          </div>
        );
      }}
    </PartnerPortalView>
  );
}

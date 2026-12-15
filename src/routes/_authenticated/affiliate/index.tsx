import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Copy, Link2, Users, Banknote, BadgeDollarSign } from "lucide-react";
import { toast } from "sonner";
import { GroupCard, IconTile, ListRow, StatusPill } from "@/components/shop-ui";
import { PartnerPortalView } from "@/components/partner-portal-guard";
import { formatCurrencyBucket, formatScheduleDateLabel } from "@/lib/affiliate";

export const Route = createFileRoute("/_authenticated/affiliate/")({
  component: PartnerHomePage,
});

function PartnerHomePage() {
  const navigate = useNavigate();

  return (
    <PartnerPortalView
      title="Partner program"
      subtitle="Share Daraven with shop owners and earn recurring commissions."
      backTo="/more"
      headerRight={(data) => (
        <StatusPill tone="green">{Number(data.partner.commission_rate ?? 20)}% Active</StatusPill>
      )}
    >
      {(data, refUrl) => {
        const payingCount = data.subscriptions.filter((s) => s.status === "active").length;
        const breakdown = data.totals.breakdown;
        const thisMonthFormatted = formatCurrencyBucket(breakdown.thisMonth);
        const unpaidFormatted = formatCurrencyBucket(breakdown.unpaid);
        const lifetimeFormatted = formatCurrencyBucket(breakdown.lifetime);
        const nextPayout = formatScheduleDateLabel(data.nextPayoutDate);

        return (
          <div className="grid gap-4 md:grid-cols-[0.9fr_1.1fr] md:items-start md:gap-5">
            <div className="shop-navy-card space-y-4 p-5 sm:p-6">
              <div className="flex items-start justify-between gap-2">
                <dl>
                  <dt className="text-xs text-white/70">Earned this month</dt>
                  <dd className="mt-1 font-display text-3xl font-extrabold tabular-nums">
                    {thisMonthFormatted.primary}
                  </dd>
                  {thisMonthFormatted.detail && (
                    <dd className="mt-0.5 text-xs text-white/75 tabular-nums">
                      {thisMonthFormatted.detail}
                    </dd>
                  )}
                </dl>
                <StatusPill tone="amber">
                  {data.referrals.length} shop{data.referrals.length === 1 ? "" : "s"}
                </StatusPill>
              </div>
              <div className="flex items-center justify-between gap-2 rounded-2xl bg-white/10 px-4 py-3">
                <span className="min-w-0 truncate font-mono text-xs text-white">{refUrl}</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(refUrl);
                    toast.success("Copied referral link!");
                  }}
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
                >
                  <Copy className="size-3.5" /> Copy
                </button>
              </div>
            </div>

            <GroupCard>
              <ListRow
                onClick={() => navigate({ to: "/affiliate/link" })}
                leading={
                  <IconTile tone="blue">
                    <Link2 className="size-5" />
                  </IconTile>
                }
                title="My share link"
                subtitle={`${refUrl} · ${data.clicks} click${data.clicks === 1 ? "" : "s"}`}
                showChevron
              />
              <ListRow
                onClick={() => navigate({ to: "/affiliate/referrals" })}
                leading={
                  <IconTile tone="green">
                    <Users className="size-5" />
                  </IconTile>
                }
                title="Shops who signed up"
                subtitle={
                  data.referrals.length === 0
                    ? "No signups yet — share your link to begin"
                    : `${data.referrals.length} signup${data.referrals.length === 1 ? "" : "s"} · ${payingCount} on paid plans`
                }
                showChevron
              />
              <ListRow
                onClick={() => navigate({ to: "/affiliate/commissions" })}
                leading={
                  <IconTile tone="violet">
                    <BadgeDollarSign className="size-5" />
                  </IconTile>
                }
                title="Commission ledger"
                subtitle={
                  breakdown.lifetime.phpEquivalent > 0
                    ? `${lifetimeFormatted.primary}${lifetimeFormatted.detail ? ` (${lifetimeFormatted.detail})` : ""} lifetime · ${Number(data.partner.commission_rate ?? 20)}% split`
                    : `${Number(data.partner.commission_rate ?? 20)}% recurring commission split`
                }
                showChevron
              />
              <ListRow
                onClick={() => navigate({ to: "/affiliate/payouts" })}
                leading={
                  <IconTile tone="amber">
                    <Banknote className="size-5" />
                  </IconTile>
                }
                title="Payouts & schedule"
                subtitle={
                  breakdown.unpaid.phpEquivalent > 0
                    ? `${unpaidFormatted.primary}${unpaidFormatted.detail ? ` (${unpaidFormatted.detail})` : ""} unpaid · Next ${nextPayout}`
                    : data.bankComplete
                      ? `Next scheduled payout ${nextPayout}`
                      : "Add bank / e-wallet details to receive payouts"
                }
                showChevron
              />
            </GroupCard>
          </div>
        );
      }}
    </PartnerPortalView>
  );
}

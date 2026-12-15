import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { AlertCircle, Banknote, CalendarClock, CheckCircle2 } from "lucide-react";
import { GroupCard, IconTile, ListRow, PrimaryButton, StatusPill } from "@/components/shop-ui";
import { PartnerPortalView } from "@/components/partner-portal-guard";
import { PortalGuidanceCard } from "@/components/portal-states";
import {
  evaluatePayoutEligibility,
  formatCommissionMoney,
  formatCurrencyBucket,
  formatPartnerBankSummary,
  formatPayoutScheduleSummary,
  formatScheduleDateLabel,
} from "@/lib/affiliate";

export const Route = createFileRoute("/_authenticated/affiliate/payouts")({
  component: PartnerPayoutsPage,
});

function PartnerPayoutsPage() {
  const navigate = useNavigate();

  return (
    <PartnerPortalView title="Payouts">
      {(data) => {
        const partner = data.partner;
        const breakdown = data.totals.breakdown;
        const unpaidFormatted = formatCurrencyBucket(breakdown.unpaid, { roundedPhp: false });
        const unbatchedFormatted = formatCurrencyBucket(breakdown.unbatched, { roundedPhp: false });
        const destination = formatPartnerBankSummary(data.bankDetails);
        const schedule = data.payoutSchedule;
        const nextDateLabel = formatScheduleDateLabel(data.nextPayoutDate);
        const eligibility = evaluatePayoutEligibility({
          unpaidPhpEquivalent: breakdown.unbatched.phpEquivalent,
          minPayoutPhp: schedule.minPayoutPhp,
          bankComplete: data.bankComplete,
          partnerStatus: String(partner.status ?? "active"),
        });
        const progressPct =
          schedule.minPayoutPhp > 0
            ? Math.min(
                100,
                Math.round((breakdown.unbatched.phpEquivalent / schedule.minPayoutPhp) * 100),
              )
            : 100;

        return (
          <div className="grid gap-4 md:grid-cols-[0.88fr_1.12fr] md:items-start md:gap-5">
            <div className="space-y-4">
              <dl className="shop-navy-card p-5 sm:p-6">
                <dt className="text-xs text-white/70">Unpaid commission balance</dt>
                <dd className="mt-1 font-display text-3xl font-extrabold tabular-nums">
                  {unpaidFormatted.primary}
                </dd>
                {unpaidFormatted.detail && (
                  <dd className="mt-0.5 text-xs font-medium text-white/80 tabular-nums">
                    {unpaidFormatted.detail} · Rate ₱{data.fxRate.toFixed(2)}/USD
                  </dd>
                )}
                <dd className="mt-2 text-xs text-gold tabular-nums">{destination}</dd>
              </dl>

              <GroupCard className="space-y-3.5 p-4">
                <div className="flex items-start justify-between gap-2 border-b border-border/70 pb-3">
                  <div className="flex items-start gap-2.5">
                    <CalendarClock className="mt-0.5 size-4 shrink-0 text-primary" />
                    <div>
                      <div className="text-xs font-bold uppercase tracking-[0.06em] text-muted-foreground">
                        Payout schedule
                      </div>
                      <div className="mt-0.5 text-sm font-semibold text-foreground">
                        {formatPayoutScheduleSummary(schedule)}
                      </div>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[11px] text-muted-foreground">Next payout</div>
                    <div className="text-xs font-bold text-foreground tabular-nums">
                      {nextDateLabel}
                    </div>
                  </div>
                </div>

                {schedule.scheduleNote && (
                  <p className="rounded-xl bg-muted/40 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                    {schedule.scheduleNote}
                  </p>
                )}

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs tabular-nums">
                    <span className="text-muted-foreground">
                      Unbatched balance vs ₱
                      {Math.round(schedule.minPayoutPhp).toLocaleString("en-PH")} minimum
                    </span>
                    <span className="font-semibold text-foreground">
                      {unbatchedFormatted.primary}
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary transition-all"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  <div className="flex items-center gap-1.5 text-xs">
                    {eligibility.eligible ? (
                      <>
                        <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span className="font-medium text-emerald-700 dark:text-emerald-300">
                          Eligible for the next payout batch.
                        </span>
                      </>
                    ) : eligibility.reason === "missing_bank" ? (
                      <>
                        <AlertCircle className="size-3.5 text-amber-600 dark:text-amber-400" />
                        <span className="font-medium text-amber-700 dark:text-amber-300">
                          Complete your bank / e-wallet details to receive payouts.
                        </span>
                      </>
                    ) : eligibility.reason === "below_minimum" ? (
                      <span className="text-muted-foreground tabular-nums">
                        {formatCommissionMoney(eligibility.shortfallPhp, "PHP")} more needed to
                        reach the minimum threshold.
                      </span>
                    ) : (
                      <span className="text-muted-foreground">
                        Commissions accrue here automatically when referred shops pay.
                      </span>
                    )}
                  </div>
                </div>

                <PrimaryButton
                  variant={data.bankComplete ? "soft" : "primary"}
                  onClick={() => navigate({ to: "/affiliate/settings" })}
                >
                  {data.bankComplete ? "Update bank & payout info" : "Set up bank & payout info"}
                </PrimaryButton>
              </GroupCard>
            </div>

            {data.payouts.length === 0 ? (
              <PortalGuidanceCard
                icon={Banknote}
                title="No payout batches yet"
                description="Scheduled and issued commission payouts appear here once generated by platform finance."
              />
            ) : (
              <GroupCard>
                {data.payouts.map((p) => {
                  const isPaid = p.status === "paid";
                  const subtitleParts = [
                    new Date(p.created_at).toLocaleDateString("en-PH", {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    }),
                    p.reference ? `Ref ${p.reference}` : null,
                    p.notes ? String(p.notes) : null,
                  ].filter(Boolean);
                  return (
                    <ListRow
                      key={p.id}
                      leading={
                        <IconTile
                          tone={
                            isPaid
                              ? "green"
                              : p.status === "failed" || p.status === "cancelled"
                                ? "red"
                                : "amber"
                          }
                        >
                          <Banknote className="size-5" />
                        </IconTile>
                      }
                      title={`${p.method || partner.payout_method || "Commission"} payout`}
                      subtitle={subtitleParts.join(" · ")}
                      trailing={
                        <StatusPill
                          tone={
                            isPaid
                              ? "green"
                              : p.status === "failed" || p.status === "cancelled"
                                ? "red"
                                : "amber"
                          }
                        >
                          {formatCommissionMoney(Number(p.amount ?? 0), p.currency ?? "PHP")} ·{" "}
                          {p.status}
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

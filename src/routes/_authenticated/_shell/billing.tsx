import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Check, Receipt } from "lucide-react";
import { toast } from "sonner";

import {
  ActionBar,
  BackHeader,
  GroupCard,
  ListRow,
  PageStage,
  PrimaryButton,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { useShopStore } from "@/lib/shop-store";
import { useSubscription } from "@/lib/use-subscription";
import {
  cancelSubscription,
  getBillingHistory,
  resumeSubscription,
  startSubscription,
} from "@/lib/billing.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/billing")({
  component: PlanAndBillingPage,
});

export function PlanAndBillingPage() {
  const { state, refresh, formatPhp } = useShopStore();
  const sub = useSubscription();
  const [selectedPlan, setSelectedPlan] = useState<"free" | "pro" | "business">(
    state.planSlug === "free_trial" ? "pro" : state.planSlug,
  );
  const [view, setView] = useState<"plans" | "history" | "cancel">("plans");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (sub.plan?.slug === "free" || sub.plan?.slug === "pro" || sub.plan?.slug === "business") {
      setSelectedPlan(sub.plan.slug);
    }
  }, [sub.plan?.slug]);

  const historyQuery = useQuery({
    queryKey: ["billing-history", state.businessId],
    enabled: !!state.businessId && view === "history",
    queryFn: async () => getBillingHistory({ data: { businessId: state.businessId! } }),
  });

  if (sub.loading) {
    return <ShopLoadingState label="Loading plan & billing..." />;
  }

  async function handlePlanChange() {
    if (!state.businessId) {
      toast.error("Set up your shop first.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await startSubscription({
        data: { businessId: state.businessId, planSlug: selectedPlan },
      });
      if (!res.ok) {
        const reason = "reason" in res && typeof res.reason === "string" ? res.reason : null;
        toast.error(reason || "Billing provider is not configured yet.");
        return;
      }
      if (res.checkoutUrl) {
        window.location.assign(res.checkoutUrl);
        return;
      }
      toast.success(`Switched to ${selectedPlan.toUpperCase()} plan!`);
      sub.refetch();
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not change plan.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancel() {
    if (!state.businessId) return;
    setSubmitting(true);
    try {
      await cancelSubscription({ data: { businessId: state.businessId } });
      toast.success("Subscription set to cancel at the end of your period.");
      sub.refetch();
      refresh();
      setView("plans");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not cancel plan.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResume() {
    if (!state.businessId) return;
    setSubmitting(true);
    try {
      await resumeSubscription({ data: { businessId: state.businessId } });
      toast.success("Plan resumed.");
      sub.refetch();
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not resume plan.");
    } finally {
      setSubmitting(false);
    }
  }

  if (view === "cancel") {
    return (
      <PageStage size="narrow">
        <BackHeader title="Cancel plan" onBack={() => setView("plans")} />
        <GroupCard className="space-y-3 p-6 text-center">
          <h2 className="font-display text-xl font-bold text-foreground">
            Switch back to the Free plan?
          </h2>
          <p className="text-sm text-muted-foreground">
            Your items, sales, and receipts stay safe. Paid tools pause at the end of your current
            billing period.
          </p>
        </GroupCard>
        <ActionBar>
          <PrimaryButton inline variant="danger" disabled={submitting} onClick={handleCancel}>
            {submitting ? "Updating..." : "Confirm cancel paid plan"}
          </PrimaryButton>
          <PrimaryButton inline variant="white" onClick={() => setView("plans")}>
            Keep my plan
          </PrimaryButton>
        </ActionBar>
      </PageStage>
    );
  }

  if (view === "history") {
    const payments = historyQuery.data?.payments ?? [];
    const invoices = historyQuery.data?.invoices ?? [];
    const events = historyQuery.data?.events ?? [];
    const hasRows = payments.length > 0 || invoices.length > 0 || events.length > 0;

    return (
      <PageStage size="balanced">
        <BackHeader title="Billing history" onBack={() => setView("plans")} />
        {historyQuery.isLoading ? (
          <ShopLoadingState label="Loading billing records..." />
        ) : (
          <GroupCard>
            {!hasRows ? (
              <div className="p-7 text-center">
                <p className="font-display text-base font-bold text-foreground">
                  No billing history yet
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Payments, invoices, and plan changes will appear here.
                </p>
              </div>
            ) : (
              <>
                {payments.map((p: Record<string, unknown>) => (
                  <ListRow
                    key={String(p.id)}
                    leading={
                      <span className="grid size-10 place-items-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                        <Receipt className="size-5" />
                      </span>
                    }
                    title={`Plan payment (${String(p.status ?? "paid")})`}
                    subtitle={
                      p.created_at
                        ? new Date(String(p.created_at)).toLocaleDateString("en-PH", {
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                          })
                        : ""
                    }
                    trailing={
                      <StatusPill tone="green">{formatPhp(Number(p.amount ?? 0))}</StatusPill>
                    }
                  />
                ))}
                {events.map((ev: Record<string, unknown>) => (
                  <ListRow
                    key={String(ev.id)}
                    leading={
                      <span className="grid size-10 place-items-center rounded-xl bg-secondary text-primary dark:text-blue-300">
                        <Receipt className="size-5" />
                      </span>
                    }
                    title={String(ev.event_type ?? "Billing event")}
                    subtitle={
                      ev.created_at
                        ? new Date(String(ev.created_at)).toLocaleDateString("en-PH", {
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                          })
                        : ""
                    }
                    trailing={<StatusPill tone="blue">Recorded</StatusPill>}
                  />
                ))}
              </>
            )}
          </GroupCard>
        )}

        {sub.subscription &&
          sub.plan?.slug !== "free" &&
          !sub.subscription.cancel_at_period_end && (
            <button
              type="button"
              onClick={() => setView("cancel")}
              className="w-full py-3 text-center text-sm font-semibold text-destructive"
            >
              Cancel my plan
            </button>
          )}
      </PageStage>
    );
  }

  const plansList = sub.plans;
  const trialPct =
    state.planSlug === "free_trial"
      ? Math.max(8, Math.min(100, Math.round(((14 - state.trialDaysLeft) / 14) * 100)))
      : 100;

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Plan and billing"
        backTo="/more"
        right={
          <button
            type="button"
            onClick={() => setView("history")}
            className="whitespace-nowrap rounded-full bg-card px-3.5 py-1.5 text-xs font-semibold text-foreground ring-1 ring-border hover:bg-muted"
          >
            History
          </button>
        }
      />

      <div className="grid gap-5 md:grid-cols-[0.86fr_1.14fr] md:items-start">
        <div className="min-w-0 space-y-4">
          <div className="shop-navy-card space-y-3 p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs text-white/75">Your plan</p>
                <p className="mt-1 font-display text-2xl font-extrabold text-white">
                  {state.trialEnded
                    ? "Trial ended"
                    : state.planSlug === "free_trial"
                      ? "Free trial"
                      : `${sub.plan?.name ?? state.planSlug.toUpperCase()} plan`}
                </p>
                <p className="mt-0.5 text-xs text-white/75">
                  {state.trialEnded
                    ? "Pick a plan below to keep paid tools running."
                    : state.planSlug === "free_trial"
                      ? `${state.trialDaysLeft} days left`
                      : sub.subscription?.cancel_at_period_end
                        ? "Cancels at period end"
                        : "Active subscription"}
                </p>
              </div>
              {sub.subscription?.cancel_at_period_end && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleResume}
                  className="shrink-0 whitespace-nowrap rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-white"
                >
                  Resume
                </button>
              )}
            </div>

            <div className="h-2 w-full overflow-hidden rounded-full bg-white/15">
              <div className="h-full rounded-full bg-[#E0A32E]" style={{ width: `${trialPct}%` }} />
            </div>
          </div>

          <div className="hidden space-y-2 md:block">
            <ActionBar align="start">
              <PrimaryButton inline disabled={submitting} onClick={handlePlanChange}>
                <Check className="size-4" />
                {submitting
                  ? "Updating..."
                  : selectedPlan === "free"
                    ? "Switch to Free"
                    : `Select ${selectedPlan === "pro" ? "Pro" : "Business"}`}
              </PrimaryButton>
            </ActionBar>
            <p className="text-xs text-muted-foreground">Pay with GCash, card or bank.</p>
          </div>
        </div>

        {/* Live Plan Cards from subscription_plans */}
        <div className="min-w-0 space-y-3">
          {plansList.length === 0 ? (
            <GroupCard className="p-6 text-center text-sm text-muted-foreground">
              No active plans configured yet.
            </GroupCard>
          ) : (
            plansList.map((plan) => {
              const slug = plan.slug as "free" | "pro" | "business";
              const active = selectedPlan === slug;
              const tagline = (plan as typeof plan & { tagline?: string | null }).tagline;
              return (
                <button
                  key={plan.id}
                  type="button"
                  onClick={() => setSelectedPlan(slug)}
                  className={cn(
                    "w-full rounded-[22px] bg-card p-5 text-left text-card-foreground shadow-[var(--shadow-card)] transition",
                    active ? "ring-2 ring-primary" : "ring-1 ring-border/80",
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-display text-lg font-bold text-foreground">
                      {plan.name}
                    </span>
                    {tagline && (
                      <StatusPill tone={slug === "pro" ? "blue" : "slate"}>{tagline}</StatusPill>
                    )}
                  </div>
                  <div className="mt-2 flex items-baseline gap-1">
                    <span className="font-display text-3xl font-extrabold tabular-nums text-foreground">
                      {formatPhp(Number(plan.price ?? 0))}
                    </span>
                    <span className="text-sm text-muted-foreground">/ month</span>
                  </div>
                  {plan.description && (
                    <p className="mt-1.5 text-sm text-muted-foreground">{plan.description}</p>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>

      <div className="space-y-2 md:hidden">
        <p className="text-center text-xs text-muted-foreground">Pay with GCash, card or bank.</p>
        <PrimaryButton disabled={submitting} onClick={handlePlanChange}>
          <Check className="size-4" />
          {submitting
            ? "Updating..."
            : selectedPlan === "free"
              ? "Switch to Free"
              : `Select ${selectedPlan === "pro" ? "Pro" : "Business"}`}
        </PrimaryButton>
      </div>
    </PageStage>
  );
}

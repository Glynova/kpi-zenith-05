import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Check,
  CreditCard as CreditCardIcon,
  QrCode,
  Receipt,
  ShieldCheck,
  Tag,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { PlanQrPhDialog } from "@/components/plan-qrph-dialog";
import { PlanPayPalDialog } from "@/components/plan-paypal-dialog";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { previewPromoCode } from "@/lib/affiliate.functions";
import {
  ALL_ACCESS_BASE_MONTHLY_USD,
  ALL_ACCESS_CAPABILITY_GROUPS,
  ALL_ACCESS_OTHER_TERMS,
  ALL_ACCESS_TRIAL_DAYS,
  DEFAULT_ALL_ACCESS_SLUG,
  DEFAULT_USD_TO_PHP_FALLBACK,
  FEATURE_LABEL,
  LIMIT_KEYS,
  STATUS_LABEL,
  convertUsdToPhp,
  formatAllAccessDropdownLabel,
  formatDate,
  formatMoney,
  formatPHP,
  formatUSD,
  isAllAccessSlug,
  resolvePlanUsdAmount,
  termSpecForSlug,
  type AllAccessSlug,
} from "@/lib/billing";
import {
  cancelSubscription,
  getBillingHistory,
  resumeSubscription,
  startSubscription,
} from "@/lib/billing.functions";
import { useShopStore } from "@/lib/shop-store";
import { useSubscription, useUsdToPhpRate } from "@/lib/use-subscription";

export const Route = createFileRoute("/_authenticated/_shell/billing")({
  component: PlanAndBillingPage,
});

type PromoPreview = {
  code: string;
  discountAmount: number;
  finalAmount: number;
  originalAmount: number;
  minimumApplied?: boolean;
};

export function PlanAndBillingPage() {
  const navigate = useNavigate();
  const { state, refresh } = useShopStore();
  const sub = useSubscription();
  const fxQuery = useUsdToPhpRate();

  const [selectedTerm, setSelectedTerm] = useState<AllAccessSlug>(() =>
    sub.hasActiveAccess && !sub.isTrialing && isAllAccessSlug(sub.plan?.slug)
      ? sub.plan.slug
      : DEFAULT_ALL_ACCESS_SLUG,
  );
  const [view, setView] = useState<"plans" | "history" | "cancel">("plans");
  const [submitting, setSubmitting] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [paypalOpen, setPaypalOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<"paymongo" | "qrph" | "paypal">("paymongo");

  const [promoInput, setPromoInput] = useState("");
  const [promoBusy, setPromoBusy] = useState(false);
  const [appliedPromo, setAppliedPromo] = useState<PromoPreview | null>(null);
  const [promoError, setPromoError] = useState<string | null>(null);

  useEffect(() => {
    if (sub.hasActiveAccess && !sub.isTrialing && isAllAccessSlug(sub.plan?.slug)) {
      setSelectedTerm(sub.plan.slug);
    }
  }, [sub.hasActiveAccess, sub.isTrialing, sub.plan?.slug]);

  const historyQuery = useQuery({
    queryKey: ["billing-history", state.businessId],
    enabled: !!state.businessId && view === "history",
    queryFn: async () => getBillingHistory({ data: { businessId: state.businessId! } }),
  });

  const fxRate = fxQuery.data?.rate ?? DEFAULT_USD_TO_PHP_FALLBACK;
  const fxSource = fxQuery.data?.source ?? "fallback";

  const isMonthlySelected = selectedTerm === "all_access_1m";

  const selectedSpec = useMemo(
    () => termSpecForSlug(selectedTerm) ?? termSpecForSlug(DEFAULT_ALL_ACCESS_SLUG)!,
    [selectedTerm],
  );

  const matchedDbPlan = useMemo(
    () => sub.plans.find((p) => p.slug === selectedTerm) ?? null,
    [sub.plans, selectedTerm],
  );

  const totalUsd = useMemo(() => {
    if (!matchedDbPlan) return selectedSpec.totalUsd;
    const resolved = resolvePlanUsdAmount(matchedDbPlan.price, matchedDbPlan.currency, fxRate);
    return resolved > 0 ? resolved : selectedSpec.totalUsd;
  }, [matchedDbPlan, selectedSpec.totalUsd, fxRate]);

  const monthlyUsd = Math.round((totalUsd / selectedSpec.months) * 100) / 100;
  const standardTotalUsd = ALL_ACCESS_BASE_MONTHLY_USD * selectedSpec.months;
  const savingsUsd = Math.max(0, Math.round((standardTotalUsd - totalUsd) * 100) / 100);
  const estimatedPhp = convertUsdToPhp(totalUsd, fxRate);
  const finalPhp = appliedPromo ? appliedPromo.finalAmount : estimatedPhp;

  // Keep promo preview synchronized whenever the user switches billing term.
  useEffect(() => {
    if (!appliedPromo || !state.businessId) return;
    let cancelled = false;
    void previewPromoCode({
      data: { businessId: state.businessId, code: appliedPromo.code, planSlug: selectedTerm },
    })
      .then((res) => {
        if (cancelled) return;
        if (res.ok) {
          setAppliedPromo({
            code: res.code,
            discountAmount: res.discountAmount,
            finalAmount: res.finalAmount,
            originalAmount: res.originalAmount,
            minimumApplied: res.minimumApplied,
          });
          setPromoError(null);
        } else {
          setAppliedPromo(null);
          setPromoError(res.reason || "Promo does not apply to this term.");
        }
      })
      .catch(() => {
        if (!cancelled) setAppliedPromo(null);
      });
    return () => {
      cancelled = true;
    };
    // Re-evaluate only when selectedTerm or businessId changes for an already-applied code.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTerm, state.businessId]);

  if (sub.loading) {
    return <ShopLoadingState label="Loading plan & billing..." />;
  }

  async function handleApplyPromo(e: React.FormEvent) {
    e.preventDefault();
    if (!state.businessId) {
      toast.error("Sign in and select a shop to apply a promo code.");
      return;
    }
    const clean = promoInput.trim().toUpperCase();
    if (!clean) return;
    setPromoBusy(true);
    setPromoError(null);
    try {
      const res = await previewPromoCode({
        data: { businessId: state.businessId, code: clean, planSlug: selectedTerm },
      });
      if (!res.ok) {
        setAppliedPromo(null);
        setPromoError(res.reason || "Promo code could not be applied.");
        return;
      }
      setAppliedPromo({
        code: res.code,
        discountAmount: res.discountAmount,
        finalAmount: res.finalAmount,
        originalAmount: res.originalAmount,
        minimumApplied: res.minimumApplied,
      });
      toast.success(`Promo ${res.code} applied`);
    } catch (err) {
      setPromoError(err instanceof Error ? err.message : "Could not check promo code.");
    } finally {
      setPromoBusy(false);
    }
  }

  async function handlePayMongoCheckout() {
    if (!state.businessId) {
      await navigate({ to: "/auth" });
      return;
    }
    setSubmitting(true);
    try {
      const res = await startSubscription({
        data: {
          businessId: state.businessId,
          planSlug: selectedTerm,
          ...(appliedPromo ? { promoCode: appliedPromo.code } : {}),
        },
      });
      if (!res.ok) {
        const reason = "reason" in res && typeof res.reason === "string" ? res.reason : null;
        toast.error(reason || "Online checkout is not configured yet.");
        return;
      }
      if (res.checkoutUrl) {
        window.location.assign(res.checkoutUrl);
        return;
      }
      toast.success(`All-Access (${selectedSpec.label}) updated!`);
      sub.refetch();
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not start checkout.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancel() {
    if (!state.businessId) return;
    setSubmitting(true);
    try {
      await cancelSubscription({ data: { businessId: state.businessId } });
      toast.success("All-Access renewal paused at the end of your current period.");
      sub.refetch();
      refresh();
      setView("plans");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update subscription.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResume() {
    if (!state.businessId) return;
    setSubmitting(true);
    try {
      await resumeSubscription({ data: { businessId: state.businessId } });
      toast.success("All-Access subscription resumed.");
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
        <BackHeader title="Cancel subscription" onBack={() => setView("plans")} />
        <GroupCard className="space-y-3 p-6 text-center">
          <h2 className="font-display text-xl font-bold text-foreground">
            Pause All-Access auto-renewal?
          </h2>
          <p className="text-sm text-muted-foreground">
            Your items, sales, customers, and tax records remain safely preserved. All-Access
            capabilities stay active until the end of your paid billing period, after which you can
            reactivate anytime.
          </p>
        </GroupCard>
        <ActionBar>
          <PrimaryButton inline variant="danger" disabled={submitting} onClick={handleCancel}>
            {submitting ? "Updating..." : "Confirm cancel renewal"}
          </PrimaryButton>
          <PrimaryButton inline variant="white" onClick={() => setView("plans")}>
            Keep All-Access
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
                  Payments, invoices, and All-Access plan changes will appear here.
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
                    title={`All-Access payment (${String(p.status ?? "paid")})`}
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
                      <StatusPill tone="green">
                        {formatMoney(Number(p.amount ?? 0), String(p.currency ?? "PHP"))}
                      </StatusPill>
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
          sub.hasActiveAccess &&
          !sub.isTrialing &&
          !sub.subscription.cancel_at_period_end && (
            <button
              type="button"
              onClick={() => setView("cancel")}
              className="w-full py-3 text-center text-sm font-semibold text-destructive"
            >
              Cancel renewal
            </button>
          )}
      </PageStage>
    );
  }

  const hasBusiness = Boolean(state.businessId);
  const trialDaysLeft = sub.trialDaysLeft ?? state.trialDaysLeft ?? 0;
  const trialPct =
    sub.isTrialing || state.planSlug === "all_access_trial"
      ? Math.max(
          8,
          Math.min(
            100,
            Math.round(((ALL_ACCESS_TRIAL_DAYS - trialDaysLeft) / ALL_ACCESS_TRIAL_DAYS) * 100),
          ),
        )
      : sub.hasActiveAccess
        ? 100
        : 0;

  const isPaidCurrentTerm =
    hasBusiness && sub.hasActiveAccess && !sub.isTrialing && sub.plan?.slug === selectedTerm;

  let statusHeadline = "14-day All-Access trial";
  let statusCopy = "All 24 business tools unlocked from day one — $20/mo base USD after trial.";
  if (hasBusiness) {
    if (sub.trialExpired || state.trialEnded) {
      statusHeadline = "Trial ended";
      statusCopy =
        "Activate an All-Access term to restore premium workflows. Your shop data stays intact.";
    } else if (sub.isTrialing || state.planSlug === "all_access_trial") {
      statusHeadline = "All-Access trial";
      statusCopy = `${trialDaysLeft} day${trialDaysLeft === 1 ? "" : "s"} left · Full access enabled`;
    } else if (sub.hasActiveAccess) {
      statusHeadline = sub.plan?.name ?? "All-Access active";
      statusCopy = sub.subscription?.cancel_at_period_end
        ? `Cancels on ${formatDate(sub.subscription?.current_period_end)}`
        : sub.subscription?.current_period_end
          ? `Active through ${formatDate(sub.subscription.current_period_end)}`
          : "Active All-Access subscription";
    } else {
      statusHeadline = STATUS_LABEL[sub.status] ?? "Inactive";
      statusCopy =
        "Your business records are safe. Choose a term to activate All-Access capabilities.";
    }
  }

  const fxBadgeLabel =
    fxSource === "env"
      ? "Configured FX rate"
      : fxSource === "live"
        ? "Live forex rate"
        : "Reference FX rate";

  return (
    <PageStage size="wide">
      <BackHeader
        title="All-Access Plan & Billing"
        subtitle="One unified plan per business with all 24 capabilities, priced in USD and converted to PHP at checkout."
        backTo={state.signedIn ? "/more" : "/website"}
        right={
          hasBusiness ? (
            <button
              type="button"
              onClick={() => setView("history")}
              className="shrink-0 whitespace-nowrap rounded-full bg-card px-3.5 py-1.5 text-xs font-semibold text-foreground ring-1 ring-border hover:bg-muted"
            >
              History
            </button>
          ) : undefined
        }
      />

      <div className="grid gap-5 lg:grid-cols-[0.78fr_1.22fr] lg:items-start">
        {/* Left column: Current plan summary & live USD->PHP rate note */}
        <div className="min-w-0 space-y-4">
          <div className="shop-navy-card space-y-3.5 p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-medium text-white/75">
                  {hasBusiness ? "Workspace subscription" : "Every new business"}
                </p>
                <p className="mt-1 font-display text-2xl font-extrabold text-white">
                  {statusHeadline}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-white/80">{statusCopy}</p>
              </div>
              {sub.subscription?.cancel_at_period_end && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleResume}
                  className="shrink-0 whitespace-nowrap rounded-full bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25"
                >
                  Resume
                </button>
              )}
            </div>

            <div className="h-2 w-full overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full bg-[#E3B055] transition-all duration-300"
                style={{ width: `${trialPct}%` }}
              />
            </div>

            {hasBusiness &&
              sub.hasActiveAccess &&
              !sub.isTrialing &&
              !sub.subscription?.cancel_at_period_end && (
                <div className="flex items-center justify-between pt-1 text-xs text-white/75">
                  <span>Auto-renewal enabled</span>
                  <button
                    type="button"
                    onClick={() => setView("cancel")}
                    className="font-semibold text-white/90 underline underline-offset-2 hover:text-white"
                  >
                    Cancel renewal
                  </button>
                </div>
              )}
          </div>

          <div className="rounded-[20px] border border-border/80 bg-card p-4 text-card-foreground">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-muted-foreground">{fxBadgeLabel}</span>
              <span className="font-display text-sm font-extrabold tabular-nums text-foreground">
                1 USD = ₱{fxRate.toFixed(2)}
              </span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              All-Access plans are billed in USD per business ($20/mo base) and converted
              automatically to Philippine Pesos (PHP) at PayMongo and QR Ph checkout.
            </p>
          </div>
        </div>

        {/* Right column: Unified All-Access Plan Card ($20/mo Monthly in card + Other Plans dropdown) */}
        <div className="min-w-0 rounded-[22px] border border-border/80 bg-card p-5 text-card-foreground shadow-[var(--shadow-card)] sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-bold tracking-wide text-primary uppercase">
                <ShieldCheck className="size-4 shrink-0" />
                <span>Daraven All-Access · Per Business</span>
              </div>
              <h2 className="mt-1 font-display text-xl font-extrabold text-foreground sm:text-2xl">
                {selectedSpec.name}
              </h2>
            </div>
            {selectedSpec.discountPct > 0 ? (
              <StatusPill tone="green" className="tabular-nums">
                Save {selectedSpec.discountPct}% ({formatUSD(savingsUsd)})
              </StatusPill>
            ) : (
              <StatusPill tone="blue">14-day free trial included</StatusPill>
            )}
          </div>

          {/* Plan Term Dropdown */}
          <div className="mt-4 space-y-3.5">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="all-access-other-plans"
                  className="text-xs font-semibold text-muted-foreground"
                >
                  Other plans (3 months – 5 years)
                </label>
                {!isMonthlySelected && (
                  <button
                    type="button"
                    onClick={() => setSelectedTerm("all_access_1m")}
                    className="whitespace-nowrap text-xs font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    Reset to $20/mo
                  </button>
                )}
              </div>
              <Select
                value={isMonthlySelected ? "" : selectedTerm}
                onValueChange={(value) => {
                  if (value) setSelectedTerm(value as AllAccessSlug);
                }}
              >
                <SelectTrigger
                  id="all-access-other-plans"
                  aria-label="Other billing plans"
                  className="h-11 rounded-xl border-border/80 bg-card px-3.5 text-xs font-semibold tabular-nums sm:text-sm"
                >
                  <SelectValue placeholder="Choose another plan — 3 mos to 5 yrs (save up to 20%)" />
                </SelectTrigger>
                <SelectContent className="rounded-2xl">
                  {ALL_ACCESS_OTHER_TERMS.map((term) => (
                    <SelectItem
                      key={term.slug}
                      value={term.slug}
                      className="cursor-pointer rounded-xl py-2.5 pl-3 pr-9 text-xs font-medium tabular-nums sm:text-sm"
                    >
                      {formatAllAccessDropdownLabel(term)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Authoritative USD + Converted PHP Price Breakdown */}
          <div className="mt-5 rounded-2xl border border-border/80 bg-muted/35 p-4 sm:p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="font-display text-3xl font-extrabold tracking-tight tabular-nums text-foreground sm:text-4xl">
                  {formatUSD(monthlyUsd)}
                </span>
                <span className="text-sm font-medium text-muted-foreground">/ mo per business</span>
                {selectedSpec.discountPct > 0 && (
                  <span className="text-sm font-semibold text-muted-foreground line-through tabular-nums">
                    {formatUSD(ALL_ACCESS_BASE_MONTHLY_USD)}
                  </span>
                )}
              </div>

              <div className="text-left sm:text-right">
                <p className="text-sm font-bold tabular-nums text-foreground">
                  {formatUSD(totalUsd)} USD total
                </p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {selectedSpec.label}
                  {savingsUsd > 0 ? ` · Save ${formatUSD(savingsUsd)} vs monthly` : ""}
                </p>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
              <span className="text-xs font-semibold text-muted-foreground">
                Estimated PHP checkout total
              </span>
              <div className="flex flex-wrap items-baseline gap-2 tabular-nums">
                {appliedPromo && (
                  <span className="text-xs font-semibold text-muted-foreground line-through">
                    {formatPHP(estimatedPhp)}
                  </span>
                )}
                <span className="font-display text-lg font-extrabold text-foreground">
                  {formatPHP(finalPhp)}
                </span>
                <span className="text-xs text-muted-foreground">(@ ₱{fxRate.toFixed(2)}/USD)</span>
              </div>
            </div>
          </div>

          {/* Optional Promo Code Input */}
          {hasBusiness && (
            <form onSubmit={handleApplyPromo} className="mt-4 space-y-1.5">
              <div className="flex flex-col gap-2 sm:flex-row">
                <label className="flex h-10 flex-1 items-center gap-2 rounded-xl border border-border bg-input-bg px-3 focus-within:ring-2 focus-within:ring-primary">
                  <Tag className="size-4 shrink-0 text-muted-foreground" />
                  <input
                    type="text"
                    value={promoInput}
                    onChange={(e) => setPromoInput(e.target.value)}
                    placeholder="Promo code (optional)"
                    className="w-full min-w-0 bg-transparent text-xs font-semibold uppercase text-foreground placeholder:normal-case placeholder:text-muted-foreground focus:outline-none"
                  />
                </label>
                <div className="flex shrink-0 gap-2">
                  <button
                    type="submit"
                    disabled={promoBusy || !promoInput.trim()}
                    className="h-10 shrink-0 whitespace-nowrap rounded-xl border border-border bg-card px-4 text-xs font-bold text-foreground hover:bg-muted disabled:opacity-50"
                  >
                    {promoBusy ? "Checking..." : "Apply"}
                  </button>
                  {appliedPromo && (
                    <button
                      type="button"
                      onClick={() => {
                        setAppliedPromo(null);
                        setPromoInput("");
                        setPromoError(null);
                      }}
                      className="grid size-10 shrink-0 place-items-center rounded-xl border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
                      aria-label="Remove promo code"
                    >
                      <X className="size-4" />
                    </button>
                  )}
                </div>
              </div>
              {appliedPromo && (
                <div className="space-y-0.5 text-xs tabular-nums">
                  <p className="font-semibold text-emerald-700 dark:text-emerald-400">
                    Code {appliedPromo.code} applied — {formatPHP(appliedPromo.discountAmount)} off
                    at checkout
                  </p>
                  {appliedPromo.minimumApplied && (
                    <p className="text-muted-foreground">
                      Minimum PayMongo checkout charge of ₱1.00 applies.
                    </p>
                  )}
                </div>
              )}
              {promoError && <p className="text-xs font-semibold text-destructive">{promoError}</p>}
            </form>
          )}

          {/* Checkout CTAs: Payment method dropdown with official logos + single primary button */}
          <div className="mt-5 space-y-3">
            {hasBusiness ? (
              <>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                    Payment Method / Gateway
                  </label>
                  <Select
                    value={paymentMethod}
                    onValueChange={(val) => setPaymentMethod(val as "paymongo" | "qrph" | "paypal")}
                  >
                    <SelectTrigger className="h-12 w-full rounded-2xl border-border bg-card px-4 text-sm font-bold">
                      <SelectValue placeholder="Select payment method" />
                    </SelectTrigger>
                    <SelectContent className="rounded-2xl border-border bg-popover p-1 shadow-lg">
                      <SelectItem
                        value="paymongo"
                        className="rounded-xl py-2.5 font-medium cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5">
                          <div className="grid size-7 shrink-0 place-items-center rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400">
                            <CreditCardIcon className="size-4" />
                          </div>
                          <div className="flex flex-col text-left">
                            <span className="font-bold text-foreground">PayMongo</span>
                            <span className="text-[11px] text-muted-foreground">
                              Credit/Debit Card, GCash, Maya, Bank Transfer
                            </span>
                          </div>
                        </div>
                      </SelectItem>
                      <SelectItem
                        value="qrph"
                        className="rounded-xl py-2.5 font-medium cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5">
                          <div className="grid size-7 shrink-0 place-items-center rounded-lg bg-purple-500/10 text-purple-600 dark:text-purple-400">
                            <QrCode className="size-4" />
                          </div>
                          <div className="flex flex-col text-left">
                            <span className="font-bold text-foreground">QR Ph</span>
                            <span className="text-[11px] text-muted-foreground">
                              Universal QR code (Any PH banking app or e-wallet)
                            </span>
                          </div>
                        </div>
                      </SelectItem>
                      <SelectItem
                        value="paypal"
                        className="rounded-xl py-2.5 font-medium cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5">
                          <div className="grid size-7 shrink-0 place-items-center rounded-lg bg-[#FFC439]/20 text-[#003087] dark:text-[#FFC439]">
                            <span className="font-extrabold italic text-xs">PP</span>
                          </div>
                          <div className="flex flex-col text-left">
                            <span className="font-bold text-foreground">PayPal</span>
                            <span className="text-[11px] text-muted-foreground">
                              Secure USD checkout via PayPal
                            </span>
                          </div>
                        </div>
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <PrimaryButton
                  disabled={submitting || isPaidCurrentTerm}
                  onClick={() => {
                    if (paymentMethod === "paymongo") {
                      handlePayMongoCheckout();
                    } else if (paymentMethod === "qrph") {
                      setQrOpen(true);
                    } else if (paymentMethod === "paypal") {
                      setPaypalOpen(true);
                    }
                  }}
                  className="w-full h-12"
                >
                  <Check className="size-4 shrink-0" />
                  <span className="whitespace-nowrap font-bold">
                    {submitting
                      ? "Starting checkout..."
                      : isPaidCurrentTerm
                        ? `Current plan (${selectedSpec.label})`
                        : paymentMethod === "paypal"
                          ? `Pay ${formatUSD(totalUsd)} via PayPal`
                          : paymentMethod === "qrph"
                            ? appliedPromo
                              ? `Pay ${formatPHP(finalPhp)} via QR Ph`
                              : `Pay ${formatUSD(totalUsd)} (${formatPHP(estimatedPhp)}) via QR Ph`
                            : appliedPromo
                              ? `Pay ${formatPHP(finalPhp)} via PayMongo`
                              : `Pay ${formatUSD(totalUsd)} (${formatPHP(estimatedPhp)}) via PayMongo`}
                  </span>
                </PrimaryButton>
              </>
            ) : (
              <PrimaryButton onClick={() => navigate({ to: "/auth" })} className="w-full h-12">
                <Check className="size-4 shrink-0" />
                <span>Start 14-day free trial</span>
              </PrimaryButton>
            )}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {hasBusiness
              ? "Pay via GCash, Maya, card, or bank transfer through PayMongo, or scan with any QR Ph app."
              : "14-day All-Access trial unlocks every tool immediately — no card required to explore."}
          </p>

          {/* Structured 24/24 Capabilities + Unlimited Quotas */}
          <div className="mt-6 space-y-4 border-t border-border/80 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-display text-sm font-extrabold text-foreground">
                Everything included in All-Access (24/24 features)
              </p>
              <span className="text-xs font-semibold text-muted-foreground">
                No hidden tiers or feature gates
              </span>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {ALL_ACCESS_CAPABILITY_GROUPS.map((group) => (
                <div
                  key={group.title}
                  className="rounded-2xl border border-border/70 bg-muted/25 p-3.5"
                >
                  <p className="text-xs font-bold tracking-wide text-foreground uppercase">
                    {group.title}
                  </p>
                  <ul className="mt-2.5 space-y-1.5">
                    {group.items.map((key) => (
                      <li
                        key={key}
                        className="flex items-center gap-2 text-xs font-medium text-muted-foreground"
                      >
                        <Check className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        <span>{FEATURE_LABEL[key] ?? key}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {LIMIT_KEYS.map((key) => (
                <div
                  key={key}
                  className="rounded-xl border border-border/70 bg-muted/25 px-3 py-2 text-center"
                >
                  <p className="text-[11px] font-medium text-muted-foreground">
                    {FEATURE_LABEL[key]}
                  </p>
                  <p className="mt-0.5 text-xs font-extrabold text-foreground">Unlimited</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {hasBusiness && state.businessId && (
        <>
          <PlanQrPhDialog
            businessId={state.businessId}
            planSlug={selectedTerm}
            planName={selectedSpec.name}
            termLabel={selectedSpec.label}
            usdTotal={totalUsd}
            promoCode={appliedPromo?.code}
            open={qrOpen}
            onOpenChange={setQrOpen}
            onPaid={() => {
              toast.success(`${selectedSpec.name} activated!`);
              sub.refetch();
              refresh();
            }}
          />
          <PlanPayPalDialog
            businessId={state.businessId}
            planSlug={selectedTerm}
            planName={selectedSpec.name}
            termLabel={selectedSpec.label}
            usdTotal={totalUsd}
            promoCode={appliedPromo?.code}
            open={paypalOpen}
            onOpenChange={setPaypalOpen}
            onPaid={() => {
              toast.success(`${selectedSpec.name} activated via PayPal!`);
              sub.refetch();
              refresh();
            }}
          />
        </>
      )}
    </PageStage>
  );
}

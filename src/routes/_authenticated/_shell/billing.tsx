import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Clock3,
  Lock,
  Receipt,
  ShieldCheck,
  Tag,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { OfficialPaymentLogo } from "@/components/payment-logos";
import { PlanManualGcashDialog } from "@/components/plan-manual-gcash-dialog";
import { PlanQrPhDialog } from "@/components/plan-qrph-dialog";
import { PlanPayPalDialog } from "@/components/plan-paypal-dialog";
import { InlineStatus, LedgerRow, LedgerSurface } from "@/components/financial-ui";
import {
  ActionBar,
  BackHeader,
  PageStage,
  PrimaryButton,
  ShopLoadingState,
} from "@/components/shop-ui";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { MIN_SUBSCRIPTION_PAYABLE_USD } from "@/lib/affiliate";
import { previewPromoCode } from "@/lib/affiliate.functions";
import {
  ACTIVE_CAPABILITY_COUNT,
  ALL_ACCESS_BASE_MONTHLY_USD,
  ALL_ACCESS_CAPABILITY_GROUPS,
  ALL_ACCESS_OTHER_TERMS,
  ALL_ACCESS_TRIAL_DAYS,
  DEFAULT_ALL_ACCESS_SLUG,
  DEFAULT_CHECKOUT_PAYMENT_METHOD,
  DEFAULT_USD_TO_PHP_FALLBACK,
  FEATURE_LABEL,
  LIMIT_DEFAULT_VALUES,
  LIMIT_KEYS,
  STATUS_LABEL,
  SUBSCRIPTION_RULES,
  convertUsdToPhp,
  formatAllAccessDropdownLabel,
  formatDate,
  formatLimitValue,
  formatMoney,
  formatPHP,
  formatUSD,
  isAllAccessSlug,
  resolvePlanUsdAmount,
  termSpecForSlug,
  type AllAccessSlug,
  type CheckoutPaymentMethod,
} from "@/lib/billing";
import {
  activateFreePromoSubscription,
  cancelSubscription,
  getBillingHistory,
  getManualGcashPaymentStatus,
  resumeSubscription,
} from "@/lib/billing.functions";
import { hasConfiguredSupabaseEnv } from "@/lib/env";
import {
  getLatestPreviewManualPaymentForBusiness,
  isPhilippinesBusinessCountry,
  MANUAL_GCASH_PLAN_NAME,
  MANUAL_GCASH_PRICE_PHP,
  MANUAL_GCASH_PROMO_SLUG,
} from "@/lib/manual-payments";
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
  usdDiscountAmount: number;
  usdFinalAmount: number;
  usdOriginalAmount: number;
  usdMinimumApplied?: boolean;
};

export function PlanAndBillingPage({
  externalPromoRequest = null,
}: {
  externalPromoRequest?: { code: string; seq: number } | null;
} = {}) {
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
  const [manualGcashOpen, setManualGcashOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<CheckoutPaymentMethod>(
    DEFAULT_CHECKOUT_PAYMENT_METHOD,
  );

  const [promoInput, setPromoInput] = useState("");
  const [promoBusy, setPromoBusy] = useState(false);
  const [appliedPromo, setAppliedPromo] = useState<PromoPreview | null>(null);
  const [promoError, setPromoError] = useState<string | null>(null);
  const [featuresOpen, setFeaturesOpen] = useState(false);

  const isPhEligible = useMemo(() => isPhilippinesBusinessCountry(state.country), [state.country]);

  useEffect(() => {
    if (!isPhEligible && paymentMethod === "manual_gcash") {
      setPaymentMethod(DEFAULT_CHECKOUT_PAYMENT_METHOD);
    }
  }, [isPhEligible, paymentMethod]);

  useEffect(() => {
    if (sub.hasActiveAccess && !sub.isTrialing && isAllAccessSlug(sub.plan?.slug)) {
      setSelectedTerm(sub.plan.slug);
    }
  }, [sub.hasActiveAccess, sub.isTrialing, sub.plan?.slug]);

  // Open the PayPal dialog automatically when returning from PayPal approval redirect,
  // and prefill any ?promo= query param shared in a promo link.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const successParam = params.get("paypal_success");
    const token = params.get("token");
    const cancelParam = params.get("paypal_cancel");
    const returnedPlan = params.get("plan");
    const promoParam = params.get("promo")?.trim().toUpperCase();

    if (promoParam) {
      setPromoInput(promoParam);
      if (paymentMethod === "manual_gcash") {
        setPaymentMethod(DEFAULT_CHECKOUT_PAYMENT_METHOD);
      }
    }

    if (successParam === "true" && token) {
      if (isAllAccessSlug(returnedPlan)) {
        setSelectedTerm(returnedPlan);
      }
      setPaymentMethod("paypal");
      setPaypalOpen(true);
    } else if (cancelParam === "true") {
      toast.info("PayPal checkout was cancelled.");
      window.history.replaceState({}, "", window.location.pathname);
    }
    // Run once on mount for URL redirect/prefill params.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const historyQuery = useQuery({
    queryKey: ["billing-history", state.businessId],
    enabled: !!state.businessId && view === "history",
    queryFn: async () => getBillingHistory({ data: { businessId: state.businessId! } }),
  });

  const manualGcashQuery = useQuery({
    queryKey: ["manual-gcash-status", state.businessId],
    enabled: !!state.businessId && isPhEligible,
    queryFn: async () => {
      if (!hasConfiguredSupabaseEnv()) {
        return getLatestPreviewManualPaymentForBusiness(state.businessId!);
      }
      return getManualGcashPaymentStatus({ data: { businessId: state.businessId! } });
    },
  });

  const fxRate = fxQuery.data?.rate ?? DEFAULT_USD_TO_PHP_FALLBACK;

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

  const finalUsd = appliedPromo ? appliedPromo.usdFinalAmount : totalUsd;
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
            usdDiscountAmount: res.usdDiscountAmount,
            usdFinalAmount: res.usdFinalAmount,
            usdOriginalAmount: res.usdOriginalAmount,
            usdMinimumApplied: res.usdMinimumApplied,
          });
          setPromoError(null);
        } else {
          setAppliedPromo(null);
          setPromoError(res.reason || "Promo does not apply to this term.");
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setAppliedPromo(null);
          setPromoError(
            err instanceof Error && err.message
              ? err.message
              : "Could not re-check promo code for this term. Please apply it again.",
          );
        }
      });
    return () => {
      cancelled = true;
    };
    // Re-evaluate only when selectedTerm or businessId changes for an already-applied code.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTerm, state.businessId]);

  const isFreePromo = Boolean(
    appliedPromo &&
    (appliedPromo.finalAmount <= 0 ||
      (appliedPromo.usdFinalAmount <= 0 && appliedPromo.minimumApplied)),
  );

  useEffect(() => {
    if (!externalPromoRequest) return;
    const clean = externalPromoRequest.code.trim().toUpperCase();
    if (!clean) return;
    setPromoInput(clean);
    setPromoError(null);
    if (paymentMethod === "manual_gcash") {
      setPaymentMethod(DEFAULT_CHECKOUT_PAYMENT_METHOD);
    }
    if (!state.businessId) {
      toast.success(`Promo ${clean} copied — sign in or start your free trial to apply it.`);
      return;
    }
    let cancelled = false;
    setPromoBusy(true);
    void previewPromoCode({
      data: { businessId: state.businessId, code: clean, planSlug: selectedTerm },
    })
      .then((res) => {
        if (cancelled) return;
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
          usdDiscountAmount: res.usdDiscountAmount,
          usdFinalAmount: res.usdFinalAmount,
          usdOriginalAmount: res.usdOriginalAmount,
          usdMinimumApplied: res.usdMinimumApplied,
        });
        toast.success(`Promo ${res.code} applied`);
      })
      .catch((err) => {
        if (!cancelled) {
          setPromoError(err instanceof Error ? err.message : "Could not check promo code.");
        }
      })
      .finally(() => {
        if (!cancelled) setPromoBusy(false);
      });
    return () => {
      cancelled = true;
    };
    // Trigger promo preview only when the header banner button dispatches a new request sequence.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalPromoRequest?.seq]);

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
        usdDiscountAmount: res.usdDiscountAmount,
        usdFinalAmount: res.usdFinalAmount,
        usdOriginalAmount: res.usdOriginalAmount,
        usdMinimumApplied: res.usdMinimumApplied,
      });
      toast.success(`Promo ${res.code} applied`);
    } catch (err) {
      setPromoError(err instanceof Error ? err.message : "Could not check promo code.");
    } finally {
      setPromoBusy(false);
    }
  }

  async function handleFreePromoActivation() {
    if (!state.businessId || !appliedPromo) return;
    setSubmitting(true);
    try {
      const res = await activateFreePromoSubscription({
        data: {
          businessId: state.businessId,
          planSlug: selectedTerm,
          promoCode: appliedPromo.code,
        },
      });
      if (!res.ok) {
        toast.error(res.reason || "Could not activate free plan.");
        return;
      }
      toast.success(`All-Access (${selectedSpec.label}) activated for free with ${res.promoCode}!`);
      setAppliedPromo(null);
      setPromoInput("");
      sub.refetch();
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not activate free plan.");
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
        <div className="rounded-2xl bg-card p-6 shadow-[var(--shadow-card)] ring-1 ring-border/70">
          <h2 className="font-display text-lg font-semibold text-foreground text-balance">
            Pause All-Access auto-renewal?
          </h2>
        </div>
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
          <LedgerSurface
            divided
            className="rounded-2xl border-0 shadow-[var(--shadow-card)] ring-1 ring-border/70"
          >
            {!hasRows ? (
              <div className="p-8 text-center">
                <h3 className="font-display text-base font-semibold text-foreground">
                  No billing history yet
                </h3>
              </div>
            ) : (
              <>
                {payments.map((p: Record<string, unknown>) => (
                  <LedgerRow
                    key={String(p.id)}
                    leading={<Receipt className="size-4" />}
                    title={
                      typeof p.description === "string" && p.description.trim()
                        ? p.description
                        : "All-Access payment"
                    }
                    subtitle={[
                      String(p.status ?? "paid"),
                      p.created_at
                        ? new Date(String(p.created_at)).toLocaleDateString("en-PH", {
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                          })
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    trailing={
                      <InlineStatus tone="nominal">
                        {formatMoney(Number(p.amount ?? 0), String(p.currency ?? "PHP"))}
                      </InlineStatus>
                    }
                  />
                ))}
                {events.map((ev: Record<string, unknown>) => (
                  <LedgerRow
                    key={String(ev.id)}
                    leading={<Receipt className="size-4" />}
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
                    trailing={<InlineStatus tone="accent">Recorded</InlineStatus>}
                  />
                ))}
              </>
            )}
          </LedgerSurface>
        )}

        {sub.subscription &&
          sub.hasActiveAccess &&
          !sub.isTrialing &&
          !sub.subscription.cancel_at_period_end && (
            <button
              type="button"
              onClick={() => setView("cancel")}
              className="w-full py-3 text-center text-xs font-semibold text-destructive hover:underline"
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
  let statusCopy = "$20/mo base USD after trial";
  if (hasBusiness) {
    if (sub.trialExpired || state.trialEnded) {
      statusHeadline = "Trial ended";
      statusCopy = "Activate a term to restore access";
    } else if (sub.isTrialing || state.planSlug === "all_access_trial") {
      statusHeadline = "All-Access trial";
      statusCopy = `${trialDaysLeft} day${trialDaysLeft === 1 ? "" : "s"} left`;
    } else if (sub.hasActiveAccess) {
      statusHeadline = sub.plan?.name ?? "All-Access active";
      statusCopy = sub.subscription?.cancel_at_period_end
        ? `Cancels on ${formatDate(sub.subscription?.current_period_end)}`
        : sub.subscription?.current_period_end
          ? `Active through ${formatDate(sub.subscription.current_period_end)}`
          : "Active";
    } else {
      statusHeadline = STATUS_LABEL[sub.status] ?? "Inactive";
      statusCopy = "Choose a term to unlock";
    }
  }

  const workspaceLocked = hasBusiness && !sub.hasActiveAccess;
  const isManualGcashSelected = hasBusiness && isPhEligible && paymentMethod === "manual_gcash";
  const latestManualRequest = manualGcashQuery.data ?? null;
  const hasPendingManual = latestManualRequest?.status === "pending";
  const standardAnnualPhp = convertUsdToPhp(216, fxRate);

  return (
    <PageStage size="wide">
      <BackHeader
        title="All-Access Plan & Billing"
        backTo={state.signedIn ? "/more" : "/"}
        right={
          hasBusiness ? (
            <button
              type="button"
              onClick={() => setView("history")}
              className="h-9 shrink-0 whitespace-nowrap rounded-xl border border-border bg-card px-3.5 text-xs font-semibold text-foreground shadow-[var(--shadow-card)] transition-colors hover:bg-muted"
            >
              Billing history
            </button>
          ) : undefined
        }
      />

      {workspaceLocked && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/40 bg-amber-50/70 px-4 py-3 text-amber-950 dark:bg-amber-500/10 dark:text-amber-200"
        >
          <Lock className="size-4 shrink-0 text-amber-700 dark:text-amber-400" />
          <span className="min-w-0 flex-1 text-sm font-semibold">
            {sub.trialExpired || state.trialEnded
              ? "Trial ended — view-only mode"
              : "Subscription expired — view-only mode"}
          </span>
        </div>
      )}

      {hasBusiness && latestManualRequest && latestManualRequest.status === "pending" && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-50/70 px-4 py-3 text-amber-950 dark:bg-amber-500/10 dark:text-amber-200"
        >
          <div className="flex min-w-0 items-start gap-3">
            <Clock3 className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" />
            <div className="min-w-0 space-y-0.5 text-xs tabular-nums">
              <span className="block text-sm font-semibold">
                Manual GCash payment awaiting verification
              </span>
              <span className="block opacity-90">
                Early Adopter Promo ({formatPHP(MANUAL_GCASH_PRICE_PHP)} · 1 Year) · Ref{" "}
                <strong className="font-mono">{latestManualRequest.referenceNumber}</strong> ·
                Submitted {formatDate(latestManualRequest.createdAt)}
              </span>
            </div>
          </div>
          <InlineStatus tone="warning">Pending review</InlineStatus>
        </div>
      )}

      {hasBusiness && latestManualRequest && latestManualRequest.status === "rejected" && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-foreground"
        >
          <div className="min-w-0 space-y-0.5 text-xs tabular-nums">
            <span className="block text-sm font-semibold text-destructive">
              Manual GCash proof declined (Ref {latestManualRequest.referenceNumber})
            </span>
            <span className="block text-muted-foreground">
              {latestManualRequest.rejectionReason || "Clearer receipt screenshot required."}
            </span>
          </div>
          {isPhEligible && (
            <button
              type="button"
              onClick={() => {
                setPaymentMethod("manual_gcash");
                setAppliedPromo(null);
                setPromoError(null);
                setManualGcashOpen(true);
              }}
              className="h-9 shrink-0 whitespace-nowrap rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted"
            >
              Submit new proof
            </button>
          )}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[0.78fr_1.22fr] lg:items-start">
        {/* Left column: Deep navy subscription status card matching Home */}
        <div className="shop-navy-card overflow-hidden !rounded-2xl divide-y divide-white/15">
          <div className="space-y-3.5 p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="block text-xs font-semibold text-white/75">
                  {hasBusiness ? "Workspace subscription" : "Every new business"}
                </span>
                <h2 className="mt-1 font-display text-xl font-bold tracking-tight text-white text-balance sm:text-2xl">
                  {statusHeadline}
                </h2>
                <span className="mt-1 block text-xs leading-relaxed text-white/75">
                  {statusCopy}
                </span>
              </div>
              {sub.subscription?.cancel_at_period_end && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleResume}
                  className="shrink-0 whitespace-nowrap rounded-xl border border-white/25 bg-white/10 px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  Resume
                </button>
              )}
            </div>

            <div className="h-2 w-full overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full bg-gold transition-all duration-300"
                style={{ width: `${trialPct}%` }}
              />
            </div>
          </div>

          {hasBusiness && sub.hasActiveAccess && (
            <div className="space-y-3 px-5 py-4 sm:px-6">
              {!sub.isTrialing && !sub.subscription?.cancel_at_period_end && (
                <div className="flex items-center justify-between text-xs text-white/75">
                  <span>Auto-renewal enabled</span>
                  <button
                    type="button"
                    onClick={() => setView("cancel")}
                    className="font-semibold text-white underline underline-offset-2 transition-colors hover:text-gold"
                  >
                    Cancel renewal
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => void navigate({ to: "/dashboard" })}
                className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-white px-4 text-sm font-bold text-navy shadow-sm transition duration-150 hover:bg-white/92 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white active:scale-[0.99]"
              >
                <span>{sub.isTrialing ? "Continue with 14-day trial" : "Go to workspace"}</span>
                <ArrowRight className="size-4 shrink-0" />
              </button>
            </div>
          )}
        </div>

        {/* Right column: Soft elevated rounded All-Access Plan Surface with deep navy header */}
        <div className="overflow-hidden rounded-2xl bg-card text-card-foreground shadow-[var(--shadow-card)] ring-1 ring-border/70 divide-y divide-border/80">
          <div className="shop-navy-card !rounded-none !border-0 !shadow-none p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-bold text-gold">
                  <ShieldCheck className="size-4 shrink-0" />
                  <span>
                    {isManualGcashSelected
                      ? "Philippines Early Adopter Promo · 1 Business"
                      : "Daraven All-Access · 1 Business / Subscription"}
                  </span>
                </div>
                <h2 className="mt-1 font-display text-xl font-bold text-white sm:text-2xl text-balance">
                  {isManualGcashSelected ? MANUAL_GCASH_PLAN_NAME : selectedSpec.name}
                </h2>
              </div>
              {isManualGcashSelected ? (
                <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-bold tabular-nums text-emerald-300">
                  Fixed ₱1,000 / 1 Year
                </span>
              ) : selectedSpec.discountPct > 0 ? (
                <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-bold tabular-nums text-emerald-300">
                  Save {selectedSpec.discountPct}% ({formatUSD(savingsUsd)})
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-bold text-gold">
                  14-day free trial included
                </span>
              )}
            </div>
          </div>

          {/* Plan Term Dropdown (or Locked 1-Year Early Adopter notice for Manual GCash) */}
          <div className="space-y-1.5 p-5 sm:px-6">
            {isManualGcashSelected ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3.5 py-2.5">
                <span className="min-w-0 text-xs font-semibold text-foreground">
                  1 Year Full All-Access · ₱1,000.00 PH Early Adopter
                </span>
                <button
                  type="button"
                  onClick={() => setPaymentMethod(DEFAULT_CHECKOUT_PAYMENT_METHOD)}
                  className="shrink-0 whitespace-nowrap text-xs font-semibold text-primary hover:underline"
                >
                  Change method
                </button>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="all-access-other-plans"
                    className="text-xs font-medium text-muted-foreground"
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
                    className="h-10 rounded-xl border-border bg-input-bg px-3 text-xs font-medium tabular-nums sm:text-sm"
                  >
                    <SelectValue placeholder="Other plans (3 mos – 5 yrs · up to 20% off)" />
                  </SelectTrigger>
                  <SelectContent className="rounded-xl">
                    {ALL_ACCESS_OTHER_TERMS.map((term) => (
                      <SelectItem
                        key={term.slug}
                        value={term.slug}
                        className="cursor-pointer rounded-lg py-2 pl-3 pr-9 text-xs font-medium tabular-nums sm:text-sm"
                      >
                        {formatAllAccessDropdownLabel(term)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </>
            )}
          </div>

          {/* Flat Pricing Breakdown */}
          {isManualGcashSelected ? (
            <div className="space-y-3 bg-muted/20 p-5 sm:px-6">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="font-display text-3xl font-semibold tracking-tight tabular-nums text-foreground sm:text-4xl">
                    {formatPHP(MANUAL_GCASH_PRICE_PHP)}
                  </span>
                  <span className="text-xs font-medium text-muted-foreground">
                    / year per business
                  </span>
                  {standardAnnualPhp > MANUAL_GCASH_PRICE_PHP && (
                    <span className="text-sm font-medium text-muted-foreground line-through tabular-nums">
                      {formatPHP(standardAnnualPhp)}
                    </span>
                  )}
                </div>

                <div className="text-left sm:text-right">
                  <span className="block text-sm font-semibold text-foreground tabular-nums">
                    {formatPHP(MANUAL_GCASH_PRICE_PHP)} total
                  </span>
                  <span className="block text-xs text-muted-foreground tabular-nums">
                    12 months full access · PH Early Adopter
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3 bg-muted/20 p-5 sm:px-6">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="font-display text-3xl font-semibold tracking-tight tabular-nums text-foreground sm:text-4xl">
                    {formatUSD(monthlyUsd)}
                  </span>
                  <span className="text-xs font-medium text-muted-foreground">
                    / mo per business
                  </span>
                  {selectedSpec.discountPct > 0 && (
                    <span className="text-sm font-medium text-muted-foreground line-through tabular-nums">
                      {formatUSD(ALL_ACCESS_BASE_MONTHLY_USD)}
                    </span>
                  )}
                </div>

                <div className="text-left sm:text-right">
                  <div className="flex flex-wrap items-baseline gap-2 tabular-nums sm:justify-end">
                    {appliedPromo && appliedPromo.usdDiscountAmount > 0 && (
                      <span className="text-xs font-medium text-muted-foreground line-through">
                        {formatUSD(totalUsd)}
                      </span>
                    )}
                    <span className="block text-sm font-semibold text-foreground">
                      {formatUSD(finalUsd)} USD total
                    </span>
                  </div>
                  <span className="block text-xs text-muted-foreground tabular-nums">
                    {selectedSpec.label}
                    {savingsUsd > 0 ? ` · Save ${formatUSD(savingsUsd)} vs monthly` : ""}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Promo & Checkout Controls */}
          <div className="space-y-4 p-5 sm:p-6">
            {hasBusiness && !isManualGcashSelected && (
              <form onSubmit={handleApplyPromo} className="space-y-1.5">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <label className="flex h-10 flex-1 items-center gap-2 rounded-lg border border-border bg-input-bg px-3 focus-within:ring-2 focus-within:ring-primary">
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
                      className="h-10 shrink-0 whitespace-nowrap rounded-lg border border-border bg-card px-4 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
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
                        className="grid size-10 shrink-0 place-items-center rounded-lg border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
                        aria-label="Remove promo code"
                      >
                        <X className="size-4" />
                      </button>
                    )}
                  </div>
                </div>
                {appliedPromo && (
                  <div className="space-y-0.5 text-xs tabular-nums">
                    <span className="block font-semibold text-emerald-700 dark:text-emerald-400">
                      Code {appliedPromo.code} applied —{" "}
                      {isFreePromo
                        ? "100% off (Free — no payment required)"
                        : `${
                            paymentMethod === "paypal"
                              ? formatUSD(appliedPromo.usdDiscountAmount)
                              : formatPHP(appliedPromo.discountAmount)
                          } off`}
                    </span>
                    {!isFreePromo &&
                      (paymentMethod === "paypal"
                        ? appliedPromo.usdMinimumApplied && (
                            <span className="block text-muted-foreground">
                              Minimum PayPal charge{" "}
                              {formatUSD(MIN_SUBSCRIPTION_PAYABLE_USD, { decimals: true })} applies.
                            </span>
                          )
                        : appliedPromo.minimumApplied && (
                            <span className="block text-muted-foreground">
                              Minimum QR Ph charge ₱1.00 applies.
                            </span>
                          ))}
                  </div>
                )}
                {promoError && (
                  <span className="block text-xs font-semibold text-destructive">{promoError}</span>
                )}
              </form>
            )}

            <div className="space-y-3">
              {hasBusiness ? (
                !isManualGcashSelected && isFreePromo ? (
                  <PrimaryButton
                    disabled={submitting || isPaidCurrentTerm}
                    onClick={handleFreePromoActivation}
                    className="h-12 w-full rounded-xl whitespace-nowrap font-semibold"
                  >
                    <Check className="size-4 shrink-0" />
                    {submitting
                      ? "Activating..."
                      : isPaidCurrentTerm
                        ? `Current plan (${selectedSpec.label})`
                        : `Activate ${selectedSpec.label} for free`}
                  </PrimaryButton>
                ) : (
                  <>
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                        Payment Method
                      </label>
                      <Select
                        value={paymentMethod}
                        onValueChange={(val) => {
                          const nextMethod = val as CheckoutPaymentMethod;
                          setPaymentMethod(nextMethod);
                          if (nextMethod === "manual_gcash") {
                            setSelectedTerm(MANUAL_GCASH_PROMO_SLUG);
                            setAppliedPromo(null);
                            setPromoError(null);
                          }
                        }}
                      >
                        <SelectTrigger className="h-auto min-h-12 w-full rounded-lg border-border bg-input-bg px-3.5 py-2 text-sm font-semibold whitespace-normal [&>span]:line-clamp-none [&>span]:flex [&>span]:min-w-0 [&>span]:flex-1">
                          <SelectValue placeholder="Select payment method" />
                        </SelectTrigger>
                        <SelectContent className="rounded-lg border-border bg-popover p-1">
                          <SelectItem
                            value="paypal"
                            className="cursor-pointer rounded-md py-2 font-medium"
                          >
                            <div className="flex items-center gap-3">
                              <OfficialPaymentLogo method="paypal" />
                              <span className="font-semibold text-foreground">PayPal</span>
                            </div>
                          </SelectItem>
                          <SelectItem
                            value="qrph"
                            className="cursor-pointer rounded-md py-2 font-medium"
                          >
                            <div className="flex items-center gap-3">
                              <OfficialPaymentLogo method="qrph" />
                              <span className="font-semibold text-foreground">QR Ph</span>
                            </div>
                          </SelectItem>
                          {isPhEligible && (
                            <SelectItem
                              value="manual_gcash"
                              className="cursor-pointer rounded-md py-2 font-medium"
                            >
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                                <OfficialPaymentLogo method="manual_gcash" />
                                <span className="font-semibold text-foreground">
                                  Manual GCash · PH Early Adopter (₱1,000/yr)
                                </span>
                              </div>
                            </SelectItem>
                          )}
                        </SelectContent>
                      </Select>
                    </div>

                    <PrimaryButton
                      disabled={
                        submitting || (isManualGcashSelected ? hasPendingManual : isPaidCurrentTerm)
                      }
                      onClick={() => {
                        if (paymentMethod === "manual_gcash") {
                          setManualGcashOpen(true);
                        } else if (paymentMethod === "qrph") {
                          setQrOpen(true);
                        } else {
                          setPaypalOpen(true);
                        }
                      }}
                      className="h-12 w-full rounded-xl whitespace-nowrap font-semibold"
                    >
                      <Check className="size-4 shrink-0" />
                      {submitting
                        ? "Starting checkout..."
                        : isManualGcashSelected
                          ? hasPendingManual
                            ? `Verification pending · Ref ${latestManualRequest?.referenceNumber}`
                            : `Pay ${formatPHP(MANUAL_GCASH_PRICE_PHP)} via Manual GCash`
                          : isPaidCurrentTerm
                            ? `Current plan (${selectedSpec.label})`
                            : paymentMethod === "paypal"
                              ? `Pay ${formatUSD(finalUsd)} via PayPal`
                              : appliedPromo
                                ? `Pay ${formatPHP(finalPhp)} via QR Ph`
                                : `Pay ${formatUSD(totalUsd)} (${formatPHP(estimatedPhp)}) via QR Ph`}
                    </PrimaryButton>
                  </>
                )
              ) : (
                <PrimaryButton
                  onClick={() => navigate({ to: "/auth" })}
                  className="h-12 w-full rounded-xl"
                >
                  <Check className="size-4 shrink-0" />
                  Start 14-day free trial
                </PrimaryButton>
              )}
            </div>
          </div>

          {/* Collapsible Current Modules, Quotas & Rules */}
          <div>
            <button
              type="button"
              aria-expanded={featuresOpen}
              onClick={() => setFeaturesOpen((open) => !open)}
              className="flex min-h-[48px] w-full cursor-pointer items-center justify-between gap-3 px-5 py-3.5 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary sm:px-6"
            >
              <span className="min-w-0 font-display text-sm font-semibold text-foreground">
                Included modules, quotas &amp; rules ({ACTIVE_CAPABILITY_COUNT} capabilities · 1
                business)
              </span>
              <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-primary">
                {featuresOpen ? "Hide" : "See all"}
                <ChevronDown
                  className={`size-4 transition-transform duration-150 ${featuresOpen ? "rotate-180" : ""}`}
                />
              </span>
            </button>

            {featuresOpen && (
              <div className="space-y-6 border-t border-border/80 bg-muted/15 p-5 sm:p-6">
                <div className="grid gap-6 sm:grid-cols-2">
                  {ALL_ACCESS_CAPABILITY_GROUPS.map((group) => (
                    <div key={group.title} className="space-y-2">
                      <div>
                        <h3 className="text-sm font-semibold text-foreground">{group.title}</h3>
                        {group.subtitle && (
                          <p className="mt-0.5 text-xs text-muted-foreground">{group.subtitle}</p>
                        )}
                      </div>
                      <ul className="space-y-1.5 border-t border-border pt-2">
                        {group.items.map((key) => (
                          <li
                            key={key}
                            className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground"
                          >
                            <Check className="mt-0.5 size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                            <span>{FEATURE_LABEL[key] ?? key}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>

                <dl className="grid grid-cols-2 divide-y divide-border overflow-hidden rounded-xl border border-border bg-card sm:grid-cols-4 sm:divide-x sm:divide-y-0">
                  {LIMIT_KEYS.map((key) => {
                    const effectiveLimit = sub.hasActiveAccess
                      ? sub.limit(key)
                      : LIMIT_DEFAULT_VALUES[key];
                    return (
                      <div key={key} className="px-3 py-3 text-center">
                        <dt className="text-xs text-muted-foreground">{FEATURE_LABEL[key]}</dt>
                        <dd className="mt-0.5 text-xs font-semibold tabular-nums text-foreground">
                          {formatLimitValue(key, effectiveLimit)}
                        </dd>
                      </div>
                    );
                  })}
                </dl>

                <div className="space-y-2 border-t border-border pt-4">
                  <h3 className="text-sm font-semibold text-foreground">
                    Subscription &amp; platform rules
                  </h3>
                  <ul className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
                    {SUBSCRIPTION_RULES.map((rule) => (
                      <li
                        key={rule.title}
                        className="text-xs leading-relaxed text-muted-foreground"
                      >
                        <span className="font-semibold text-foreground">{rule.title}:</span>{" "}
                        {rule.detail}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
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
            usdTotal={finalUsd}
            originalUsdTotal={totalUsd}
            promoCode={appliedPromo?.code}
            open={paypalOpen}
            onOpenChange={setPaypalOpen}
            onPaid={() => {
              toast.success(`${selectedSpec.name} activated via PayPal!`);
              sub.refetch();
              refresh();
            }}
          />
          {isPhEligible && (
            <PlanManualGcashDialog
              businessId={state.businessId}
              businessName={state.shopName || "Shop"}
              country={state.country}
              submittedByUserId={state.userEmail || null}
              submitterName={state.userName || null}
              submitterEmail={state.userEmail || null}
              open={manualGcashOpen}
              onOpenChange={setManualGcashOpen}
              onSubmitted={() => {
                void manualGcashQuery.refetch();
              }}
            />
          )}
        </>
      )}
    </PageStage>
  );
}

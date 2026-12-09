import { useQuery, useQueryClient } from "@tanstack/react-query";

import { db } from "@/lib/db";
import { useBusiness } from "@/lib/business-context";
import { hasConfiguredSupabaseEnv } from "@/lib/env";
import {
  ALL_ACCESS_TRIAL_DAYS,
  buildPreviewAllAccessCatalog,
  DEFAULT_USD_TO_PHP_FALLBACK,
  isAllAccessSlug,
  resolveAccess,
  type BillingSnapshot,
  type Entitlement,
  type FeatureKey,
  type LimitKey,
  type Plan,
  type ResolvedAccess,
  type Subscription,
} from "@/lib/billing";
import { ensurePublicAllAccessPlans, getPublicUsdToPhpRate } from "@/lib/billing.functions";

const PREVIEW_CATALOG = buildPreviewAllAccessCatalog();

function buildPreviewTrialSubscription(businessId: string): Subscription {
  const trialPlan = PREVIEW_CATALOG.plans[0];
  const now = new Date();
  const trialEnds = new Date(now.getTime() + ALL_ACCESS_TRIAL_DAYS * 86_400_000);
  return {
    id: `preview-sub-${businessId}`,
    business_id: businessId,
    plan_id: trialPlan.id,
    status: "trialing",
    paymongo_subscription_id: null,
    start_date: now.toISOString(),
    current_period_start: now.toISOString(),
    current_period_end: trialEnds.toISOString(),
    trial_ends_at: trialEnds.toISOString(),
    cancel_at_period_end: false,
    cancelled_at: null,
    pending_plan_id: null,
    pending_plan_effective_at: null,
    payment_method_brand: null,
    payment_method_last4: null,
    test_mode: true,
  };
}

export function usePlanCatalog() {
  return useQuery({
    queryKey: ["billing-plans"],
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      if (!hasConfiguredSupabaseEnv()) {
        return PREVIEW_CATALOG;
      }
      const [{ data: plans, error: pErr }, { data: ents, error: eErr }] = await Promise.all([
        db.from("subscription_plans").select("*").eq("status", "active").order("sort_order"),
        // Direct table reads are platform-admin only; signed-in users get the
        // shared plan feature list through this function.
        db.rpc("get_plan_entitlements"),
      ]);
      if (pErr) throw pErr;
      // Feature lists are only readable when signed in; public pages still show plans.
      if (eErr && !(plans ?? []).length) throw eErr;
      const resolvedPlans = (plans ?? []) as Plan[];
      const resolvedEnts = (ents ?? []) as Entitlement[];
      if (resolvedPlans.length === 0 || !resolvedPlans.some((p) => isAllAccessSlug(p.slug))) {
        try {
          const healed = await ensurePublicAllAccessPlans();
          if (healed.seeded && healed.plans.length > 0) {
            return {
              plans: healed.plans as Plan[],
              entitlements: healed.entitlements as Entitlement[],
            };
          }
        } catch {
          // Fall back to canonical All-Access preview catalog if server healing fails.
        }
        return PREVIEW_CATALOG;
      }
      return { plans: resolvedPlans, entitlements: resolvedEnts };
    },
  });
}

export function useUsdToPhpRate() {
  return useQuery({
    queryKey: ["fx-usd-php"],
    staleTime: 15 * 60 * 1000,
    queryFn: async () => {
      try {
        return await getPublicUsdToPhpRate();
      } catch {
        return {
          rate: DEFAULT_USD_TO_PHP_FALLBACK,
          source: "fallback" as const,
          fetchedAt: new Date().toISOString(),
        };
      }
    },
  });
}

/** Live subscription snapshot + resolved entitlements for the active business. */
export function useSubscription() {
  const { businessId } = useBusiness();
  const queryClient = useQueryClient();
  const catalog = usePlanCatalog();

  const subQuery = useQuery({
    queryKey: ["subscription", businessId],
    enabled: !!businessId,
    queryFn: async () => {
      if (!hasConfiguredSupabaseEnv()) {
        return businessId ? buildPreviewTrialSubscription(businessId) : null;
      }
      const { data, error } = await db
        .from("subscriptions")
        .select("*")
        .eq("business_id", businessId)
        .maybeSingle();
      if (error) throw error;
      return (data ?? null) as Subscription | null;
    },
  });

  const snapshot: BillingSnapshot = {
    plans: catalog.data?.plans ?? PREVIEW_CATALOG.plans,
    entitlements: catalog.data?.entitlements ?? PREVIEW_CATALOG.entitlements,
    subscription: subQuery.data ?? null,
  };

  const access: ResolvedAccess = resolveAccess(snapshot);

  return {
    ...access,
    snapshot,
    plans: snapshot.plans,
    subscription: snapshot.subscription,
    loading: catalog.isLoading || subQuery.isLoading,
    error: (catalog.error ?? subQuery.error) as Error | null,
    refetch: () => {
      void catalog.refetch();
      void subQuery.refetch();
      void queryClient.invalidateQueries({ queryKey: ["billing-history", businessId] });
    },
  };
}

/** True when the business's plan includes a capability. */
export function useEntitlement(key: FeatureKey) {
  const { can, loading } = useSubscription();
  return { allowed: can(key), loading };
}

/** Limit helper, e.g. useLimit("max_users") -> { max, reached }. */
export function useLimit(key: LimitKey, current: number) {
  const { limit, withinLimit, loading } = useSubscription();
  return { max: limit(key), reached: !withinLimit(key, current), loading };
}

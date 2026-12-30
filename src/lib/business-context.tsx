/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { db, type Row } from "@/lib/db";
import { hasConfiguredSupabaseEnv } from "@/lib/env";
import { resolveAuthUserWithOfflineFallback } from "@/lib/offline-resilience";
import {
  isLikelyOfflineError,
  isNavigatorOnline,
  loadLatestOfflineSnapshotForUser,
  loadOfflineAuthUser,
  loadOfflineWorkspaceSnapshot,
  patchOfflineWorkspaceSnapshot,
  saveOfflineAuthUser,
  withOfflineTimeout,
} from "@/lib/offline-store";
import { supabase } from "@/integrations/supabase/client";
import {
  getLocalPreviewAuthSession,
  loadLocalPreviewShop,
  PREVIEW_AUTH_CHANGED_EVENT,
  PREVIEW_AUTH_STORAGE_KEY,
  PREVIEW_BUSINESS_ID,
} from "@/lib/tax/local-fallback";
import {
  DEFAULT_SETTINGS,
  DEFAULT_PRODUCT_CAPABILITIES,
  defaultsForType,
  type BusinessSettings,
  type FeatureKey,
  type ProductCapability,
} from "@/lib/business-config";
import { isCapabilityEnabled } from "@/lib/capabilities";
import {
  BUSINESS_CHANGED_EVENT,
  BUSINESS_STORAGE_KEY,
  broadcastBusinessSwitch,
  evictTenantCaches,
} from "@/lib/tenant-isolation";

export type { AppRole } from "@/lib/permissions";
import type { AppRole } from "@/lib/permissions";

export type Membership = {
  id: string;
  role: AppRole;
  business_id: string;
  businesses: Row;
};

type Ctx = {
  loading: boolean;
  memberships: Membership[];
  business: Row | null;
  businessId: string | null;
  role: AppRole | null;
  canWrite: boolean;
  isAdmin: boolean;
  currency: string;
  userId: string | null;
  /** Resolved inventory configuration for the active business. */
  settings: BusinessSettings;
  /** Shorthand: is a capability enabled for the active business? */
  feature: (key: FeatureKey) => boolean;
  /** Is an optional product field switched on? */
  capability: (key: ProductCapability) => boolean;
  /** Setup wizard progress for the active business. */
  onboarding: Row | null;
  onboardingLoaded: boolean;
  switchBusiness: (id: string) => void;
  refresh: () => void;
  refreshSettings: () => void;
};

const BusinessContext = createContext<Ctx>({
  loading: true,
  memberships: [],
  business: null,
  businessId: null,
  role: null,
  canWrite: false,
  isAdmin: false,
  currency: "USD",
  userId: null,
  settings: DEFAULT_SETTINGS,
  feature: () => false,
  capability: () => false,
  onboarding: null,
  onboardingLoaded: false,
  switchBusiness: () => {},
  refresh: () => {},
  refreshSettings: () => {},
});

export function BusinessProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [userId, setUserId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    if (!hasConfiguredSupabaseEnv()) {
      const syncPreview = () => {
        const previewAuth = getLocalPreviewAuthSession();
        const localShop = loadLocalPreviewShop();
        setUserId(previewAuth.signedIn ? previewAuth.userId : null);
        setSelected(
          previewAuth.onboardingCompleted ? localShop.businessId || PREVIEW_BUSINESS_ID : null,
        );
        void queryClient.invalidateQueries({ queryKey: ["memberships"] });
        void queryClient.invalidateQueries({ queryKey: ["business-onboarding"] });
      };
      syncPreview();
      const handleStorage = (event: StorageEvent) => {
        if (event.key === PREVIEW_AUTH_STORAGE_KEY) syncPreview();
      };
      window.addEventListener(PREVIEW_AUTH_CHANGED_EVENT, syncPreview);
      window.addEventListener("storage", handleStorage);
      return () => {
        window.removeEventListener(PREVIEW_AUTH_CHANGED_EVENT, syncPreview);
        window.removeEventListener("storage", handleStorage);
      };
    }
    let active = true;
    const resolveUser = async () => {
      const resolved = await resolveAuthUserWithOfflineFallback({
        isOnline: isNavigatorOnline(),
        fetchUser: async () => {
          const { data, error } = await withOfflineTimeout(
            supabase.auth.getUser(),
            5500,
            "Business user check timed out",
          );
          if (error) throw error;
          return data.user
            ? {
                id: data.user.id,
                email: data.user.email ?? "",
                name: String((data.user.user_metadata?.full_name ?? data.user.email ?? "").trim()),
              }
            : null;
        },
        fetchSessionUser: async () => {
          const { data } = await withOfflineTimeout(
            supabase.auth.getSession(),
            3000,
            "Business session check timed out",
          );
          const u = data.session?.user;
          return u
            ? {
                id: u.id,
                email: u.email ?? "",
                name: String((u.user_metadata?.full_name ?? u.email ?? "").trim()),
              }
            : null;
        },
        loadCachedUser: loadOfflineAuthUser,
        saveCachedUser: saveOfflineAuthUser,
        isOfflineError: isLikelyOfflineError,
      });
      if (!active) return;
      setUserId(resolved.user?.id ?? null);
    };
    void resolveUser();
    setSelected(window.localStorage.getItem(BUSINESS_STORAGE_KEY));

    const handleBusinessChange = (event: Event) => {
      const detailId = (event as CustomEvent<{ businessId?: string }>).detail?.businessId;
      const next = detailId ?? window.localStorage.getItem(BUSINESS_STORAGE_KEY);
      if (next) setSelected(next);
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === BUSINESS_STORAGE_KEY && event.newValue) {
        setSelected(event.newValue);
      }
    };
    window.addEventListener(BUSINESS_CHANGED_EVENT, handleBusinessChange);
    window.addEventListener("storage", handleStorage);
    return () => {
      active = false;
      window.removeEventListener(BUSINESS_CHANGED_EVENT, handleBusinessChange);
      window.removeEventListener("storage", handleStorage);
    };
  }, [queryClient]);

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["memberships", userId],
    enabled: !!userId,
    queryFn: async () => {
      if (!hasConfiguredSupabaseEnv()) {
        const previewAuth = getLocalPreviewAuthSession();
        if (!previewAuth.signedIn || !previewAuth.onboardingCompleted) {
          return [] as Membership[];
        }
        const localShop = loadLocalPreviewShop();
        return [
          {
            id: "preview-membership-1",
            role: (previewAuth.role ?? "owner") as AppRole,
            business_id: localShop.businessId,
            businesses: {
              id: localShop.businessId,
              name: localShop.shopName,
              currency: localShop.currencyCode,
              type: "retail",
              address: localShop.address,
            },
          },
        ] as Membership[];
      }
      if (!isNavigatorOnline() && userId) {
        const snap = await loadLatestOfflineSnapshotForUser(userId);
        if (snap?.memberships) return snap.memberships as Membership[];
      }
      try {
        const { data, error } = await withOfflineTimeout(
          Promise.resolve(
            db
              .from("user_businesses")
              .select("id, role, business_id, businesses(*)")
              .eq("user_id", userId)
              .eq("status", "active"),
          ),
          6000,
          "Memberships query timed out",
        );
        if (error) throw error;
        const clean = ((data ?? []) as Membership[]).filter(
          (m) => m.businesses?.id && m.businesses?.status !== "deactivated",
        );
        const primaryBizId = clean[0]?.business_id;
        if (userId && primaryBizId) {
          void patchOfflineWorkspaceSnapshot({
            userId,
            businessId: selected ?? primaryBizId,
            memberships: clean,
          });
        }
        return clean;
      } catch (err) {
        if (isLikelyOfflineError(err) && userId) {
          const snap = await loadLatestOfflineSnapshotForUser(userId);
          if (snap?.memberships) return snap.memberships as Membership[];
        }
        throw err;
      }
    },
  });

  const memberships = useMemo(() => data ?? [], [data]);
  const active = useMemo(() => {
    if (!memberships.length) return null;
    return memberships.find((m) => m.business_id === selected) ?? memberships[0];
  }, [memberships, selected]);

  const businessId = active?.business_id ?? null;

  const { data: settingsRow, refetch: refetchSettings } = useQuery({
    queryKey: ["business-settings", businessId],
    enabled: !!businessId,
    queryFn: async () => {
      if (!hasConfiguredSupabaseEnv()) return null;
      if (!isNavigatorOnline() && userId && businessId) {
        const snap = await loadOfflineWorkspaceSnapshot(userId, businessId);
        if (snap && snap.settingsRow !== undefined) return (snap.settingsRow ?? null) as Row | null;
      }
      try {
        const { data, error } = await withOfflineTimeout(
          Promise.resolve(
            db.from("business_settings").select("*").eq("business_id", businessId).maybeSingle(),
          ),
          5500,
          "Settings query timed out",
        );
        if (error) throw error;
        const row = (data ?? null) as Row | null;
        if (userId && businessId) {
          void patchOfflineWorkspaceSnapshot({ userId, businessId, settingsRow: row });
        }
        return row;
      } catch (err) {
        if (isLikelyOfflineError(err) && userId && businessId) {
          const snap = await loadOfflineWorkspaceSnapshot(userId, businessId);
          if (snap && snap.settingsRow !== undefined)
            return (snap.settingsRow ?? null) as Row | null;
        }
        throw err;
      }
    },
  });

  const settings = useMemo<BusinessSettings>(() => {
    // Fall back to the recommended defaults for the business type until the
    // owner saves an explicit configuration.
    const base = {
      ...DEFAULT_SETTINGS,
      ...defaultsForType(active?.businesses?.type ?? "other"),
    } as BusinessSettings;
    return settingsRow ? ({ ...base, ...settingsRow } as BusinessSettings) : base;
  }, [settingsRow, active]);

  const capabilities = useMemo(() => {
    const stored = (settings.extra as Record<string, unknown> | undefined)?.[
      "product_capabilities"
    ];
    return { ...DEFAULT_PRODUCT_CAPABILITIES, ...((stored as Record<string, boolean>) ?? {}) };
  }, [settings]);

  const { data: onboardingRow, isFetched: onboardingLoaded } = useQuery({
    queryKey: ["business-onboarding", businessId],
    enabled: !!businessId,
    queryFn: async () => {
      if (!hasConfiguredSupabaseEnv()) {
        const previewAuth = getLocalPreviewAuthSession();
        return { business_id: businessId, completed: previewAuth.onboardingCompleted };
      }
      if (!isNavigatorOnline() && userId && businessId) {
        const snap = await loadOfflineWorkspaceSnapshot(userId, businessId);
        if (snap && snap.onboardingRow !== undefined) {
          return (snap.onboardingRow ?? null) as Row | null;
        }
      }
      try {
        const { data, error } = await withOfflineTimeout(
          Promise.resolve(
            db.from("business_onboarding").select("*").eq("business_id", businessId).maybeSingle(),
          ),
          5500,
          "Onboarding query timed out",
        );
        if (error) throw error;
        const row = (data ?? null) as Row | null;
        if (userId && businessId) {
          void patchOfflineWorkspaceSnapshot({ userId, businessId, onboardingRow: row });
        }
        return row;
      } catch (err) {
        if (isLikelyOfflineError(err) && userId && businessId) {
          const snap = await loadOfflineWorkspaceSnapshot(userId, businessId);
          if (snap && snap.onboardingRow !== undefined) {
            return (snap.onboardingRow ?? null) as Row | null;
          }
        }
        throw err;
      }
    },
  });

  const value: Ctx = {
    loading: isLoading || !userId,
    memberships,
    business: active?.businesses ?? null,
    businessId,
    role: active?.role ?? null,
    canWrite: !!active && active.role !== "auditor",
    isAdmin: active?.role === "owner" || active?.role === "admin",
    currency: active?.businesses?.currency ?? "USD",
    userId,
    settings,
    // Dependency-aware: a capability is usable only when its hard
    // prerequisites are enabled too (see src/lib/capabilities.ts).
    feature: (key: FeatureKey) => isCapabilityEnabled(settings, key),
    capability: (key: ProductCapability) => !!capabilities[key],
    onboarding: onboardingRow ?? null,
    onboardingLoaded: !!businessId && onboardingLoaded,
    switchBusiness: (id: string) => {
      if (!memberships.some((m) => m.business_id === id)) return;
      evictTenantCaches(queryClient, id);
      broadcastBusinessSwitch(id);
      setSelected(id);
    },
    refresh: () => void refetch(),
    refreshSettings: () => void refetchSettings(),
  };

  return <BusinessContext.Provider value={value}>{children}</BusinessContext.Provider>;
}

export const useBusiness = () => useContext(BusinessContext);

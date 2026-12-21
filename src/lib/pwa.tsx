/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { toast } from "sonner";

import { extractLoadedSameOriginAssetPaths } from "@/lib/offline-resilience";

export function formatOfflineBytes(bytes: number | null): string | null {
  if (bytes === null || !Number.isFinite(bytes) || bytes <= 0) return null;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[];
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
  prompt(): Promise<void>;
}

const CORE_ROUTES_TO_WARM = [
  "/",
  "/pricing",
  "/auth",
  "/auth/staff",
  "/cashier-home",
  "/dashboard",
  "/pos",
  "/stock",
  "/stock/add",
  "/stock/bulk",
  "/stock/barcodes",
  "/stock/count",
  "/money",
  "/more",
  "/customers",
  "/sales",
  "/expenses",
  "/invoices",
  "/tables",
  "/time-clock",
  "/attendance",
  "/employees",
  "/suppliers",
  "/purchase-orders",
  "/reports",
  "/daily-close",
  "/offline-queue",
  "/settings",
];

const LAST_PREPARED_STORAGE_KEY = "daraven:offline-last-prepared-at";

export type OfflineReadinessState = {
  status: "preparing" | "ready" | "partial" | "offline";
  cachedRouteCount: number;
  totalCoreRoutes: number;
  cachedAssetCount: number;
  lastPreparedAt: number | null;
  storageEstimateBytes: number | null;
  isPreparing: boolean;
};

const DEFAULT_READINESS: OfflineReadinessState = {
  status: "preparing",
  cachedRouteCount: 0,
  totalCoreRoutes: CORE_ROUTES_TO_WARM.length,
  cachedAssetCount: 0,
  lastPreparedAt: null,
  storageEstimateBytes: null,
  isPreparing: false,
};

export type PwaInstallOutcome = "accepted" | "dismissed" | "ios_tip" | "iframe_tip" | "manual_tip";

export type PwaInstallFallbackOutcome = "ios_tip" | "iframe_tip" | "manual_tip";

export function detectIsEmbeddedFrame(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function resolveFallbackInstallOutcome(env: {
  isIos: boolean;
  isEmbeddedFrame: boolean;
}): PwaInstallFallbackOutcome {
  if (env.isIos) return "ios_tip";
  if (env.isEmbeddedFrame) return "iframe_tip";
  return "manual_tip";
}

export function getInstallFallbackToastMessage(outcome: PwaInstallFallbackOutcome): string {
  if (outcome === "ios_tip") {
    return "Tap Share in Safari, then choose Add to Home Screen.";
  }
  if (outcome === "iframe_tip") {
    return "Open this app in a full browser tab to install it directly.";
  }
  return "Use your browser menu or address bar install icon to install the app.";
}

type PwaContextValue = {
  isOnline: boolean;
  isStandalone: boolean;
  isIos: boolean;
  isEmbeddedFrame: boolean;
  hasNativePrompt: boolean;
  canInstall: boolean;
  promptInstall: () => Promise<PwaInstallOutcome>;
  swReady: boolean;
  offlineReadiness: OfflineReadinessState;
  prepareForOffline: () => Promise<boolean>;
  refreshOfflineReadiness: () => Promise<void>;
};

const PwaContext = createContext<PwaContextValue>({
  isOnline: true,
  isStandalone: false,
  isIos: false,
  isEmbeddedFrame: false,
  hasNativePrompt: false,
  canInstall: true,
  promptInstall: async () => "manual_tip",
  swReady: false,
  offlineReadiness: DEFAULT_READINESS,
  prepareForOffline: async () => false,
  refreshOfflineReadiness: async () => {},
});

export function detectIsStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const mediaStandalone =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(display-mode: standalone)").matches;
  const navStandalone =
    typeof navigator !== "undefined" &&
    "standalone" in navigator &&
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  return mediaStandalone || navStandalone;
}

export function detectIsIosDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return /iPhone|iPad|iPod/i.test(ua) && !/CriOS|FxiOS|EdgiOS/i.test(ua);
}

export function PwaProvider({ children }: { children: ReactNode }) {
  // Match SSR defaults on initial render, then sync actual navigator.onLine / standalone state in useEffect.
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [isStandalone, setIsStandalone] = useState<boolean>(false);
  const [isIos, setIsIos] = useState<boolean>(false);
  const [isEmbeddedFrame, setIsEmbeddedFrame] = useState<boolean>(false);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [swReady, setSwReady] = useState(false);
  const [readinessMetrics, setReadinessMetrics] = useState<{
    cachedRouteCount: number;
    totalCoreRoutes: number;
    cachedAssetCount: number;
    lastPreparedAt: number | null;
    storageEstimateBytes: number | null;
    isPreparing: boolean;
  }>({
    cachedRouteCount: 0,
    totalCoreRoutes: CORE_ROUTES_TO_WARM.length,
    cachedAssetCount: 0,
    lastPreparedAt: null,
    storageEstimateBytes: null,
    isPreparing: false,
  });
  const prepareResolverRef = useRef<((ok: boolean) => void) | null>(null);
  const prepareTimeoutRef = useRef<number | null>(null);

  const updateStorageEstimate = useCallback(async () => {
    try {
      if (typeof navigator !== "undefined" && navigator.storage?.estimate) {
        const est = await navigator.storage.estimate();
        if (typeof est.usage === "number") {
          setReadinessMetrics((prev) => ({ ...prev, storageEstimateBytes: est.usage ?? null }));
        }
      }
    } catch {
      // Non-fatal
    }
  }, []);

  const refreshOfflineReadiness = useCallback(async () => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    try {
      const reg = await navigator.serviceWorker.ready;
      const target = reg.active || navigator.serviceWorker.controller;
      if (target) {
        target.postMessage({ type: "GET_CACHE_STATUS", routes: CORE_ROUTES_TO_WARM });
      }
    } catch {
      // Non-fatal
    }
    await updateStorageEstimate();
  }, [updateStorageEstimate]);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(LAST_PREPARED_STORAGE_KEY);
      if (raw) {
        const parsed = Number(raw);
        if (Number.isFinite(parsed) && parsed > 0) {
          setReadinessMetrics((prev) => ({ ...prev, lastPreparedAt: parsed }));
        }
      }
    } catch {
      // Ignore storage access errors
    }

    setIsOnline(
      typeof navigator === "undefined" || typeof navigator.onLine !== "boolean"
        ? true
        : navigator.onLine,
    );
    setIsStandalone(detectIsStandalone());
    setIsIos(detectIsIosDevice());
    setIsEmbeddedFrame(detectIsEmbeddedFrame());

    const sentAssets = new Set<string>();
    let flushTimer: number | null = null;
    const pendingAssets = new Set<string>();

    const postToActiveWorker = (
      message: Record<string, unknown>,
      worker?: ServiceWorker | null,
    ) => {
      if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
      const target = worker || navigator.serviceWorker.controller;
      if (target) {
        target.postMessage(message);
      }
    };

    const warmRoutesAndLoadedAssets = (worker?: ServiceWorker | null) => {
      if (typeof navigator === "undefined" || !navigator.onLine) return;
      const currentPath =
        typeof window !== "undefined" && window.location.pathname.startsWith("/")
          ? window.location.pathname
          : null;
      const routes = currentPath
        ? Array.from(new Set([currentPath, ...CORE_ROUTES_TO_WARM]))
        : CORE_ROUTES_TO_WARM;
      postToActiveWorker({ type: "WARM_MANIFEST" }, worker);
      postToActiveWorker({ type: "WARM_ROUTES", routes }, worker);

      if (
        typeof performance !== "undefined" &&
        typeof performance.getEntriesByType === "function"
      ) {
        const resourceUrls = performance.getEntriesByType("resource").map((entry) => entry.name);
        const assets = extractLoadedSameOriginAssetPaths(resourceUrls, window.location.origin);
        for (const asset of assets) {
          if (!sentAssets.has(asset)) {
            pendingAssets.add(asset);
          }
        }
        if (pendingAssets.size > 0) {
          const batch = Array.from(pendingAssets);
          pendingAssets.clear();
          for (const asset of batch) {
            sentAssets.add(asset);
          }
          postToActiveWorker({ type: "WARM_ASSETS", assets: batch }, worker);
        }
      }
    };

    const isDevServer = Boolean(import.meta.env?.DEV);

    const scheduleLoadedAssetWarm = () => {
      if (
        !navigator.onLine ||
        typeof navigator === "undefined" ||
        !("serviceWorker" in navigator)
      ) {
        return;
      }
      if (flushTimer !== null) {
        window.clearTimeout(flushTimer);
      }
      flushTimer = window.setTimeout(
        () => {
          flushTimer = null;
          void navigator.serviceWorker.ready
            .then((reg) => {
              warmRoutesAndLoadedAssets(reg.active || navigator.serviceWorker.controller);
            })
            .catch(() => {});
        },
        isDevServer ? 2500 : 300,
      );
    };

    const handleOnline = () => {
      setIsOnline(true);
      if ("serviceWorker" in navigator) {
        void navigator.serviceWorker.ready
          .then((reg) => warmRoutesAndLoadedAssets(reg.active))
          .catch(() => {});
      }
    };
    const handleOffline = () => setIsOnline(false);

    const handleBeforeInstall = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
    };

    const mediaQuery =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(display-mode: standalone)")
        : null;
    const handleDisplayChange = () => {
      setIsStandalone(detectIsStandalone());
    };

    const handleControllerChange = () => {
      sentAssets.clear();
      scheduleLoadedAssetWarm();
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleAppInstalled);
    window.addEventListener("load", scheduleLoadedAssetWarm);
    mediaQuery?.addEventListener?.("change", handleDisplayChange);

    let resourceObserver: PerformanceObserver | null = null;
    if (typeof PerformanceObserver === "function") {
      try {
        resourceObserver = new PerformanceObserver((list) => {
          const entries = list.getEntries().map((entry) => entry.name);
          const freshAssets = extractLoadedSameOriginAssetPaths(entries, window.location.origin);
          let hasNew = false;
          for (const asset of freshAssets) {
            if (!sentAssets.has(asset)) {
              pendingAssets.add(asset);
              hasNew = true;
            }
          }
          if (hasNew) {
            scheduleLoadedAssetWarm();
          }
        });
        resourceObserver.observe({ entryTypes: ["resource"] });
      } catch {
        resourceObserver = null;
      }
    }

    const handleSwMessage = (event: MessageEvent) => {
      const data = event.data as
        | {
            type?: string;
            cachedRouteCount?: number;
            totalCoreRoutes?: number;
            cachedAssetCount?: number;
            done?: boolean;
          }
        | undefined;
      if (!data || typeof data !== "object") return;
      if (data.type === "OFFLINE_WARM_PROGRESS" || data.type === "OFFLINE_CACHE_STATUS") {
        const cachedRouteCount = Number(data.cachedRouteCount ?? 0);
        const totalCoreRoutes = Math.max(
          1,
          Number(data.totalCoreRoutes ?? CORE_ROUTES_TO_WARM.length),
        );
        const cachedAssetCount = Number(data.cachedAssetCount ?? 0);
        const isDone = data.type === "OFFLINE_CACHE_STATUS" || Boolean(data.done);
        const isFullyReady = cachedRouteCount >= Math.max(1, totalCoreRoutes - 2);
        const nowTs = isDone && isFullyReady ? Date.now() : null;
        if (nowTs) {
          try {
            window.localStorage.setItem(LAST_PREPARED_STORAGE_KEY, String(nowTs));
          } catch {
            // Ignore storage errors
          }
        }
        setReadinessMetrics((prev) => ({
          ...prev,
          cachedRouteCount,
          totalCoreRoutes,
          cachedAssetCount,
          isPreparing: isDone ? false : true,
          lastPreparedAt: nowTs ?? prev.lastPreparedAt,
        }));
        if (isDone) {
          void updateStorageEstimate();
          if (prepareTimeoutRef.current !== null) {
            window.clearTimeout(prepareTimeoutRef.current);
            prepareTimeoutRef.current = null;
          }
          if (prepareResolverRef.current) {
            const resolve = prepareResolverRef.current;
            prepareResolverRef.current = null;
            resolve(cachedRouteCount > 0);
          }
        }
      }
    };

    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", handleSwMessage);
      navigator.serviceWorker.addEventListener("controllerchange", handleControllerChange);
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .then((reg) => {
          setSwReady(true);
          const target = reg.active || reg.waiting;
          if (target) {
            target.postMessage({ type: "GET_CACHE_STATUS", routes: CORE_ROUTES_TO_WARM });
          }
          if (!isDevServer) {
            warmRoutesAndLoadedAssets(target);
            void navigator.serviceWorker.ready
              .then((readyReg) => {
                warmRoutesAndLoadedAssets(readyReg.active);
                readyReg.active?.postMessage({
                  type: "GET_CACHE_STATUS",
                  routes: CORE_ROUTES_TO_WARM,
                });
              })
              .catch(() => {});
          } else {
            // In dev mode, warm gently after boot so initial module transforms aren't starved
            scheduleLoadedAssetWarm();
          }
          void updateStorageEstimate();
        })
        .catch(() => {
          // Non-fatal in environments restricting SW registration
        });
    }

    return () => {
      if (flushTimer !== null) {
        window.clearTimeout(flushTimer);
      }
      if (prepareTimeoutRef.current !== null) {
        window.clearTimeout(prepareTimeoutRef.current);
        prepareTimeoutRef.current = null;
      }
      resourceObserver?.disconnect();
      if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", handleSwMessage);
        navigator.serviceWorker.removeEventListener("controllerchange", handleControllerChange);
      }
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleAppInstalled);
      window.removeEventListener("load", scheduleLoadedAssetWarm);
      mediaQuery?.removeEventListener?.("change", handleDisplayChange);
    };
  }, [updateStorageEstimate]);

  const promptInstall = useCallback(async (): Promise<PwaInstallOutcome> => {
    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === "accepted") {
          toast.success("Installing Daraven app...");
          return "accepted";
        }
        return "dismissed";
      } catch {
        const fallback = resolveFallbackInstallOutcome({ isIos, isEmbeddedFrame });
        toast.info(getInstallFallbackToastMessage(fallback), { duration: 4500 });
        return fallback;
      } finally {
        setDeferredPrompt(null);
      }
    }
    const fallback = resolveFallbackInstallOutcome({ isIos, isEmbeddedFrame });
    toast.info(getInstallFallbackToastMessage(fallback), { duration: 4500 });
    return fallback;
  }, [deferredPrompt, isIos, isEmbeddedFrame]);

  const prepareForOffline = useCallback(async (): Promise<boolean> => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return false;
    if (!navigator.onLine) return false;
    setReadinessMetrics((prev) => ({ ...prev, isPreparing: true }));
    try {
      const reg = await navigator.serviceWorker.ready;
      const target = reg.active || navigator.serviceWorker.controller;
      if (!target) {
        setReadinessMetrics((prev) => ({ ...prev, isPreparing: false }));
        return false;
      }
      let assets: string[] = [];
      if (
        typeof performance !== "undefined" &&
        typeof performance.getEntriesByType === "function"
      ) {
        const resourceUrls = performance.getEntriesByType("resource").map((entry) => entry.name);
        assets = extractLoadedSameOriginAssetPaths(resourceUrls, window.location.origin);
      }
      return await new Promise<boolean>((resolve) => {
        prepareResolverRef.current = resolve;
        if (prepareTimeoutRef.current !== null) {
          window.clearTimeout(prepareTimeoutRef.current);
        }
        prepareTimeoutRef.current = window.setTimeout(() => {
          prepareTimeoutRef.current = null;
          setReadinessMetrics((prev) => ({ ...prev, isPreparing: false }));
          if (prepareResolverRef.current) {
            const done = prepareResolverRef.current;
            prepareResolverRef.current = null;
            done(false);
          }
        }, 45_000);
        target.postMessage({
          type: "WARM_ALL_NOW",
          routes: CORE_ROUTES_TO_WARM,
          assets,
        });
      });
    } catch {
      setReadinessMetrics((prev) => ({ ...prev, isPreparing: false }));
      return false;
    }
  }, []);

  const offlineReadiness = useMemo<OfflineReadinessState>(() => {
    const {
      cachedRouteCount,
      totalCoreRoutes,
      cachedAssetCount,
      lastPreparedAt,
      storageEstimateBytes,
      isPreparing,
    } = readinessMetrics;
    const threshold = Math.max(1, totalCoreRoutes - 2);
    const status: OfflineReadinessState["status"] = isPreparing
      ? "preparing"
      : !isOnline
        ? "offline"
        : cachedRouteCount >= threshold
          ? "ready"
          : cachedRouteCount > 0
            ? "partial"
            : "preparing";
    return {
      status,
      cachedRouteCount,
      totalCoreRoutes,
      cachedAssetCount,
      lastPreparedAt,
      storageEstimateBytes,
      isPreparing,
    };
  }, [isOnline, readinessMetrics]);

  const value = useMemo<PwaContextValue>(
    () => ({
      isOnline,
      isStandalone,
      isIos,
      isEmbeddedFrame,
      hasNativePrompt: Boolean(deferredPrompt),
      canInstall: !isStandalone,
      promptInstall,
      swReady,
      offlineReadiness,
      prepareForOffline,
      refreshOfflineReadiness,
    }),
    [
      isOnline,
      isStandalone,
      isIos,
      isEmbeddedFrame,
      deferredPrompt,
      promptInstall,
      swReady,
      offlineReadiness,
      prepareForOffline,
      refreshOfflineReadiness,
    ],
  );

  return <PwaContext.Provider value={value}>{children}</PwaContext.Provider>;
}

export function usePwa() {
  return useContext(PwaContext);
}

export function useOnlineStatus() {
  return useContext(PwaContext).isOnline;
}

export function usePWAInstall() {
  const ctx = useContext(PwaContext);
  return {
    canInstall: ctx.canInstall,
    hasNativePrompt: ctx.hasNativePrompt,
    isStandalone: ctx.isStandalone,
    isIos: ctx.isIos,
    isEmbeddedFrame: ctx.isEmbeddedFrame,
    promptInstall: ctx.promptInstall,
  };
}

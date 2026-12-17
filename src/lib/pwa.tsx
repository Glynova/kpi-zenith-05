/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { extractLoadedSameOriginAssetPaths } from "@/lib/offline-resilience";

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

type PwaContextValue = {
  isOnline: boolean;
  isStandalone: boolean;
  isIos: boolean;
  hasNativePrompt: boolean;
  canInstall: boolean;
  installGuideOpen: boolean;
  setInstallGuideOpen: (open: boolean) => void;
  promptInstall: () => Promise<"accepted" | "dismissed" | "guide">;
  swReady: boolean;
};

const PwaContext = createContext<PwaContextValue>({
  isOnline: true,
  isStandalone: false,
  isIos: false,
  hasNativePrompt: false,
  canInstall: true,
  installGuideOpen: false,
  setInstallGuideOpen: () => {},
  promptInstall: async () => "guide",
  swReady: false,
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
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installGuideOpen, setInstallGuideOpen] = useState(false);
  const [swReady, setSwReady] = useState(false);

  useEffect(() => {
    setIsOnline(
      typeof navigator === "undefined" || typeof navigator.onLine !== "boolean"
        ? true
        : navigator.onLine,
    );
    setIsStandalone(detectIsStandalone());
    setIsIos(detectIsIosDevice());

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
      flushTimer = window.setTimeout(() => {
        flushTimer = null;
        void navigator.serviceWorker.ready
          .then((reg) => {
            warmRoutesAndLoadedAssets(reg.active || navigator.serviceWorker.controller);
          })
          .catch(() => {});
      }, 300);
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
      setInstallGuideOpen(false);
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

    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("controllerchange", handleControllerChange);
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .then((reg) => {
          setSwReady(true);
          warmRoutesAndLoadedAssets(reg.active || reg.waiting);
          void navigator.serviceWorker.ready
            .then((readyReg) => warmRoutesAndLoadedAssets(readyReg.active))
            .catch(() => {});
        })
        .catch(() => {
          // Non-fatal in environments restricting SW registration
        });
    }

    return () => {
      if (flushTimer !== null) {
        window.clearTimeout(flushTimer);
      }
      resourceObserver?.disconnect();
      if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("controllerchange", handleControllerChange);
      }
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleAppInstalled);
      window.removeEventListener("load", scheduleLoadedAssetWarm);
      mediaQuery?.removeEventListener?.("change", handleDisplayChange);
    };
  }, []);

  const promptInstall = useCallback(async (): Promise<"accepted" | "dismissed" | "guide"> => {
    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === "accepted") {
          setDeferredPrompt(null);
          return "accepted";
        }
        return "dismissed";
      } catch {
        setInstallGuideOpen(true);
        return "guide";
      }
    }
    setInstallGuideOpen(true);
    return "guide";
  }, [deferredPrompt]);

  const value = useMemo<PwaContextValue>(
    () => ({
      isOnline,
      isStandalone,
      isIos,
      hasNativePrompt: Boolean(deferredPrompt),
      canInstall: !isStandalone,
      installGuideOpen,
      setInstallGuideOpen,
      promptInstall,
      swReady,
    }),
    [isOnline, isStandalone, isIos, deferredPrompt, installGuideOpen, promptInstall, swReady],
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
    installGuideOpen: ctx.installGuideOpen,
    setInstallGuideOpen: ctx.setInstallGuideOpen,
    promptInstall: ctx.promptInstall,
  };
}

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

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[];
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
  prompt(): Promise<void>;
}

const CORE_ROUTES_TO_WARM = [
  "/dashboard",
  "/pos",
  "/stock",
  "/money",
  "/more",
  "/customers",
  "/sales",
  "/expenses",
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
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === "undefined" || typeof navigator.onLine !== "boolean"
      ? true
      : navigator.onLine,
  );
  const [isStandalone, setIsStandalone] = useState<boolean>(() => detectIsStandalone());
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

    const handleOnline = () => setIsOnline(true);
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

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleAppInstalled);
    mediaQuery?.addEventListener?.("change", handleDisplayChange);

    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .then((reg) => {
          setSwReady(true);
          const worker = reg.active || reg.waiting || reg.installing;
          if (navigator.onLine && worker) {
            worker.postMessage({ type: "WARM_ROUTES", routes: CORE_ROUTES_TO_WARM });
          }
        })
        .catch(() => {
          // Non-fatal in environments restricting SW registration
        });
    }

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleAppInstalled);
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

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { AlertCircle } from "lucide-react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { NotFoundView } from "@/components/not-found-view";
import { PwaProvider } from "@/lib/pwa";
import { ThemeProvider } from "@/lib/theme";
import { GmailAuthProvider } from "@/lib/gmail-oauth";
import { ShopStoreProvider } from "@/lib/shop-store";
import {
  clearPersistedQueryCache,
  hydrateQueryClientFromOfflineStore,
  isNavigatorOnline,
  subscribeQueryClientOfflinePersistence,
} from "@/lib/offline-store";
import { Toaster } from "@/components/ui/sonner";
import { supabase } from "@/integrations/supabase/client";
import { isRecoveryCallbackUrl } from "@/lib/auth-flow-helpers";
import { clearNavigationHistory, recordNavigationVisit } from "@/lib/nav-history";

const CHUNK_RELOAD_STORAGE_KEY = "daraven-chunk-reload-at";
const CHUNK_RELOAD_COOLDOWN_MS = 15_000;

function isDynamicImportError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return /Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk [\w-]+ failed|ChunkLoadError|Unable to preload CSS/i.test(
    message,
  );
}

function tryGuardedChunkReload(): boolean {
  if (typeof window === "undefined") return false;
  if (!isNavigatorOnline()) return false;
  try {
    const raw = window.sessionStorage.getItem(CHUNK_RELOAD_STORAGE_KEY);
    const last = raw ? Number(raw) : 0;
    if (Number.isFinite(last) && Date.now() - last < CHUNK_RELOAD_COOLDOWN_MS) {
      return false;
    }
    window.sessionStorage.setItem(CHUNK_RELOAD_STORAGE_KEY, String(Date.now()));
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}

function ErrorComponent({ error, reset }: import("@tanstack/react-router").ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  const isChunkFailure = isDynamicImportError(error);
  const online = isNavigatorOnline();

  useEffect(() => {
    if (isChunkFailure && online) {
      if (tryGuardedChunkReload()) return;
    }
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error, isChunkFailure, online]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm rounded-[14px] border border-border bg-card p-8 text-center shadow-xs">
        <div className="mx-auto mb-4 grid size-14 place-items-center rounded-[10px] bg-destructive/12 text-destructive">
          <AlertCircle className="size-6" />
        </div>
        <h1 className="font-display text-2xl font-bold text-foreground">
          {!online && isChunkFailure
            ? "Screen not saved offline yet"
            : isChunkFailure
              ? "App update ready"
              : "Something went wrong"}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {!online && isChunkFailure
            ? "You're offline. Open your saved workspace or try again once connected."
            : isChunkFailure
              ? "A new app version is available. Reload to continue."
              : "Could not load this page. Try again or go home."}
        </p>
        <div className="mt-6 flex flex-col gap-2.5">
          {!online && isChunkFailure ? (
            <a
              href="/dashboard"
              className="inline-flex h-12 w-full items-center justify-center rounded-[10px] bg-primary px-5 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90"
            >
              Open saved workspace
            </a>
          ) : (
            <button
              onClick={() => {
                if (isChunkFailure) {
                  window.location.reload();
                  return;
                }
                router.invalidate();
                reset();
              }}
              className="inline-flex h-12 w-full items-center justify-center rounded-[10px] bg-primary px-5 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90"
            >
              {isChunkFailure ? "Reload app" : "Try again"}
            </button>
          )}
          <a
            href="/"
            className="inline-flex h-12 w-full items-center justify-center rounded-[10px] border border-border bg-card px-5 text-sm font-semibold text-foreground transition hover:bg-muted/60"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Daraven — Run your shop from your phone" },
      {
        name: "description",
        content:
          "Sell fast, track your stock, count your cash and stay ready for tax with Daraven.",
      },
      { name: "application-name", content: "Daraven" },
      { name: "theme-color", content: "#0f172a" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
      { name: "apple-mobile-web-app-title", content: "Daraven" },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "Daraven" },
      { property: "og:title", content: "Daraven ERP & POS — Offline POS, Inventory & Accounting" },
      {
        property: "og:description",
        content:
          "Sell fast offline, track FIFO/AVCO inventory, automate accounting, stay BIR CAS & tax ready, and connect verified suppliers with Daraven.",
      },
      { property: "og:image", content: "/og-share.jpg" },
      { property: "og:image:width", content: "1376" },
      { property: "og:image:height", content: "768" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "Daraven ERP & POS — Offline POS, Inventory & Accounting" },
      {
        name: "twitter:description",
        content:
          "Sell fast offline, track FIFO/AVCO inventory, automate accounting, and connect verified suppliers with Daraven.",
      },
      { name: "twitter:image", content: "/og-share.jpg" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "alternate", type: "text/plain", title: "Daraven LLM Index", href: "/llms.txt" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Montserrat:wght@500;600;700;800&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap",
      },
      { rel: "icon", type: "image/png", sizes: "32x32", href: "/favicon-32x32.png" },
      { rel: "icon", type: "image/png", sizes: "16x16", href: "/favicon-16x16.png" },
      { rel: "icon", type: "image/png", sizes: "512x512", href: "/favicon.png" },
      { rel: "shortcut icon", href: "/favicon.ico" },
      { rel: "apple-touch-icon", sizes: "180x180", href: "/apple-touch-icon.png" },
      { rel: "manifest", href: "/site.webmanifest" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundView,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="light" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body className="bg-background text-foreground">
        {children}
        <Scripts />
      </body>
    </html>
  );
}

const RESIZE_OBSERVER_GUARD_FLAG = "__daravenResizeObserverGuarded";

function isResizeObserverNoiseMessage(message: unknown): boolean {
  return (
    typeof message === "string" &&
    (message.includes("ResizeObserver loop completed with undelivered notifications") ||
      message.includes("ResizeObserver loop limit exceeded"))
  );
}

function installResizeObserverStabilityGuard() {
  if (typeof window === "undefined") return;
  const win = window as unknown as Record<string, unknown>;
  if (win[RESIZE_OBSERVER_GUARD_FLAG]) return;
  win[RESIZE_OBSERVER_GUARD_FLAG] = true;

  window.addEventListener(
    "error",
    (event: ErrorEvent) => {
      if (isResizeObserverNoiseMessage(event.message)) {
        event.stopImmediatePropagation();
        event.preventDefault();
      }
    },
    true,
  );

  if (typeof window.ResizeObserver === "function") {
    const NativeResizeObserver = window.ResizeObserver;
    class CoalescedResizeObserver extends NativeResizeObserver {
      private pending = new Map<Element, ResizeObserverEntry>();
      private rafId: number | null = null;
      private disconnected = false;

      constructor(callback: ResizeObserverCallback) {
        super((entries, observer) => {
          if (this.disconnected) return;
          for (const entry of entries) {
            this.pending.set(entry.target, entry);
          }
          if (this.rafId === null) {
            this.rafId = window.requestAnimationFrame(() => {
              this.rafId = null;
              if (this.disconnected || this.pending.size === 0) return;
              const batch = Array.from(this.pending.values());
              this.pending.clear();
              callback(batch, observer);
            });
          }
        });
      }

      observe(target: Element, options?: ResizeObserverOptions): void {
        this.disconnected = false;
        super.observe(target, options);
      }

      unobserve(target: Element): void {
        this.pending.delete(target);
        super.unobserve(target);
      }

      disconnect(): void {
        this.disconnected = true;
        this.pending.clear();
        if (this.rafId !== null) {
          window.cancelAnimationFrame(this.rafId);
          this.rafId = null;
        }
        super.disconnect();
      }
    }
    window.ResizeObserver = CoalescedResizeObserver;
  }
}

installResizeObserverStabilityGuard();

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();

  useEffect(() => {
    installResizeObserverStabilityGuard();
    const handlePreloadError = (event: Event) => {
      event.preventDefault();
      tryGuardedChunkReload();
    };
    window.addEventListener("vite:preloadError", handlePreloadError);
    return () => {
      window.removeEventListener("vite:preloadError", handlePreloadError);
    };
  }, []);

  useEffect(() => {
    void hydrateQueryClientFromOfflineStore(queryClient);
    const stopPersisting = subscribeQueryClientOfflinePersistence(queryClient);
    return () => {
      stopPersisting();
    };
  }, [queryClient]);

  useEffect(() => {
    const initialLocation = router.state.resolvedLocation ?? router.state.location;
    if (initialLocation) {
      recordNavigationVisit(initialLocation);
    }
    const unsubscribe = router.subscribe("onResolved", (event) => {
      recordNavigationVisit(event.toLocation);
    });
    return () => {
      unsubscribe();
    };
  }, [router]);

  useEffect(() => {
    const pathname = window.location.pathname;
    if (
      pathname !== "/reset-password" &&
      pathname !== "/auth/callback" &&
      isRecoveryCallbackUrl(window.location.search, window.location.hash)
    ) {
      window.location.replace(`/reset-password${window.location.search}${window.location.hash}`);
      return;
    }

    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") {
        if (window.location.pathname !== "/reset-password") {
          void router.navigate({ to: "/reset-password", replace: true });
        }
        return;
      }
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
      if (event === "SIGNED_IN" && session) {
        const marker = "daraven-login-logged";
        if (window.localStorage.getItem(marker) !== session.user.id) {
          window.localStorage.setItem(marker, session.user.id);
          void supabase.rpc("log_auth_event" as never, { _action: "LOGIN" } as never);
        }
      }
      if (event === "SIGNED_OUT") {
        window.localStorage.removeItem("daraven-login-logged");
        clearNavigationHistory();
        queryClient.clear();
        void clearPersistedQueryCache();
      }
      router.invalidate();
      if (event !== "SIGNED_OUT") queryClient.invalidateQueries();
    });
    return () => data.subscription.unsubscribe();
  }, [router, queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <PwaProvider>
          <GmailAuthProvider>
            <ShopStoreProvider>
              <Outlet />
              <Toaster position="top-center" />
            </ShopStoreProvider>
          </GmailAuthProvider>
        </PwaProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

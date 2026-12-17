import { useEffect, useRef, useState } from "react";
import { createFileRoute, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";

import { ShopLoadingState } from "@/components/shop-ui";
import { supabase } from "@/integrations/supabase/client";
import { isAdminRoutePathname } from "@/lib/admin-route-security";
import { BusinessProvider } from "@/lib/business-context";
import { hasConfiguredSupabaseEnv } from "@/lib/env";
import {
  resolveAuthUserWithOfflineFallback,
  shouldClearAuthOnStateChange,
} from "@/lib/offline-resilience";
import {
  clearOfflineAuthUser,
  isLikelyOfflineError,
  isNavigatorOnline,
  loadOfflineAuthUser,
  saveOfflineAuthUser,
  withOfflineTimeout,
} from "@/lib/offline-store";
import {
  isLocalPreviewAuthenticated,
  PREVIEW_AUTH_CHANGED_EVENT,
  PREVIEW_AUTH_STORAGE_KEY,
} from "@/lib/tax/local-fallback";

export const Route = createFileRoute("/_authenticated")({
  head: () => ({
    meta: [{ name: "robots", content: "noindex, nofollow" }],
  }),
  component: AuthenticatedLayout,
});

function toMinimalAuthUser(u: {
  id: string;
  email?: string | null;
  user_metadata?: Record<string, unknown>;
}) {
  return {
    id: u.id,
    email: u.email ?? "",
    name: String((u.user_metadata?.full_name ?? u.email ?? "").trim()),
  };
}

function AuthenticatedLayout() {
  const navigate = useNavigate();
  const location = useRouterState({ select: (s) => s.location });
  const locationRef = useRef(location);
  locationRef.current = location;
  const redirectingRef = useRef(false);
  const [authState, setAuthState] = useState<"checking" | "authorized" | "redirecting">("checking");

  useEffect(() => {
    let active = true;

    const redirectToLogin = () => {
      if (!active || redirectingRef.current) return;
      const current = locationRef.current;
      if (
        current.pathname.startsWith("/admin/login") ||
        current.pathname.startsWith("/affiliate/login") ||
        current.pathname.startsWith("/affiliate/signup") ||
        current.pathname.startsWith("/auth")
      ) {
        return;
      }
      redirectingRef.current = true;
      setAuthState("redirecting");
      if (current.pathname.startsWith("/admin")) {
        void navigate({
          to: "/admin/login",
          search: { redirect: current.href },
          replace: true,
        });
        return;
      }
      if (current.pathname.startsWith("/affiliate")) {
        void navigate({
          to: "/affiliate/login",
          search: { redirect: current.href },
          replace: true,
        });
        return;
      }
      void navigate({ to: "/auth", replace: true });
    };

    const verify = async () => {
      if (!hasConfiguredSupabaseEnv()) {
        if (isAdminRoutePathname(locationRef.current.pathname) || !isLocalPreviewAuthenticated()) {
          redirectToLogin();
          return;
        }
        redirectingRef.current = false;
        if (active) setAuthState("authorized");
        return;
      }

      const resolved = await resolveAuthUserWithOfflineFallback({
        isOnline: isNavigatorOnline(),
        fetchUser: async () => {
          const { data, error } = await withOfflineTimeout(
            supabase.auth.getUser(),
            5500,
            "Auth user check timed out",
          );
          if (error) throw error;
          return data.user ? toMinimalAuthUser(data.user) : null;
        },
        fetchSessionUser: async () => {
          const { data } = await withOfflineTimeout(
            supabase.auth.getSession(),
            3000,
            "Auth session check timed out",
          );
          return data.session?.user ? toMinimalAuthUser(data.session.user) : null;
        },
        loadCachedUser: loadOfflineAuthUser,
        saveCachedUser: saveOfflineAuthUser,
        isOfflineError: isLikelyOfflineError,
      });

      if (!active) return;
      if (resolved.user?.id) {
        redirectingRef.current = false;
        setAuthState("authorized");
        return;
      }
      redirectToLogin();
    };

    void verify();

    if (!hasConfiguredSupabaseEnv()) {
      const handlePreviewChange = () => {
        void verify();
      };
      const handleStorage = (event: StorageEvent) => {
        if (event.key === PREVIEW_AUTH_STORAGE_KEY) {
          void verify();
        }
      };
      window.addEventListener(PREVIEW_AUTH_CHANGED_EVENT, handlePreviewChange);
      window.addEventListener("storage", handleStorage);
      return () => {
        active = false;
        window.removeEventListener(PREVIEW_AUTH_CHANGED_EVENT, handlePreviewChange);
        window.removeEventListener("storage", handleStorage);
      };
    }

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (
        shouldClearAuthOnStateChange({
          event,
          hasSessionUser: Boolean(session?.user),
          isOnline: isNavigatorOnline(),
        })
      ) {
        void clearOfflineAuthUser();
        redirectToLogin();
      } else if (session?.user) {
        void saveOfflineAuthUser(toMinimalAuthUser(session.user));
        redirectingRef.current = false;
        setAuthState("authorized");
      }
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [navigate]);

  if (authState !== "authorized") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-5 py-7 sm:px-8">
        <ShopLoadingState
          label={authState === "redirecting" ? "Opening sign in..." : "Opening workspace..."}
        />
      </div>
    );
  }

  return (
    <BusinessProvider>
      <Outlet />
    </BusinessProvider>
  );
}

import { useEffect, useRef, useState } from "react";
import { createFileRoute, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";

import { ShopLoadingState } from "@/components/shop-ui";
import { supabase } from "@/integrations/supabase/client";
import { isAdminRoutePathname } from "@/lib/admin-route-security";
import { BusinessProvider } from "@/lib/business-context";
import { hasConfiguredSupabaseEnv } from "@/lib/env";
import {
  clearOfflineAuthUser,
  isLikelyOfflineError,
  isNavigatorOnline,
  loadOfflineAuthUser,
  saveOfflineAuthUser,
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
      try {
        if (isNavigatorOnline()) {
          const { data, error } = await supabase.auth.getUser();
          if (!active) return;
          if (!error && data.user) {
            const u = data.user;
            const metaName = String((u.user_metadata?.full_name ?? u.email ?? "").trim());
            void saveOfflineAuthUser({ id: u.id, email: u.email ?? "", name: metaName });
            redirectingRef.current = false;
            setAuthState("authorized");
            return;
          }
        }
        const { data: sessionRes } = await supabase.auth
          .getSession()
          .catch(() => ({ data: { session: null } }));
        if (!active) return;
        if (sessionRes.session?.user) {
          const u = sessionRes.session.user;
          const metaName = String((u.user_metadata?.full_name ?? u.email ?? "").trim());
          void saveOfflineAuthUser({ id: u.id, email: u.email ?? "", name: metaName });
          redirectingRef.current = false;
          setAuthState("authorized");
          return;
        }
        if (!isNavigatorOnline()) {
          const cachedUser = await loadOfflineAuthUser();
          if (!active) return;
          if (cachedUser?.id) {
            redirectingRef.current = false;
            setAuthState("authorized");
            return;
          }
        }
        redirectToLogin();
      } catch (err) {
        if (isLikelyOfflineError(err)) {
          const cachedUser = await loadOfflineAuthUser();
          if (!active) return;
          if (cachedUser?.id) {
            redirectingRef.current = false;
            setAuthState("authorized");
            return;
          }
        }
        redirectToLogin();
      }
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
      if (event === "SIGNED_OUT") {
        void clearOfflineAuthUser();
        redirectToLogin();
      } else if (!session && hasConfiguredSupabaseEnv() && isNavigatorOnline()) {
        redirectToLogin();
      } else if (session) {
        const u = session.user;
        const metaName = String((u.user_metadata?.full_name ?? u.email ?? "").trim());
        void saveOfflineAuthUser({ id: u.id, email: u.email ?? "", name: metaName });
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

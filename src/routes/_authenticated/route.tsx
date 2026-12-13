import { useEffect, useRef, useState } from "react";
import { createFileRoute, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";

import { ShopLoadingState } from "@/components/shop-ui";
import { supabase } from "@/integrations/supabase/client";
import { isAdminRoutePathname } from "@/lib/admin-route-security";
import { BusinessProvider } from "@/lib/business-context";
import { hasConfiguredSupabaseEnv } from "@/lib/env";

export const Route = createFileRoute("/_authenticated")({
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
        if (isAdminRoutePathname(locationRef.current.pathname)) {
          redirectToLogin();
          return;
        }
        if (active) setAuthState("authorized");
        return;
      }
      try {
        const { data, error } = await supabase.auth.getUser();
        if (!active) return;
        if (error || !data.user) {
          redirectToLogin();
          return;
        }
        redirectingRef.current = false;
        setAuthState("authorized");
      } catch {
        redirectToLogin();
      }
    };

    void verify();

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === "SIGNED_OUT" || (!session && hasConfiguredSupabaseEnv())) {
        redirectToLogin();
      } else if (session) {
        redirectingRef.current = false;
        setAuthState("authorized");
      }
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [navigate, location.pathname]);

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

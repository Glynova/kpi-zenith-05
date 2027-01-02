import { useEffect, useState } from "react";
import { createFileRoute, Outlet, useNavigate } from "@tanstack/react-router";

import { ShopLoadingState } from "@/components/shop-ui";
import { supabase } from "@/integrations/supabase/client";
import { BusinessProvider } from "@/lib/business-context";
import { hasConfiguredSupabaseEnv } from "@/lib/env";
import { isNavigatorOnline, loadOfflineAuthUser } from "@/lib/offline-store";
import { isLocalPreviewAuthenticated } from "@/lib/tax/local-fallback";

export const Route = createFileRoute("/_authenticated")({
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const navigate = useNavigate();
  const supabaseConfigured = hasConfiguredSupabaseEnv();
  const [ready, setReady] = useState(!supabaseConfigured);

  useEffect(() => {
    if (!supabaseConfigured) {
      if (!isLocalPreviewAuthenticated()) {
        void navigate({ to: "/auth", replace: true });
      }
      setReady(true);
      return;
    }

    let active = true;
    async function verify() {
      if (!isNavigatorOnline()) {
        const offlineUser = await loadOfflineAuthUser().catch(() => null);
        if (!active) return;
        if (!offlineUser?.id) {
          void navigate({ to: "/auth", replace: true });
          return;
        }
        setReady(true);
        return;
      }

      const { data } = await supabase.auth.getUser().catch(() => ({ data: { user: null } }));
      if (!active) return;
      if (!data.user) {
        const offlineUser = await loadOfflineAuthUser().catch(() => null);
        if (!active) return;
        if (!offlineUser?.id) {
          void navigate({ to: "/auth", replace: true });
          return;
        }
      }
      setReady(true);
    }

    void verify();
    return () => {
      active = false;
    };
  }, [supabaseConfigured, navigate]);

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <ShopLoadingState label="Opening workspace..." />
      </div>
    );
  }

  return (
    <BusinessProvider>
      <Outlet />
    </BusinessProvider>
  );
}

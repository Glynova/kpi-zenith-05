import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

import { supabase } from "@/integrations/supabase/client";
import { BusinessProvider } from "@/lib/business-context";
import { hasConfiguredSupabaseEnv } from "@/lib/env";
import { PREVIEW_AUTH_USER } from "@/lib/tax/local-fallback";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    if (!hasConfiguredSupabaseEnv()) {
      return { user: PREVIEW_AUTH_USER };
    }
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) {
      if (location.pathname.startsWith("/admin")) {
        throw redirect({ to: "/admin/login", search: { redirect: location.href } });
      }
      if (location.pathname.startsWith("/affiliate")) {
        throw redirect({ to: "/affiliate/login", search: { redirect: location.href } });
      }
      throw redirect({ to: "/auth" });
    }
    return { user: data.user };
  },

  component: () => (
    <BusinessProvider>
      <Outlet />
    </BusinessProvider>
  ),
});

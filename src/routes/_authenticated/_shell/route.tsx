import { useEffect } from "react";
import { createFileRoute, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { AppNavShell, ShopLoadingState } from "@/components/shop-ui";
import { useBusiness } from "@/lib/business-context";
import { canAccessRoute } from "@/lib/permissions";
import { useShopStore } from "@/lib/shop-store";
import { resolveStaffHomeRoute } from "@/lib/staff-auth";

export const Route = createFileRoute("/_authenticated/_shell")({
  component: Shell,
});

function Shell() {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { loading: shopLoading, state } = useShopStore();
  const { loading: bizLoading, role: bizRole } = useBusiness();

  const resolvedRole = bizRole ?? state.businessRole;
  const resolving = shopLoading || bizLoading;
  const blockedForRole = Boolean(
    !resolving && resolvedRole && !canAccessRoute(resolvedRole, pathname),
  );
  const fallbackRoute = resolvedRole ? resolveStaffHomeRoute(resolvedRole) : "/dashboard";

  useEffect(() => {
    if (!blockedForRole) return;
    void navigate({ to: fallbackRoute as never, replace: true });
  }, [blockedForRole, fallbackRoute, navigate]);

  if (resolving || blockedForRole) {
    return (
      <AppNavShell>
        <ShopLoadingState label="Opening workspace..." />
      </AppNavShell>
    );
  }

  return (
    <AppNavShell>
      <Outlet />
    </AppNavShell>
  );
}

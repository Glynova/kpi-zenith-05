import { useEffect } from "react";
import { createFileRoute, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { AppNavShell, ShopLoadingState } from "@/components/shop-ui";
import { isBillingRoutePath, shouldLockWorkspaceToBilling } from "@/lib/billing";
import { useShopStore } from "@/lib/shop-store";
import { useSubscription } from "@/lib/use-subscription";

export const Route = createFileRoute("/_authenticated/_shell")({
  component: Shell,
});

function Shell() {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { state, loading: shopLoading } = useShopStore();
  const sub = useSubscription();

  const checkingAccess = !isBillingRoutePath(pathname) && (shopLoading || sub.loading);
  const locked = shouldLockWorkspaceToBilling({
    businessId: state.businessId,
    loading: shopLoading || sub.loading || Boolean(sub.error),
    hasActiveAccess: sub.hasActiveAccess,
    pathname,
  });

  useEffect(() => {
    if (locked) {
      void navigate({ to: "/billing", replace: true });
    }
  }, [locked, navigate]);

  if (checkingAccess || locked) {
    return (
      <AppNavShell>
        <ShopLoadingState
          label={
            locked ? "Subscription required — opening Billing..." : "Checking workspace access..."
          }
        />
      </AppNavShell>
    );
  }

  return (
    <AppNavShell>
      <Outlet />
    </AppNavShell>
  );
}

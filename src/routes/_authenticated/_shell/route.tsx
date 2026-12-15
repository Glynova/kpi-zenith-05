import { createFileRoute, Outlet } from "@tanstack/react-router";
import { AppNavShell, ShopLoadingState } from "@/components/shop-ui";
import { useShopStore } from "@/lib/shop-store";

export const Route = createFileRoute("/_authenticated/_shell")({
  component: Shell,
});

function Shell() {
  const { loading: shopLoading } = useShopStore();

  if (shopLoading) {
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

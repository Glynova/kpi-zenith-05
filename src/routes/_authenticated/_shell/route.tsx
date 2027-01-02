import { createFileRoute, Outlet } from "@tanstack/react-router";
import { AppNavShell } from "@/components/shop-ui";

export const Route = createFileRoute("/_authenticated/_shell")({
  component: AuthenticatedShellLayout,
});

function AuthenticatedShellLayout() {
  return (
    <AppNavShell>
      <Outlet />
    </AppNavShell>
  );
}

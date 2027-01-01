import { createFileRoute, Outlet } from "@tanstack/react-router";

import { BusinessProvider } from "@/lib/business-context";

export const Route = createFileRoute("/_authenticated")({
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  return (
    <BusinessProvider>
      <Outlet />
    </BusinessProvider>
  );
}

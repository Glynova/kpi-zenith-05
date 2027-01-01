import { createFileRoute, Outlet } from "@tanstack/react-router";
import { Activity, Globe, Handshake, LayoutDashboard, MessageSquare, Store } from "lucide-react";

import { PortalShell, type PortalNavItem } from "@/components/portal-shell";

const ADMIN_NAV_ITEMS: PortalNavItem[] = [
  { title: "Overview", url: "/admin", icon: LayoutDashboard },
  { title: "Businesses", url: "/admin/businesses", icon: Store },
  { title: "Affiliates", url: "/admin/affiliates", icon: Handshake },
  { title: "Demo Requests", url: "/admin/demo-requests", icon: MessageSquare },
  { title: "Country Packs", url: "/admin/country-packs", icon: Globe },
  { title: "Activity", url: "/admin/activity", icon: Activity },
];

export const Route = createFileRoute("/_authenticated/admin")({
  component: AdminLayout,
});

function AdminLayout() {
  return (
    <PortalShell label="Admin" tone="admin" items={ADMIN_NAV_ITEMS}>
      <Outlet />
    </PortalShell>
  );
}

import { createFileRoute, Outlet } from "@tanstack/react-router";
import {
  Activity,
  Building2,
  Globe2,
  Handshake,
  LayoutDashboard,
  MessageSquare,
} from "lucide-react";

import { PortalShell, type PortalNavItem } from "@/components/portal-shell";
import { ADMIN_ROBOTS_META } from "@/lib/admin-route-security";

const ADMIN_NAV_ITEMS: PortalNavItem[] = [
  { title: "Overview", url: "/admin", icon: LayoutDashboard },
  { title: "Businesses", url: "/admin/businesses", icon: Building2 },
  { title: "Affiliates", url: "/admin/affiliates", icon: Handshake },
  { title: "Country Packs", url: "/admin/country-packs", icon: Globe2 },
  { title: "Demo Requests", url: "/admin/demo-requests", icon: MessageSquare },
  { title: "Activity", url: "/admin/activity", icon: Activity },
];

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({
    meta: [...ADMIN_ROBOTS_META],
  }),
  component: AdminPortalLayout,
});

function AdminPortalLayout() {
  return (
    <PortalShell label="Platform Admin" tone="admin" items={ADMIN_NAV_ITEMS}>
      <Outlet />
    </PortalShell>
  );
}

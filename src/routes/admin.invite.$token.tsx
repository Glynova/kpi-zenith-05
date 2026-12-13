import { createFileRoute, Navigate, redirect, useParams } from "@tanstack/react-router";

import { ADMIN_ROBOTS_META } from "@/lib/admin-route-security";

export const Route = createFileRoute("/admin/invite/$token")({
  head: () => ({
    meta: [{ title: "Daraven" }, ...ADMIN_ROBOTS_META.map((m) => ({ ...m }))],
  }),
  beforeLoad: ({ params }) => {
    throw redirect({
      to: "/admin/login",
      search: { invite: params.token },
      replace: true,
    });
  },
  component: AdminInviteRedirectPage,
});

function AdminInviteRedirectPage() {
  const { token } = useParams({ from: "/admin/invite/$token" });
  return <Navigate to="/admin/login" search={{ invite: token }} replace />;
}

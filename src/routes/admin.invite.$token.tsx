import { createFileRoute, Navigate, redirect, useParams } from "@tanstack/react-router";

export const Route = createFileRoute("/admin/invite/$token")({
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

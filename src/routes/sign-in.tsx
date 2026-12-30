import { createFileRoute, Navigate, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/sign-in")({
  beforeLoad: () => {
    throw redirect({ to: "/auth", search: { mode: "signin" }, replace: true });
  },
  component: () => <Navigate to="/auth" search={{ mode: "signin" }} replace />,
});

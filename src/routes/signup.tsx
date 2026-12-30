import { createFileRoute, Navigate, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/signup")({
  beforeLoad: () => {
    throw redirect({ to: "/auth", search: { mode: "signup" }, replace: true });
  },
  component: () => <Navigate to="/auth" search={{ mode: "signup" }} replace />,
});

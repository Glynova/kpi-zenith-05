import { createFileRoute, Navigate, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/website")({
  beforeLoad: () => {
    throw redirect({ to: "/", replace: true });
  },
  component: () => <Navigate to="/" replace />,
});

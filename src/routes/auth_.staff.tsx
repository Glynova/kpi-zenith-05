import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/auth_/staff")({
  beforeLoad: () => {
    throw redirect({ to: "/auth", search: { mode: "signin" }, replace: true });
  },
});

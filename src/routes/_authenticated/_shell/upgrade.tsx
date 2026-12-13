import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/_shell/upgrade")({
  beforeLoad: () => {
    throw redirect({ to: "/billing", replace: true });
  },
});

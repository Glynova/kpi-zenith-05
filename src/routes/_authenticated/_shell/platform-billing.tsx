import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/_shell/platform-billing")({
  beforeLoad: () => {
    throw redirect({ to: "/billing", replace: true });
  },
});

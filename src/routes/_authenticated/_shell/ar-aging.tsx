import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/_shell/ar-aging")({
  beforeLoad: () => {
    throw redirect({ to: "/receivables", replace: true });
  },
});

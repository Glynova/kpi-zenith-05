import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/_shell/variants")({
  beforeLoad: () => {
    throw redirect({ to: "/stock", replace: true });
  },
});

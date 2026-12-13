import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/_shell/open-day")({
  beforeLoad: () => {
    throw redirect({ to: "/pos", replace: true });
  },
});

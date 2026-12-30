import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/_shell/cash-drawer")({
  beforeLoad: () => {
    throw redirect({ to: "/daily-close", search: { tab: "cash" }, replace: true });
  },
});

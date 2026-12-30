import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/_shell/cash-flow")({
  beforeLoad: () => {
    throw redirect({ to: "/money", search: { view: "ledger" }, replace: true });
  },
});

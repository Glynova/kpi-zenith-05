import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/_shell/restock")({
  beforeLoad: () => {
    throw redirect({ to: "/stock", search: { filter: "low" }, replace: true });
  },
});

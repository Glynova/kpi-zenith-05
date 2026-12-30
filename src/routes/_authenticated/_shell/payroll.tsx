import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/_shell/payroll")({
  beforeLoad: () => {
    throw redirect({ to: "/attendance", replace: true });
  },
});

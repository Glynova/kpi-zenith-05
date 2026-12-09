import { createFileRoute } from "@tanstack/react-router";
import { PlanAndBillingPage } from "@/routes/_authenticated/_shell/billing";

export const Route = createFileRoute("/_authenticated/_shell/platform-billing")({
  component: PlanAndBillingPage,
});

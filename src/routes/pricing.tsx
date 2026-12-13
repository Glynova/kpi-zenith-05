import { createFileRoute } from "@tanstack/react-router";
import { PlanAndBillingPage } from "@/routes/_authenticated/_shell/billing";

export const Route = createFileRoute("/pricing")({
  component: () => (
    <div className="public-jakarta min-h-screen bg-background px-5 py-7 sm:px-8 sm:py-9 md:px-10">
      <PlanAndBillingPage />
    </div>
  ),
});

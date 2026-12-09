import { createFileRoute } from "@tanstack/react-router";
import { OwedToYouPage } from "@/routes/_authenticated/_shell/receivables";

export const Route = createFileRoute("/_authenticated/_shell/ar-aging")({
  component: OwedToYouPage,
});

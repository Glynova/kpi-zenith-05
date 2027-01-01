import { createFileRoute } from "@tanstack/react-router";

import { DaravenLandingPage } from "@/components/landing/daraven-landing-page";

export const Route = createFileRoute("/inventory-management-software-philippines")({
  component: PhilippinesLandingPage,
});

function PhilippinesLandingPage() {
  return <DaravenLandingPage region="philippines" />;
}

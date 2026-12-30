import { createFileRoute } from "@tanstack/react-router";

import { DaravenLandingPage } from "@/components/landing/daraven-landing-page";

export const Route = createFileRoute("/solutions/pos")({
  component: () => <DaravenLandingPage region="global" />,
});

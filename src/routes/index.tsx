import { createFileRoute } from "@tanstack/react-router";
import { DaravenLandingPage } from "@/components/landing/daraven-landing-page";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Daraven — Supply chain ecosystem and dropshipping network" },
      {
        name: "description",
        content:
          "Daraven connects verified suppliers, dropshipping sellers and logistics partners in one ecosystem with built-in POS, inventory management and accounting.",
      },
    ],
  }),
  component: HomeLandingPage,
});

function HomeLandingPage() {
  return <DaravenLandingPage />;
}

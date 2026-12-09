import { createFileRoute } from "@tanstack/react-router";
import { TermsAndPrivacyPage } from "@/routes/terms";

export const Route = createFileRoute("/privacy")({
  component: () => <TermsAndPrivacyPage initialTab="privacy" />,
});

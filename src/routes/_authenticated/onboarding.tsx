import { createFileRoute } from "@tanstack/react-router";
import { SetupWizardPage } from "@/routes/_authenticated/setup";

export const Route = createFileRoute("/_authenticated/onboarding")({
  component: SetupWizardPage,
});

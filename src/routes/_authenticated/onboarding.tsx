import { createFileRoute } from "@tanstack/react-router";
import { normalizeNewBusinessFlag } from "@/lib/auth-flow-helpers";
import { SetupWizardPage } from "@/routes/_authenticated/setup";

export const Route = createFileRoute("/_authenticated/onboarding")({
  validateSearch: (search: Record<string, unknown>): { new?: string } => {
    const cleanNew = normalizeNewBusinessFlag(search.new);
    return cleanNew ? { new: cleanNew } : {};
  },
  component: SetupWizardPage,
});

import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { StoreTaxSetupHub, type StoreTaxSetupTab } from "@/components/store-tax-setup-hub";

export const Route = createFileRoute("/_authenticated/_shell/settings_/store-tax")({
  validateSearch: (search: Record<string, unknown>): { tab?: StoreTaxSetupTab } => ({
    tab:
      search.tab === "profile" || search.tab === "receipt" || search.tab === "compliance"
        ? (search.tab as StoreTaxSetupTab)
        : undefined,
  }),
  component: StoreTaxSettingsPage,
});

function StoreTaxSettingsPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  return (
    <StoreTaxSetupHub initialTab={search.tab} onBack={() => void navigate({ to: "/settings" })} />
  );
}

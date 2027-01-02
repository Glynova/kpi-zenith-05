import { createFileRoute, useNavigate } from "@tanstack/react-router";

import { StoreTaxSetupHub, type StoreTaxSetupTab } from "@/components/store-tax-setup-hub";

export const Route = createFileRoute("/_authenticated/_shell/settings_/store-tax")({
  validateSearch: (search: Record<string, unknown>): { tab?: StoreTaxSetupTab } => ({
    tab:
      search.tab === "profile" || search.tab === "receipt" || search.tab === "compliance"
        ? search.tab
        : undefined,
  }),
  component: StoreTaxSettingsPage,
});

function StoreTaxSettingsPage() {
  const { tab } = Route.useSearch();
  const navigate = useNavigate();

  return (
    <div className="shop-page-gutter">
      <StoreTaxSetupHub
        initialTab={tab ?? "profile"}
        onBack={() => void navigate({ to: "/settings" })}
        onTabChange={(next) =>
          void navigate({
            to: "/settings/store-tax",
            search: { tab: next },
            replace: true,
          })
        }
      />
    </div>
  );
}

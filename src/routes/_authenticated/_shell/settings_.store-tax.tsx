import { createFileRoute, useNavigate } from "@tanstack/react-router";

import { PageStage } from "@/components/shop-ui";
import { StoreTaxSetupHub, type StoreTaxSetupTab } from "@/components/store-tax-setup-hub";

export type StoreTaxRouteTab = "profile" | "receipt" | "numbering";

function normalizeRouteTab(raw?: string): StoreTaxRouteTab {
  if (raw === "receipt" || raw === "shop") return "receipt";
  if (raw === "numbering" || raw === "compliance" || raw === "bir" || raw === "tax") {
    return "numbering";
  }
  return "profile";
}

function toRouteTab(tab: StoreTaxSetupTab): StoreTaxRouteTab {
  return tab === "compliance" ? "numbering" : tab;
}

export const Route = createFileRoute("/_authenticated/_shell/settings_/store-tax")({
  validateSearch: (search: Record<string, unknown>): { tab?: string } => ({
    tab: typeof search.tab === "string" ? search.tab : undefined,
  }),
  component: StoreTaxSetupRoutePage,
});

function StoreTaxSetupRoutePage() {
  const navigate = useNavigate();
  const { tab } = Route.useSearch();
  const activeTab = normalizeRouteTab(tab);

  return (
    <PageStage size="wide">
      <StoreTaxSetupHub
        initialTab={activeTab}
        onBack={() => void navigate({ to: "/settings" })}
        onTabChange={(next) => {
          void navigate({
            to: "/settings/store-tax" as never,
            search: { tab: toRouteTab(next) } as never,
            replace: true,
          });
        }}
      />
    </PageStage>
  );
}

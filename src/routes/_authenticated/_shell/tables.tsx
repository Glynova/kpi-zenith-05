import { createFileRoute, useNavigate } from "@tanstack/react-router";

import { BackHeader, PageStage, ShopLoadingState } from "@/components/shop-ui";
import { TablesProductionWorkspace } from "@/components/tables-production-workspace";
import { useShopStore } from "@/lib/shop-store";

export const Route = createFileRoute("/_authenticated/_shell/tables")({
  validateSearch: (search: Record<string, unknown>): { tab?: "tables" | "production" } =>
    search.tab === "production" ? { tab: "production" } : {},
  component: TablesPage,
});

function TablesPage() {
  const navigate = useNavigate();
  const { tab: searchTab } = Route.useSearch();
  const { loading, state } = useShopStore();
  const isCashier = state.businessRole === "cashier";

  if (loading) {
    return (
      <PageStage size="wide">
        <BackHeader title="Tables" backTo={isCashier ? "/cashier-home" : "/pos"} />
        <ShopLoadingState label="Loading tables..." />
      </PageStage>
    );
  }

  return (
    <TablesProductionWorkspace
      backLabel={isCashier ? "Cashier Home" : "Sell register"}
      initialTab={searchTab === "production" ? "production" : "tables"}
      onBack={() => navigate({ to: isCashier ? "/cashier-home" : "/more" })}
      onGoToSell={() => navigate({ to: "/pos" })}
      onChargeTable={(tbl) => navigate({ to: "/pos", search: { tableId: tbl.id } as never })}
    />
  );
}

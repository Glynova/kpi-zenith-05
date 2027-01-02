import { createFileRoute } from "@tanstack/react-router";

import { StockCatalogView } from "@/components/stock-catalog-view";

export const Route = createFileRoute("/_authenticated/_shell/stock")({
  component: StockPage,
});

function StockPage() {
  return <StockCatalogView />;
}

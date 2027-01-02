import { createFileRoute } from "@tanstack/react-router";
import { StockCatalogView } from "@/components/stock-catalog-view";

export const Route = createFileRoute("/_authenticated/_shell/stock")({
  validateSearch: (search: Record<string, unknown>): { filter?: string; tab?: string } => ({
    filter: typeof search.filter === "string" ? search.filter : undefined,
    tab: typeof search.tab === "string" ? search.tab : undefined,
  }),
  component: StockPage,
});

function StockPage() {
  return <StockCatalogView />;
}

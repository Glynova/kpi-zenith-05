import { createFileRoute } from "@tanstack/react-router";
import { StockCatalogView } from "@/components/stock-catalog-view";

export type StockSearch = {
  filter?: "all" | "low";
  tab?: "all" | "low";
};

export const Route = createFileRoute("/_authenticated/_shell/stock")({
  validateSearch: (search: Record<string, unknown>): StockSearch => ({
    ...(search.filter === "low" || search.filter === "all" ? { filter: search.filter } : {}),
    ...(search.tab === "low" || search.tab === "all" ? { tab: search.tab } : {}),
  }),
  head: () => ({
    meta: [
      { title: "Stock — Daraven" },
      {
        name: "description",
        content: "Track what is on your shelves, low-stock alerts, prices, and stock tools.",
      },
      { property: "og:title", content: "Stock — Daraven" },
      {
        property: "og:description",
        content: "Track what is on your shelves, low-stock alerts, prices, and stock tools.",
      },
    ],
  }),
  component: StockCatalogView,
});

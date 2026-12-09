import { createFileRoute } from "@tanstack/react-router";
import { StockCatalogView } from "@/components/stock-catalog-view";

export const Route = createFileRoute("/_authenticated/_shell/stock")({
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

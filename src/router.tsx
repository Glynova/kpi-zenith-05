import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { ShopLoadingState } from "@/components/shop-ui";
import { routeTree } from "./routeTree.gen";

function DefaultPendingView() {
  return (
    <div className="min-h-[40vh] w-full bg-background px-4 py-6 sm:px-6">
      <ShopLoadingState label="Loading page..." />
    </div>
  );
}

export const getRouter = () => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        networkMode: "offlineFirst",
        staleTime: 30_000,
        gcTime: 24 * 60 * 60 * 1000,
        retry: (failureCount) =>
          typeof navigator !== "undefined" && !navigator.onLine ? false : failureCount < 2,
      },
      mutations: {
        networkMode: "offlineFirst",
      },
    },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreload: "intent",
    defaultPreloadDelay: 50,
    defaultPreloadStaleTime: 0,
    defaultPendingMs: 250,
    defaultPendingMinMs: 200,
    defaultPendingComponent: DefaultPendingView,
  });

  return router;
};

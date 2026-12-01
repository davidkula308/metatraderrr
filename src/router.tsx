import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { SAVED_GC_TIME } from "./lib/app/saved-data";

export const getRouter = () => {
  // One client per request: a module-level QueryClient leaks cached data between SSR requests.
  // Kept long enough for the saved-on-device copy to outlive a closed app.
  const queryClient = new QueryClient({ defaultOptions: { queries: { gcTime: SAVED_GC_TIME } } });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    // Lets Query own freshness; set caching defaults on the QueryClient, not the router.
    defaultPreloadStaleTime: 0,
  });

  return router;
};

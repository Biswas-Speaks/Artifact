import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider, createRouter } from "@tanstack/react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { routeTree } from "./routeTree.gen";
import "./styles.css";
import { installLimitInterceptor } from "./lib/limits";
import { installActivityTracker } from "./lib/activity";
import { PageLoader } from "./components/loading/BrandLoader";
import { BILLING_CHANGED } from "./lib/checkout";

// Any "limit reached" API answer opens the shared upgrade dialog.
installLimitInterceptor();
// Feeds the top progress bar.
installActivityTracker();

const queryClient = new QueryClient();
// After a purchase, every cached query (usage, limits, lists) is refetched.
window.addEventListener(BILLING_CHANGED, () => { void queryClient.invalidateQueries(); });

const router = createRouter({
  routeTree,
  context: { queryClient },
  defaultPreload: "intent",
  // Code-split pages show the brand loader (only if loading takes > 300 ms).
  defaultPendingComponent: () => <PageLoader />,
  defaultPendingMs: 300,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

const root = document.getElementById("root");
if (!root) throw new Error("Root element not found");

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} context={{ queryClient }} />
    </QueryClientProvider>
  </StrictMode>,
);

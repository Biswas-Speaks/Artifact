import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider, createRouter } from "@tanstack/react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { routeTree } from "./routeTree.gen";
import "./styles.css";
import { installLimitInterceptor } from "./lib/limits";
import { BILLING_CHANGED } from "./lib/checkout";

// Any "limit reached" API answer opens the shared upgrade dialog.
installLimitInterceptor();

const queryClient = new QueryClient();
// After a purchase, every cached query (usage, limits, lists) is refetched.
window.addEventListener(BILLING_CHANGED, () => { void queryClient.invalidateQueries(); });

const router = createRouter({
  routeTree,
  context: { queryClient },
  defaultPreload: "intent",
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

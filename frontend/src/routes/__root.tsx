import {
  createRootRouteWithContext,
  Outlet,
  Link,
  useRouterState,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { QueryClient } from "@tanstack/react-query";
import { Nav } from "../components/Nav";
import { Footer } from "../components/Footer";
import { AuthProvider } from "../lib/auth";
import { LimitReachedDialog } from "../components/billing/LimitReachedDialog";
import { TopProgress } from "../components/loading/TopProgress";
import { MiniNote } from "../components/notes/MiniNote";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <svg viewBox="0 0 220 160" className="mx-auto mb-2 w-56" aria-hidden="true" fill="none">
          <circle cx="110" cy="82" r="34" fill="color-mix(in srgb, var(--accent) 20%, transparent)" stroke="var(--accent)" strokeWidth="3" />
          <ellipse cx="110" cy="82" rx="62" ry="16" stroke="#e84fb0" strokeWidth="3" strokeDasharray="6 8" />
          <g className="bl-orbit" style={{ transformOrigin: "110px 82px", animationDuration: "5s" }}>
            <circle cx="48" cy="82" r="6" fill="#f59e0b" />
          </g>
          <path className="limit-spark" d="M176 26 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3z" fill="#e84fb0" />
          <path className="limit-spark" d="M36 118 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2z" fill="var(--accent)" />
        </svg>
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error }: ErrorComponentProps) {
  console.error(error);
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong. Try refreshing or head back home.
        </p>
        <div className="mt-6">
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
  component: RootComponent,
});

function RootComponent() {
  const pathname = useRouterState({ select: s => s.location.pathname });
  // Editor is a full-screen app — no chrome around it
  // Full-screen apps: artifact editor, diagram editor, shared diagram view, device sign-in.
  const isEditor = pathname.startsWith("/editor/") || pathname.startsWith("/diagram/") || pathname.startsWith("/d/");

  return (
    <AuthProvider>
      <TopProgress />
      {!isEditor && <Nav />}
      <main>
        <Outlet />
      </main>
      {!isEditor && <Footer />}
      <LimitReachedDialog />
      <MiniNote />
    </AuthProvider>
  );
}

import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState, useCallback } from "react";
import { Search, BookOpen } from "lucide-react";

export const Route = createFileRoute("/library")({ component: LibraryPage });

interface LibraryPost {
  id: string;
  slug: string;
  title: string;
  excerpt: string | null;
  banner_url: string | null;
  tags: string[];
  created_at: string;
}

// ── Skeleton card ─────────────────────────────────────────────────────────
function SkeletonCard() {
  return (
    <div className="animate-pulse overflow-hidden rounded-2xl border border-border bg-card">
      <div className="aspect-video w-full bg-secondary" />
      <div className="p-5">
        <div className="mb-2 h-4 w-3/4 rounded bg-secondary" />
        <div className="mb-4 space-y-1.5">
          <div className="h-3 w-full rounded bg-secondary" />
          <div className="h-3 w-5/6 rounded bg-secondary" />
        </div>
        <div className="flex gap-2">
          <div className="h-5 w-14 rounded-full bg-secondary" />
          <div className="h-5 w-10 rounded-full bg-secondary" />
        </div>
      </div>
    </div>
  );
}

// ── Post card ─────────────────────────────────────────────────────────────
function PostCard({ post }: { post: LibraryPost }) {
  return (
    <Link
      to="/library/$slug"
      params={{ slug: post.slug }}
      className="group overflow-hidden rounded-2xl border border-border bg-card transition-all duration-300 hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-lg hover:shadow-accent/5"
    >
      {post.banner_url ? (
        <div className="aspect-video w-full overflow-hidden bg-secondary">
          <img
            src={post.banner_url}
            alt={post.title}
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
        </div>
      ) : (
        <div className="flex aspect-video w-full items-center justify-center bg-secondary">
          <BookOpen size={32} className="text-muted-foreground/40" />
        </div>
      )}
      <div className="p-5">
        <h3 className="font-display text-lg font-semibold leading-tight group-hover:text-accent transition-colors">
          {post.title}
        </h3>
        {post.excerpt && (
          <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{post.excerpt}</p>
        )}
        {post.tags.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-1.5">
            {post.tags.map((tag) => (
              <span
                key={tag}
                className="rounded-full border border-border px-2.5 py-0.5 font-mono text-[10px] text-muted-foreground"
              >
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>
    </Link>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────
function LibraryPage() {
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [posts, setPosts] = useState<LibraryPost[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  // Set page title
  useEffect(() => {
    document.title = "Library — Biswa Artifacts";
  }, []);

  // Debounce search input 300ms
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), 300);
    return () => clearTimeout(timer);
  }, [query]);

  // Fetch posts when debounced query changes
  const fetchPosts = useCallback(async (q: string) => {
    setLoading(true); setError("");
    try {
      const url = q ? `/api/library?q=${encodeURIComponent(q)}` : "/api/library";
      const res = await fetch(url, { credentials: "include" });
      if (res.ok) {
        const data = (await res.json()) as { posts?: LibraryPost[] };
        setPosts(data.posts ?? []);
      } else { throw new Error('Library is temporarily unavailable. Please retry.'); }
    } catch {
      setError('Library is temporarily unavailable. Please retry.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchPosts(debouncedQuery);
  }, [debouncedQuery, fetchPosts]);

  return (
    <div className="min-h-screen bg-background">
      {error && <div role="alert" className="p-6">{error} <button className="underline" onClick={() => void fetchPosts(debouncedQuery)}>Retry</button></div>}
      {/* Header */}
      <div className="border-b border-border bg-background/80 backdrop-blur-sm">
        <div className="mx-auto max-w-6xl px-6 py-16">
          <p className="font-mono text-[11px] tracking-[0.35em] text-accent">LIBRARY</p>
          <h1 className="mt-4 font-display text-4xl font-bold leading-tight tracking-tight md:text-6xl">
            Learn. Explore. Build.
          </h1>
          <p className="mt-5 text-lg text-muted-foreground">
            Guides, tutorials, and resources for builders.
          </p>

          {/* Search bar */}
          <div className="relative mt-8 max-w-xl">
            <Search
              size={16}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search posts…"
              className="w-full rounded-xl border border-input bg-background py-3 pl-10 pr-4 text-sm outline-none transition-all focus:border-accent focus:ring-2 focus:ring-accent/30"
            />
          </div>
        </div>
      </div>

      {/* Grid */}
      <div className="mx-auto max-w-6xl px-6 py-12">
        {loading ? (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <SkeletonCard key={i} />
            ))}
          </div>
        ) : posts.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border py-24 text-center">
            <BookOpen size={40} className="mb-4 text-muted-foreground/40" />
            <p className="font-display text-xl font-semibold">
              {debouncedQuery ? "No posts found" : "No posts yet"}
            </p>
            <p className="mt-2 text-sm text-muted-foreground">
              {debouncedQuery
                ? `No results for "${debouncedQuery}". Try a different search term.`
                : "Check back soon — posts will appear here when published."}
            </p>
            {debouncedQuery && (
              <button
                onClick={() => setQuery("")}
                className="mt-4 rounded-lg border border-border px-4 py-2 text-sm text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground"
              >
                Clear search
              </button>
            )}
          </div>
        ) : (
          <>
            {debouncedQuery && (
              <p className="mb-6 text-sm text-muted-foreground">
                {posts.length} result{posts.length !== 1 ? "s" : ""} for &ldquo;{debouncedQuery}&rdquo;
              </p>
            )}
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {posts.map((post) => (
                <PostCard key={post.id} post={post} />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

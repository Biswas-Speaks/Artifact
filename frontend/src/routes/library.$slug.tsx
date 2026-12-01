import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowLeft, CalendarDays, FileQuestion } from "lucide-react";

export const Route = createFileRoute("/library/$slug")({ component: LibraryPostPage });

interface LibraryPostDetail {
  id: string;
  slug: string;
  title: string;
  excerpt: string | null;
  banner_url: string | null;
  tags: string[];
  html_content: string;
  created_at: string;
  updated_at: string;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function LibraryPostPage() {
  const { slug } = Route.useParams();
  const [post, setPost] = useState<LibraryPostDetail | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    document.title = post ? `${post.title} — Biswa Library` : "Library — Biswa Artifacts";
  }, [post]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setNotFound(false); setError("");
    (async () => {
      try {
        const res = await fetch(`/api/library/${encodeURIComponent(slug)}`, {
          credentials: "include",
        });
        if (cancelled) return;
        if (res.status === 404) {
          setNotFound(true);
          setPost(null);
        } else if (res.ok) {
          const data = (await res.json()) as { post: LibraryPostDetail };
          setPost(data.post);
        } else { setError('Unable to load this post. Please retry.'); }
      } catch {
        if (!cancelled) setError("Unable to load this post. Please retry.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [slug, retry]);

  if (loading) {
    return (
      <div className="min-h-screen bg-background">
        <div className="mx-auto max-w-4xl px-6 py-16">
          <div className="animate-pulse">
            <div className="mb-4 h-6 w-24 rounded bg-secondary" />
            <div className="mb-6 aspect-video w-full rounded-2xl bg-secondary" />
            <div className="mb-3 h-10 w-3/4 rounded bg-secondary" />
            <div className="mb-8 h-3 w-1/2 rounded bg-secondary" />
            <div className="h-[60vh] w-full rounded-2xl bg-secondary" />
          </div>
        </div>
      </div>
    );
  }

  if (error) return <div role="alert" className="px-6 py-24">{error} <button className="underline" onClick={() => setRetry(n => n + 1)}>Retry</button></div>;
  if (notFound || !post) {
    return (
      <div className="flex min-h-[70vh] flex-col items-center justify-center px-6 py-16 text-center">
        <FileQuestion size={48} className="mb-4 text-muted-foreground/40" />
        <h1 className="font-display text-3xl font-bold">Post not found</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          The library post you're looking for doesn't exist or has been removed.
        </p>
        <Link
          to="/library"
          className="mt-6 inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm transition-colors hover:border-foreground/40"
        >
          <ArrowLeft size={14} />
          Back to Library
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <div className="mx-auto max-w-4xl px-6 pt-24 sm:pt-28">
        <Link
          to="/library"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft size={14} />
          Back to Library
        </Link>

        {post.banner_url && (
          <div className="mt-6 aspect-video w-full overflow-hidden rounded-2xl border border-border bg-secondary">
            <img src={post.banner_url} alt={post.title} className="h-full w-full object-cover" />
          </div>
        )}

        <div className="mt-8">
          <h1 className="font-display text-3xl font-bold leading-tight tracking-tight md:text-5xl">
            {post.title}
          </h1>
          {post.excerpt && (
            <p className="mt-4 text-lg text-muted-foreground">{post.excerpt}</p>
          )}

          <div className="mt-6 flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <CalendarDays size={14} />
              {formatDate(post.created_at)}
            </span>
            {post.tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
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
        </div>
      </div>

      {/* Content iframe */}
      <div className="mx-auto max-w-4xl px-6 pb-20">
        <div className="mt-10 overflow-hidden rounded-2xl border border-border">
          <iframe
            title={post.title}
            srcDoc={post.html_content}
            sandbox="allow-scripts"
            className="h-[calc(100vh-260px)] min-h-[480px] w-full bg-white"
          />
        </div>
      </div>
    </div>
  );
}

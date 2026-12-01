import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, CalendarDays, Clock, ExternalLink, FileQuestion, PlayCircle } from "lucide-react";
import { renderMarkdown } from "@shared/markdown.mjs";
import { LibraryArt, LIBRARY_CATEGORIES } from "@/components/svg/LibraryArt";

export const Route = createFileRoute("/library_/$slug")({ component: LibraryPostPage });

interface LibraryPostDetail {
  id: string; slug: string; title: string; excerpt: string | null; banner_url: string | null; tags: string[];
  html_content: string; content_format: "markdown" | "html"; category: string; demo_url: string | null;
  created_at: string; updated_at: string;
}
interface Related { id: string; title: string; slug: string; excerpt: string | null; category: string }

const formatDate = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const readingMinutes = (text: string) => Math.max(1, Math.round(text.replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length / 220));

/** Markdown article with copy buttons on code blocks. */
function MarkdownArticle({ source }: { source: string }) {
  const html = useMemo(() => renderMarkdown(source), [source]);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current; if (!root) return;
    for (const pre of root.querySelectorAll("pre")) {
      if (pre.querySelector("button")) continue;
      pre.style.position = "relative";
      const btn = document.createElement("button");
      btn.type = "button"; btn.textContent = "Copy"; btn.className = "code-copy";
      btn.addEventListener("click", () => {
        void navigator.clipboard?.writeText(pre.querySelector("code")?.textContent ?? "").then(() => {
          btn.textContent = "Copied"; setTimeout(() => { btn.textContent = "Copy"; }, 1500);
        });
      });
      pre.appendChild(btn);
    }
  }, [html]);
  return <article ref={ref} className="markdown-body library-article" dangerouslySetInnerHTML={{ __html: html }} />;
}

function LibraryPostPage() {
  const { slug } = Route.useParams();
  const [post, setPost] = useState<LibraryPostDetail | null>(null);
  const [related, setRelated] = useState<Related[]>([]);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => { document.title = post ? `${post.title} — Biswa Library` : "Library — Biswa Artifacts"; }, [post]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true); setNotFound(false); setError("");
    (async () => {
      try {
        const res = await fetch(`/api/library/${encodeURIComponent(slug)}`, { credentials: "include" });
        if (cancelled) return;
        if (res.status === 404) { setNotFound(true); setPost(null); }
        else if (res.ok) { const data = (await res.json()) as { post: LibraryPostDetail; related?: Related[] }; setPost(data.post); setRelated(data.related ?? []); window.scrollTo(0, 0); }
        else setError("Unable to load this post. Please retry.");
      } catch { if (!cancelled) setError("Unable to load this post. Please retry."); }
      finally { if (!cancelled) setLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [slug, retry]);

  if (loading) return (
    <div className="mx-auto max-w-3xl animate-pulse px-6 pt-28">
      <div className="h-4 w-24 rounded bg-secondary" /><div className="mt-8 h-10 w-3/4 rounded bg-secondary" />
      <div className="mt-4 h-5 w-full rounded bg-secondary" /><div className="mt-10 h-64 rounded-2xl bg-secondary" />
    </div>
  );
  if (error) return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="text-muted-foreground">{error}</p>
      <button onClick={() => setRetry(r => r + 1)} className="rounded-full border border-border px-4 py-2 text-sm">Try again</button>
    </div>
  );
  if (notFound || !post) return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
      <FileQuestion size={40} className="text-muted-foreground" />
      <h1 className="font-display text-2xl font-semibold">Post not found</h1>
      <Link to="/library" className="text-sm underline">Back to the Library</Link>
    </div>
  );

  const cat = LIBRARY_CATEGORIES[post.category] ?? LIBRARY_CATEGORIES.guide;
  const markdown = post.content_format === "markdown";
  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-3xl px-6 pt-24 sm:pt-28">
        <Link to="/library" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground">
          <ArrowLeft size={14} /> Library
        </Link>

        <header className="mt-8">
          <span className="inline-flex items-center gap-2 rounded-full border border-border px-3 py-1 font-mono text-[11px] uppercase tracking-wider">
            <span className="size-2 rounded-full" style={{ background: cat.color }} />{cat.label}
          </span>
          <h1 className="mt-4 font-display text-3xl font-bold leading-tight tracking-tight md:text-5xl">{post.title}</h1>
          {post.excerpt && <p className="mt-4 text-lg text-muted-foreground">{post.excerpt}</p>}
          <div className="mt-6 flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5"><CalendarDays size={14} />{formatDate(post.created_at)}</span>
            <span className="inline-flex items-center gap-1.5"><Clock size={14} />{readingMinutes(post.html_content)} min read</span>
            {post.demo_url && <a href="#live-demo" className="inline-flex items-center gap-1.5 text-accent"><PlayCircle size={14} />Live demo</a>}
          </div>
        </header>

        <div className="mt-8 aspect-[16/7] overflow-hidden rounded-2xl border border-border">
          {post.banner_url
            ? <img src={post.banner_url} alt="" className="h-full w-full object-cover" />
            : <LibraryArt category={post.category} slug={post.slug} className="h-full w-full" />}
        </div>
      </div>

      <div className="mx-auto max-w-3xl px-6 pb-12">
        {markdown ? (
          <div className="mt-10"><MarkdownArticle source={post.html_content} /></div>
        ) : (
          <div className="mt-10 overflow-hidden rounded-2xl border border-border">
            {/* HTML posts are isolated: scripts and forms run, but never with this site's origin. */}
            <iframe title={post.title} srcDoc={post.html_content} sandbox="allow-scripts allow-forms allow-popups"
              className="h-[calc(100vh-260px)] min-h-[480px] w-full bg-white" />
          </div>
        )}

        {post.demo_url && (
          <section id="live-demo" className="mt-12 scroll-mt-28">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-display text-xl font-semibold"><PlayCircle size={20} className="text-accent" /> Live demo</h2>
              <a href={post.demo_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm underline">Open in a new tab <ExternalLink size={13} /></a>
            </div>
            <div className="overflow-hidden rounded-2xl border border-border shadow-sm">
              <iframe title={`${post.title} — live demo`} src={post.demo_url} loading="lazy"
                sandbox="allow-scripts allow-forms allow-popups allow-same-origin" className="h-[560px] w-full bg-white" />
            </div>
          </section>
        )}

        {post.tags.length > 0 && (
          <div className="mt-10 flex flex-wrap gap-1.5">
            {post.tags.map(tag => (
              <a key={tag} href={`/library?tag=${encodeURIComponent(tag)}`} className="rounded-full border border-border px-2.5 py-0.5 font-mono text-[11px] text-muted-foreground hover:text-foreground">#{tag}</a>
            ))}
          </div>
        )}

        {related.length > 0 && (
          <section className="mt-14 border-t border-border pt-10">
            <h2 className="font-display text-xl font-semibold">Keep learning</h2>
            <div className="mt-5 grid gap-4 sm:grid-cols-3">
              {related.map(r => (
                <Link key={r.id} to="/library/$slug" params={{ slug: r.slug }} className="group overflow-hidden rounded-xl border border-border bg-card transition hover:-translate-y-0.5 hover:shadow-md">
                  <LibraryArt category={r.category} slug={r.slug} className="aspect-[16/9] w-full" />
                  <div className="p-3">
                    <p className="text-sm font-semibold leading-snug group-hover:text-accent">{r.title}</p>
                    <span className="mt-2 inline-flex items-center gap-1 text-xs text-muted-foreground">Read <ArrowUpRight size={12} /></span>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

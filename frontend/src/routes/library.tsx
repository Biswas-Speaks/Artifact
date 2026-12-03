import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowUpRight, Clock, PlayCircle, Search, X } from "lucide-react";
import { LibraryArt, LIBRARY_CATEGORIES } from "@/components/svg/LibraryArt";
import { EmptyState } from "@/components/svg";
import { IdeasExplorer } from "@/components/ideas/IdeasExplorer";

export const Route = createFileRoute("/library")({ component: LibraryPage });

type Filters = { tag?: string; category?: string };
const readFilters = (): Filters => {
  const p = new URLSearchParams(window.location.search);
  return { tag: p.get("tag") || undefined, category: p.get("category") || undefined };
};

interface PostSummary {
  id: string; slug: string; title: string; excerpt: string | null; banner_url: string | null; tags: string[];
  category: string; demo_url: string | null; created_at: string; content_length: number;
}

const minutes = (len: number) => Math.max(1, Math.round(len / 6 / 220));
const PAGE = 24;

function Banner({ post, className }: { post: PostSummary; className?: string }) {
  return post.banner_url
    ? <img src={post.banner_url} alt="" className={`object-cover ${className ?? ""}`} loading="lazy" />
    : <LibraryArt category={post.category} slug={post.slug} className={className} />;
}

function Meta({ post }: { post: PostSummary }) {
  const cat = LIBRARY_CATEGORIES[post.category] ?? LIBRARY_CATEGORIES.guide;
  return (
    <div className="flex flex-wrap items-center gap-3 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
      <span className="inline-flex items-center gap-1.5"><span className="size-1.5 rounded-full" style={{ background: cat.color }} />{cat.label}</span>
      <span className="inline-flex items-center gap-1"><Clock size={11} />{minutes(post.content_length)} min</span>
      {post.demo_url && <span className="inline-flex items-center gap-1 text-accent"><PlayCircle size={11} />Live demo</span>}
    </div>
  );
}

/** Knowledge base: search, category filters, featured post and cards. */
function LibraryPage() {
  // Optional ?tag= / ?category= filters, kept in the address bar for sharing.
  const [search, setSearch] = useState<Filters>(readFilters);
  const navigate = ({ search: next }: { search: Filters }) => {
    setSearch(next);
    const p = new URLSearchParams();
    if (next.tag) p.set("tag", next.tag);
    if (next.category) p.set("category", next.category);
    window.history.replaceState(null, "", `/library${p.size ? `?${p}` : ""}`);
  };
  const [posts, setPosts] = useState<PostSummary[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [more, setMore] = useState(false);

  useEffect(() => { document.title = "Library — Biswa Artifacts"; }, []);
  useEffect(() => { const t = setTimeout(() => setDebounced(query.trim()), 250); return () => clearTimeout(t); }, [query]);

  const load = async (offset: number) => {
    const params = new URLSearchParams({ limit: String(PAGE), offset: String(offset) });
    if (debounced) params.set("q", debounced);
    if (search.tag) params.set("tag", search.tag);
    if (search.category) params.set("category", search.category);
    const res = await fetch(`/api/library?${params}`);
    if (!res.ok) throw new Error("Unable to load the library. Please retry.");
    return res.json() as Promise<{ posts: PostSummary[]; categories?: Record<string, number> }>;
  };
  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError("");
    load(0).then(d => { if (cancelled) return; setPosts(d.posts); setCounts(d.categories ?? {}); setMore(d.posts.length === PAGE); })
      .catch(e => !cancelled && setError(e.message)).finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [debounced, search.tag, search.category]); // eslint-disable-line react-hooks/exhaustive-deps

  const filtered = !!(debounced || search.tag || search.category);
  const [featured, ...rest] = posts;
  const total = Object.values(counts).reduce((a, b) => a + b, 0);

  return (
    <div className="mx-auto max-w-6xl px-6 pb-24 pt-32">
      <header className="max-w-2xl">
        <p className="font-mono text-xs tracking-[0.3em] text-accent">LIBRARY</p>
        <h1 className="mt-3 font-display text-4xl font-semibold tracking-tight md:text-6xl">Learn. Build. Ship.</h1>
        <p className="mt-4 text-lg text-muted-foreground">Guides, step-by-step tutorials and working demos for everything you can make with Biswa.</p>
      </header>

      {!debounced && !search.tag && <IdeasExplorer />}

      <h2 id="guides" className="mt-20 scroll-mt-24 font-display text-2xl font-semibold md:text-3xl">Guides &amp; tutorials</h2>
      <div className="mt-6 flex flex-col gap-4 md:flex-row md:items-center">
        <label className="relative flex-1 md:max-w-sm">
          <span className="sr-only">Search the library</span>
          <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search guides and tutorials"
            className="w-full rounded-full border border-input bg-background py-2.5 pl-10 pr-4 text-sm outline-none focus:border-accent" />
        </label>
        <div role="tablist" aria-label="Categories" className="flex flex-wrap gap-2">
          <button role="tab" aria-selected={!search.category} onClick={() => navigate({ search: { tag: search.tag, category: undefined } })}
            className={`rounded-full border px-3.5 py-1.5 text-sm ${!search.category ? "border-foreground bg-foreground text-background" : "border-border text-muted-foreground hover:text-foreground"}`}>
            All{total ? ` · ${total}` : ""}
          </button>
          {Object.entries(LIBRARY_CATEGORIES).filter(([id]) => counts[id]).map(([id, c]) => (
            <button key={id} role="tab" aria-selected={search.category === id} onClick={() => navigate({ search: { tag: search.tag, category: id } })}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm ${search.category === id ? "border-foreground bg-foreground text-background" : "border-border text-muted-foreground hover:text-foreground"}`}>
              <span className="size-2 rounded-full" style={{ background: c.color }} />{c.label} · {counts[id]}
            </button>
          ))}
        </div>
      </div>
      {search.tag && (
        <button onClick={() => navigate({ search: { tag: undefined, category: search.category } })}
          className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1 text-xs">#{search.tag} <X size={12} /></button>
      )}

      {error && <p role="alert" className="mt-10 text-destructive">{error}</p>}
      {loading ? (
        <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map(i => <div key={i} className="h-72 animate-pulse rounded-2xl bg-secondary" />)}
        </div>
      ) : !posts.length ? (
        <EmptyState scene="search" title={filtered ? "No matching posts" : "Nothing published yet"}>
          {filtered ? "Try a different word or category." : "Guides and tutorials will appear here."}
        </EmptyState>
      ) : (
        <>
          {!filtered && featured && (
            <Link to="/library/$slug" params={{ slug: featured.slug }}
              className="group mt-10 grid overflow-hidden rounded-3xl border border-border bg-card transition hover:shadow-xl md:grid-cols-2">
              <Banner post={featured} className="aspect-[16/10] h-full w-full" />
              <div className="flex flex-col justify-center gap-4 p-8">
                <Meta post={featured} />
                <h2 className="font-display text-2xl font-semibold leading-tight group-hover:text-accent md:text-3xl">{featured.title}</h2>
                {featured.excerpt && <p className="text-muted-foreground">{featured.excerpt}</p>}
                <span className="inline-flex items-center gap-1 text-sm font-medium">Read the guide <ArrowUpRight size={15} className="transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5" /></span>
              </div>
            </Link>
          )}
          <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {(filtered ? posts : rest).map(post => (
              <Link key={post.id} to="/library/$slug" params={{ slug: post.slug }}
                className="group flex flex-col overflow-hidden rounded-2xl border border-border bg-card transition-all duration-300 hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-lg">
                <Banner post={post} className="aspect-video w-full" />
                <div className="flex flex-1 flex-col gap-2 p-5">
                  <Meta post={post} />
                  <h3 className="font-display text-lg font-semibold leading-snug group-hover:text-accent">{post.title}</h3>
                  {post.excerpt && <p className="line-clamp-2 text-sm text-muted-foreground">{post.excerpt}</p>}
                </div>
              </Link>
            ))}
          </div>
          {more && (
            <div className="mt-10 text-center">
              <button className="rounded-full border border-border px-5 py-2 text-sm hover:bg-secondary"
                onClick={() => void load(posts.length).then(d => { setPosts(p => [...p, ...d.posts]); setMore(d.posts.length === PAGE); }).catch(e => setError(e.message))}>
                Load more
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

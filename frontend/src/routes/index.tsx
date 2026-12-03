import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Gallery } from "@/components/Gallery";
import { StreamLine } from "@/components/StreamLine";
import { SectionHeading } from "@/components/SectionHeading";
import { ProductHero } from "@/components/home/ProductHero";
import { AiSection, DeveloperBand, FeatureSections, PricingTeaser } from "@/components/home/HomeSections";
import { LibraryArt } from "@/components/svg/LibraryArt";
import { ArrowRight, KeyRound } from "lucide-react";

export const Route = createFileRoute("/")({
  component: Index,
});

// ── Library preview types ────────────────────────────────────────────────────
interface LibraryPost {
  id: string;
  slug: string;
  title: string;
  excerpt: string | null;
  banner_url: string | null;
  tags: string[];
  category: string;
}

// ── Library preview section ──────────────────────────────────────────────────
function LibraryPreview() {
  const [posts, setPosts] = useState<LibraryPost[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    fetch("/api/library?limit=3", { credentials: "include" })
      .then((r) => r.json())
      .then((d: { posts?: LibraryPost[] }) => {
        setPosts(d.posts ?? []);
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
  }, []);

  // Don't render section until loaded; hide if no posts
  if (!loaded || posts.length === 0) return null;

  return (
    <section id="library" className="mx-auto max-w-6xl scroll-mt-24 px-6 pb-20 pt-4">
      <div className="flex items-end justify-between">
        <SectionHeading
          eyebrow="LIBRARY"
          title="Learn by building."
          subtitle="Step-by-step guides with working demos you can copy."
        />
        <Link
          to="/library"
          className="mb-4 hidden shrink-0 items-center gap-1.5 font-mono text-xs text-muted-foreground transition-colors hover:text-foreground md:flex"
        >
          View all <ArrowRight size={12} />
        </Link>
      </div>

      <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {posts.map((post) => (
          <Link
            key={post.id}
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
              <LibraryArt category={post.category} slug={post.slug} className="aspect-video w-full" />
            )}
            <div className="p-5">
              <h3 className="font-display text-base font-semibold leading-snug group-hover:text-accent transition-colors">
                {post.title}
              </h3>
              {post.excerpt && (
                <p className="mt-1.5 line-clamp-2 text-sm text-muted-foreground">
                  {post.excerpt}
                </p>
              )}
              {post.tags.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {post.tags.slice(0, 3).map((tag) => (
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
        ))}
      </div>

      <div className="mt-6 md:hidden">
        <Link
          to="/library"
          className="flex items-center gap-1.5 font-mono text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          View all posts <ArrowRight size={12} />
        </Link>
      </div>
    </section>
  );
}

// ── Secret Keeper teaser ─────────────────────────────────────────────────────
function SecretKeeperTeaser() {
  return (
    <section className="mx-auto max-w-6xl px-6 pb-16">
      <div className="flex flex-col items-center gap-6 overflow-hidden rounded-3xl border border-border bg-secondary/40 p-8 text-center md:flex-row md:text-left">
        <div className="flex size-14 shrink-0 items-center justify-center rounded-2xl border border-border bg-background">
          <KeyRound size={24} className="text-accent" />
        </div>
        <div className="flex-1">
          <p className="font-mono text-[10px] tracking-[0.3em] text-accent">SECRET KEEPER</p>
          <h3 className="mt-1.5 font-display text-xl font-semibold">
            Store API keys &amp; env vars securely
          </h3>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Encrypt and manage your tokens, passwords, and environment variables — right inside your Studio.
            Values are encrypted with AES-256-GCM and never exposed in URLs.
          </p>
        </div>
        <Link
          to="/secrets"
          className="shrink-0 rounded-full bg-foreground px-5 py-2.5 text-sm font-semibold text-background transition-opacity hover:opacity-80"
        >
          Open Secrets
        </Link>
      </div>
    </section>
  );
}

function Index() {
  useEffect(() => {
    document.title = "Biswa Artifacts — Create · Publish · Inspire";
  }, []);

  return (
    <>
      <ProductHero />
      <FeatureSections />
      <AiSection />
      <section id="creations" className="mx-auto max-w-6xl scroll-mt-24 px-6 pb-20 pt-4">
        <SectionHeading eyebrow="CREATIONS" title="Every artifact, one gallery." subtitle="A few things people build with Biswa." />
        <StreamLine className="-mt-4 mb-12" />
        <Gallery limit={6} />
        <div className="mt-8 flex justify-center">
          <Link to="/explore" className="inline-flex items-center gap-1.5 rounded-full border border-border px-5 py-2.5 text-sm font-medium transition-colors hover:border-foreground hover:bg-foreground hover:text-background">
            See all 12 artifacts <ArrowRight size={14} />
          </Link>
        </div>
      </section>
      <LibraryPreview />
      <PricingTeaser />
      <SecretKeeperTeaser />
      <DeveloperBand />
    </>
  );
}

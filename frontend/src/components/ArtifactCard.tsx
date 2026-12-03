import { Link } from "@tanstack/react-router";
import { ArrowUpRight, BookOpen, Compass, Play } from "lucide-react";
import { type Artifact, formatDate } from "@/lib/artifacts";
import { ArtifactCover } from "./gallery/ArtifactCover";

const ACTION_ICON = { Play, Explore: Compass, Read: BookOpen } as const;

export function ArtifactCard({ artifact }: { artifact: Artifact }) {
  const Icon = ACTION_ICON[artifact.action];
  return (
    <Link
      to="/a/$slug"
      params={{ slug: artifact.slug }}
      className="group flex flex-col rounded-lg border border-border bg-card p-3 transition-all duration-500 hover:-translate-y-1 hover:border-accent/50 hover:shadow-xl focus-visible:outline-2 focus-visible:outline-accent"
    >
      <div className="aspect-[16/10] overflow-hidden rounded-md">
        <ArtifactCover slug={artifact.slug} className="transition-transform duration-700 group-hover:scale-[1.03]" />
      </div>
      <div className="flex flex-1 flex-col px-2 pb-2 pt-5">
        <div className="flex items-center justify-between font-mono text-[11px] uppercase tracking-widest text-muted-foreground">
          <span className="text-accent">{artifact.category}</span>
          <time dateTime={artifact.publishedAt}>{formatDate(artifact.publishedAt)}</time>
        </div>
        <h3 className="mt-3 font-display text-2xl font-semibold tracking-tight">{artifact.title}</h3>
        <p className="mt-2 flex-1 text-sm leading-relaxed text-muted-foreground">{artifact.description}</p>
        <span className="mt-5 inline-flex w-fit items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-sm font-medium transition-colors group-hover:border-foreground group-hover:bg-foreground group-hover:text-background">
          <Icon size={14} />
          {artifact.action}
          <ArrowUpRight size={14} className="transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
        </span>
      </div>
    </Link>
  );
}

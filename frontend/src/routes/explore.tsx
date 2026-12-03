import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect } from "react";
import { ArrowUpRight, Play } from "lucide-react";
import { Gallery } from "@/components/Gallery";
import { SectionHeading } from "@/components/SectionHeading";
import { StreamLine } from "@/components/StreamLine";
import { SortingRace } from "@/components/gallery/experiences/SortingRace";

export const Route = createFileRoute("/explore")({
  component: Explore,
});

function Explore() {
  useEffect(() => {
    document.title = "Explore — Biswa Artifacts";
  }, []);

  return (
    <section className="mx-auto max-w-6xl px-6 pb-28 pt-40">
      <SectionHeading
        eyebrow="EXPLORE"
        title="Every artifact, one gallery."
        subtitle="Filter by medium and step inside."
      />
      <StreamLine className="-mt-4 mb-12" />

      {/* Featured: a full playable artifact above the grid */}
      <div className="mb-16 overflow-hidden rounded-2xl border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div>
            <p className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.3em] text-accent"><Play size={11} />Featured · play it here</p>
            <h2 className="mt-1 font-display text-2xl font-semibold">Sorting Race</h2>
          </div>
          <Link to="/a/$slug" params={{ slug: "sorting-race" }} className="inline-flex items-center gap-1 rounded-full border border-border px-4 py-2 text-sm hover:bg-secondary">
            Open full screen <ArrowUpRight size={14} />
          </Link>
        </div>
        <SortingRace compact />
      </div>

      <Gallery />
    </section>
  );
}

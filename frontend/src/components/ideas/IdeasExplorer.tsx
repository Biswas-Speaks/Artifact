import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, ArrowUpRight, Pause, Play, RotateCcw, Sparkles } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { IDEAS, IDEA_GROUPS, PUBLISH_GUIDE, type Idea, type IdeaGroup } from "@/lib/ideas";
import { IdeaScene } from "./IdeaScene";

const STEP_MS = 5200;
const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const groupOf = (idea: Idea) => IDEA_GROUPS.find((g) => g.id === idea.group);

/** Plays the problem, then the finished solution, while the card is on screen. */
function useLoop(total: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || reduced()) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const io = new IntersectionObserver(([e]) => {
      clearInterval(timer);
      if (e.isIntersecting) timer = setInterval(() => setPhase((p) => (p === 0 ? total : 0)), 4200);
    }, { threshold: 0.35 });
    io.observe(el);
    return () => { io.disconnect(); clearInterval(timer); };
  }, [total]);
  return { ref, phase };
}

function Stage({ idea, phase, className = "", preview = false }: { idea: Idea; phase: number; className?: string; preview?: boolean }) {
  const solved = phase > 0;
  return (
    <div className={`relative overflow-hidden rounded-xl border bg-secondary/50 transition-colors duration-500 [background-image:radial-gradient(color-mix(in_srgb,var(--foreground)_9%,transparent)_1px,transparent_1px)] [background-size:14px_14px] ${solved ? "border-[#0f9f6e]/40" : "border-border"} ${className}`}>
      <div className="flex items-center justify-between px-2.5 pt-2">
        <span className={`rounded-full px-2 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-widest transition-colors ${solved ? "bg-[#0f9f6e]/15 text-[#0f9f6e]" : "bg-[#e5484d]/15 text-[#e5484d]"}`}>
          {solved ? "Solution" : "Problem"}
        </span>
        <span className="flex gap-1" aria-hidden="true">{Array.from({ length: idea.steps.length + 1 }, (_, i) => <i key={i} className={`size-1.5 rounded-full transition-colors ${i === 0 ? (phase === 0 ? "bg-[#e5484d]" : "bg-border") : i <= phase ? "bg-[#0f9f6e]" : "bg-border"}`} />)}</span>
      </div>
      <div className="aspect-[16/9] px-2 pb-2"><IdeaScene id={idea.id} phase={phase} all={preview} /></div>
    </div>
  );
}

function IdeaCard({ idea, onOpen }: { idea: Idea; onOpen: () => void }) {
  const { ref, phase } = useLoop(idea.steps.length);
  const g = groupOf(idea);
  return (
    <div ref={ref} className="group flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 transition-all duration-300 hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-lg">
      <button type="button" onClick={onOpen} className="text-left" aria-label={`${idea.problem} See the solution step by step`}>
        <Stage idea={idea} phase={phase} preview />
      </button>
      <div className="flex items-start gap-3">
        <span className="mt-0.5 font-mono text-xs font-semibold" style={{ color: g?.color }}>{idea.n}</span>
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-base font-semibold leading-snug">{idea.problem}</h3>
          <p className="mt-1.5 text-sm text-muted-foreground"><b className="font-semibold text-[#0f9f6e]">Solution:</b> {idea.solution}</p>
        </div>
      </div>
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex flex-wrap gap-1">{idea.uses.map((u) => <span key={u} className="rounded-full border border-border bg-secondary/60 px-2 py-0.5 font-mono text-[10px]">{u}</span>)}</div>
        <button type="button" onClick={onOpen} className="inline-flex items-center gap-1 rounded-full bg-foreground px-3 py-1.5 text-xs font-medium text-background transition-opacity hover:opacity-85">
          Step by step <ArrowRight size={13} />
        </button>
      </div>
    </div>
  );
}

/** Problem → step 1 … step n, with autoplay, Back / Next and arrow keys. */
function Player({ idea, onClose }: { idea: Idea; onClose: () => void }) {
  const last = idea.steps.length;
  const [phase, setPhase] = useState(0);
  const [playing, setPlaying] = useState(!reduced());
  useEffect(() => {
    if (!playing || phase >= last) { if (phase >= last) setPlaying(false); return; }
    const t = setTimeout(() => setPhase((p) => p + 1), STEP_MS);
    return () => clearTimeout(t);
  }, [playing, phase, last]);
  const go = (p: number) => { setPhase(Math.max(0, Math.min(last, p))); setPlaying(false); };
  const step = phase > 0 ? idea.steps[phase - 1] : null;
  const g = groupOf(idea);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="max-h-[94svh] w-[calc(100%-1rem)] max-w-3xl gap-0 overflow-y-auto rounded-2xl p-0"
        onKeyDown={(e) => { if (e.key === "ArrowRight") go(phase + 1); if (e.key === "ArrowLeft") go(phase - 1); }}
      >
        <div className="border-b border-border px-5 pb-4 pt-5 pr-12 sm:px-7">
          <p className="font-mono text-[10px] uppercase tracking-[0.25em]" style={{ color: g?.color ?? "var(--accent)" }}>
            {idea.group === "start" ? "Start here · guide" : `${idea.n} · ${g?.label}`}
          </p>
          <DialogTitle className="mt-2 font-display text-xl font-semibold leading-snug sm:text-2xl">{idea.problem}</DialogTitle>
          <DialogDescription className="mt-1 text-sm"><b className="font-semibold text-[#0f9f6e]">Solution:</b> {idea.solution}</DialogDescription>
        </div>

        <div className="grid gap-5 p-5 sm:p-7 md:grid-cols-[1.35fr_1fr]">
          <Stage idea={idea} phase={phase} />
          <div key={phase} className="ia-caption flex flex-col">
            <p className={`font-mono text-[10px] font-semibold uppercase tracking-widest ${phase ? "text-[#0f9f6e]" : "text-[#e5484d]"}`}>
              {phase ? `Step ${phase} of ${last}` : "The problem"}
            </p>
            <h3 className="mt-2 font-display text-lg font-semibold leading-snug">{step ? step.title : idea.problem}</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{step ? step.text : idea.why}</p>
            {phase === 0 && (
              <p className="mt-4 rounded-lg border border-dashed border-border bg-secondary/50 p-3 text-xs leading-relaxed">
                <span className="font-mono text-[10px] uppercase tracking-widest text-accent">Example · </span>{idea.example}
              </p>
            )}
            {phase === last && (
              <div className="mt-4 rounded-lg border border-[#0f9f6e]/30 bg-[#0f9f6e]/[.06] p-3">
                <p className="font-mono text-[10px] uppercase tracking-widest text-[#0f9f6e]">Uses</p>
                <div className="mt-2 flex flex-wrap gap-1.5">{idea.uses.map((u) => <span key={u} className="rounded-full border border-border bg-card px-2.5 py-0.5 font-mono text-[11px]">{u}</span>)}</div>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-4 border-t border-border px-5 py-4 sm:px-7">
          <div className="ia-steps" role="group" aria-label="Steps">
            {Array.from({ length: last + 1 }, (_, i) => (
              <button key={i} type="button" aria-label={i ? `Step ${i}` : "Problem"} aria-current={i === phase ? "step" : undefined}
                className={i === 0 ? "is-problem" : undefined}
                data-on={i < phase ? "done" : i === phase ? "now" : undefined}
                data-paused={playing && i === phase && phase < last ? undefined : "1"}
                style={{ ["--ms" as string]: `${STEP_MS}ms` }}
                onClick={() => go(i)}><i /></button>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-2">
              <button type="button" onClick={() => go(phase - 1)} disabled={phase === 0} className="inline-flex items-center gap-1 rounded-full border border-border px-3.5 py-2 text-sm disabled:opacity-40"><ArrowLeft size={14} />Back</button>
              {phase < last ? (
                <button type="button" onClick={() => setPlaying((v) => !v)} className="inline-flex items-center gap-1 rounded-full border border-border px-3.5 py-2 text-sm" aria-pressed={playing}>
                  {playing ? <><Pause size={14} />Pause</> : <><Play size={14} />Play</>}
                </button>
              ) : (
                <button type="button" onClick={() => { setPhase(0); setPlaying(true); }} className="inline-flex items-center gap-1 rounded-full border border-border px-3.5 py-2 text-sm"><RotateCcw size={14} />Replay</button>
              )}
            </div>
            {phase < last ? (
              <button type="button" onClick={() => go(phase + 1)} className="inline-flex items-center gap-1 rounded-full bg-foreground px-4 py-2 text-sm font-medium text-background">
                {phase === 0 ? "See the solution" : "Next step"} <ArrowRight size={14} />
              </button>
            ) : (
              <div className="flex flex-wrap gap-2">
                {idea.post && (
                  <Link to="/library/$slug" params={{ slug: idea.post }} onClick={onClose} className="inline-flex items-center gap-1 rounded-full border border-border px-4 py-2 text-sm">Read the guide <ArrowUpRight size={14} /></Link>
                )}
                <Link to="/artifacts" onClick={onClose} className="inline-flex items-center gap-1 rounded-full bg-accent px-4 py-2 text-sm font-medium text-accent-foreground">Build it <Sparkles size={14} /></Link>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const TABS: { id: "all" | IdeaGroup; label: string }[] = [{ id: "all", label: "All" }, ...IDEA_GROUPS.map((g) => ({ id: g.id, label: g.label }))];
const readTab = () => {
  const h = typeof window !== "undefined" ? window.location.hash.replace("#ideas-", "") : "";
  return (TABS.find((t) => t.id === h)?.id ?? "all") as "all" | IdeaGroup;
};

/** Library section: "Start here" walkthrough + 12 problem → solution cards in audience tabs. */
export function IdeasExplorer() {
  const [tab, setTab] = useState<"all" | IdeaGroup>(readTab);
  const [open, setOpen] = useState<Idea | null>(null);
  const shown = IDEAS.filter((i) => tab === "all" || i.group === tab);
  const start = useLoop(PUBLISH_GUIDE.steps.length);
  const pick = (id: "all" | IdeaGroup) => { setTab(id); window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}${id === "all" ? "" : `#ideas-${id}`}`); };

  return (
    <section id="ideas" className="mt-14 scroll-mt-24">
      {/* Start here: publish walkthrough */}
      <div ref={start.ref} className="grid items-center gap-6 overflow-hidden rounded-3xl border border-border bg-card p-5 sm:p-7 md:grid-cols-[1fr_1.1fr]">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.3em] text-accent">Start here · 4 steps</p>
          <h2 className="mt-3 font-display text-2xl font-semibold leading-tight md:text-3xl">Publish your first artifact</h2>
          <p className="mt-3 text-muted-foreground">From an empty page to a live link like <span className="font-mono text-sm text-foreground">my-first-site.biswa.io</span>, one animated step at a time.</p>
          <div className="mt-5 flex flex-wrap gap-2">
            <button type="button" onClick={() => setOpen(PUBLISH_GUIDE)} className="inline-flex items-center gap-1.5 rounded-full bg-foreground px-4 py-2 text-sm font-medium text-background"><Play size={14} />Watch step by step</button>
            <Link to="/library/$slug" params={{ slug: PUBLISH_GUIDE.post! }} className="inline-flex items-center gap-1 rounded-full border border-border px-4 py-2 text-sm">Read the guide <ArrowUpRight size={14} /></Link>
          </div>
        </div>
        <button type="button" onClick={() => setOpen(PUBLISH_GUIDE)} aria-label="Watch: publish your first artifact" className="text-left">
          <Stage idea={PUBLISH_GUIDE} phase={start.phase} preview />
        </button>
      </div>

      <div className="mt-14 flex flex-col gap-2">
        <p className="font-mono text-[10px] uppercase tracking-[0.3em] text-accent">Ideas · problem → solution</p>
        <h2 className="font-display text-2xl font-semibold leading-tight md:text-4xl">12 everyday problems, solved with a small website</h2>
        <p className="max-w-2xl text-muted-foreground">Pick who you are. Each card plays its problem and the fix. Open one to watch the solution built step by step.</p>
      </div>

      <div role="tablist" aria-label="Who is it for" className="mt-6 flex flex-wrap gap-2">
        {TABS.map((t) => {
          const count = t.id === "all" ? IDEAS.length : IDEAS.filter((i) => i.group === t.id).length;
          const on = tab === t.id;
          return (
            <button key={t.id} role="tab" aria-selected={on} onClick={() => pick(t.id)}
              className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm transition-colors ${on ? "border-foreground bg-foreground text-background" : "border-border bg-card hover:border-foreground/40"}`}>
              {t.label}
              <span className={`grid min-w-5 place-items-center rounded-full px-1.5 font-mono text-[11px] ${on ? "bg-background/20" : "bg-secondary"}`}>{count}</span>
            </button>
          );
        })}
      </div>

      <div key={tab} className="mt-6 grid animate-fade-up gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((idea) => <IdeaCard key={idea.id} idea={idea} onOpen={() => setOpen(idea)} />)}
      </div>

      {open && <Player key={open.id} idea={open} onClose={() => setOpen(null)} />}
    </section>
  );
}

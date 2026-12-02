import { Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { ArrowRight, Check, Code2, Globe, NotebookPen, Plug, Workflow } from 'lucide-react';
import { ArtifactThumb } from '@/components/svg/ArtifactThumb';
import { EmptyState } from '@/components/svg';
import { ClaudeMark, OpenAIMark } from '@/components/svg/brand-marks';
import { DiagramSvg } from '@/components/diagram/DiagramSvg';
import { TEMPLATES, bounds } from '@/lib/diagram/model';

const networkDemo = TEMPLATES.find(t => t.id === 'network')!.build();

function Feature({ eyebrow, title, text, points, cta, to, art, reverse }: {
  eyebrow: string; title: string; text: string; points: string[]; cta: string; to: string; art: React.ReactNode; reverse?: boolean;
}) {
  return (
    <div className={`grid items-center gap-10 md:grid-cols-2 ${reverse ? 'md:[&>*:first-child]:order-2' : ''}`}>
      <div>
        <p className="font-mono text-xs tracking-[0.25em] text-accent">{eyebrow}</p>
        <h3 className="mt-3 font-display text-3xl font-semibold tracking-tight md:text-4xl">{title}</h3>
        <p className="mt-4 text-muted-foreground">{text}</p>
        <ul className="mt-5 space-y-2 text-sm">
          {points.map(p => <li key={p} className="flex gap-2"><Check size={16} className="mt-0.5 shrink-0 text-accent" />{p}</li>)}
        </ul>
        <Link to={to as never} className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold hover:underline">{cta} <ArrowRight size={15} /></Link>
      </div>
      <div className="overflow-hidden rounded-3xl border border-border bg-card shadow-sm">{art}</div>
    </div>
  );
}

/** Artifacts, Neronote, Diagrams — each with its own illustration. */
export function FeatureSections() {
  return (
    <section id="features" className="mx-auto max-w-6xl scroll-mt-24 space-y-24 px-6 py-20">
      <Feature eyebrow="ARTIFACTS" title="Websites that are live in a click"
        text="Write HTML, CSS and JavaScript with a live preview, then publish to your own subdomain. Drafts stay private until you publish an update."
        points={['Multi-page sites with autosave and version history', 'Your own address like launch.biswa.io', 'Password-protected sharing on paid plans']}
        cta="Create an artifact" to="/artifacts"
        art={<div className="group relative aspect-[16/10]"><ArtifactThumb id="home-feature-artifact" name="Launch page" status="published" /></div>} />
      <Feature reverse eyebrow="NERONOTE" title="Notes you write together, then publish"
        text="Neronote gives you a rich block editor or plain Markdown, saved as you type. Share a notebook to view, comment or edit, and publish a clean page at your workspace address."
        points={['Rich editor and Markdown with live preview', 'Share with view, comment or edit access', 'Private by default, publish when ready']}
        cta="Open Neronote" to="/notes"
        art={<div className="text-foreground"><EmptyState scene="notes" title="Launch checklist">Write, check off, share.</EmptyState></div>} />
      <Feature eyebrow="DIAGRAMS" title="Clear diagrams, ready to share"
        text="Flowcharts, architectures and networks with 30 custom icons. Export a print-ready PDF or share a read-only link anyone can open."
        points={['Drag-to-connect, templates, undo and autosave', 'Export PDF, PNG, SVG or JSON', 'Share links and website embeds']}
        cta="Draw a diagram" to="/diagrams"
        art={<div className="aspect-[16/10] bg-secondary/40 p-4"><DiagramSvg diagram={networkDemo} viewBox={bounds(networkDemo, 24)} width="100%" height="100%" /></div>} />
    </section>
  );
}

/** "Works with Claude & ChatGPT" band with a mock conversation. */
export function AiSection() {
  return (
    <section className="mx-auto max-w-6xl px-6 pb-20">
      <div className="grid items-center gap-10 overflow-hidden rounded-[2rem] border border-border bg-secondary/40 p-8 md:grid-cols-2 md:p-12">
        <div>
          <p className="inline-flex items-center gap-2 font-mono text-xs tracking-[0.25em] text-accent"><Plug size={14} /> WORKS WITH YOUR AI</p>
          <h2 className="mt-3 font-display text-3xl font-semibold tracking-tight md:text-4xl">Let Claude or ChatGPT do the busywork</h2>
          <p className="mt-4 text-muted-foreground">
            Connect your assistant with one link. Ask it to write a notebook, draw a diagram or update a page — it only sees your studio, only with the permissions you pick.
          </p>
          <ol className="mt-6 space-y-3 text-sm">
            {['Copy your connection link from Settings', 'Paste it into Claude or ChatGPT and sign in', 'Ask for what you need — publishing always needs your OK'].map((s, i) => (
              <li key={s} className="flex items-center gap-3"><span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-foreground text-xs font-bold text-background">{i + 1}</span>{s}</li>
            ))}
          </ol>
          <div className="mt-6 flex flex-wrap gap-3 text-sm">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1"><ClaudeMark size={14} />Claude</span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1"><OpenAIMark size={14} />ChatGPT</span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1"><Code2 size={14} />Any MCP app</span>
          </div>
        </div>
        <div className="space-y-3" aria-label="Example conversation">
          <div className="ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-foreground px-4 py-3 text-sm text-background">Create a notebook with my meeting notes and draw the new office network.</div>
          <div className="max-w-[90%] rounded-2xl rounded-bl-sm border border-border bg-background px-4 py-3 text-sm shadow-sm">
            <p className="flex items-center gap-2 font-medium"><ClaudeMark size={14} />Done.</p>
            <ul className="mt-2 space-y-1.5 text-muted-foreground">
              <li className="flex items-center gap-2"><NotebookPen size={14} className="text-accent" />Notebook “Meeting — 2 Dec” (private)</li>
              <li className="flex items-center gap-2"><Workflow size={14} className="text-accent" />Diagram “Office network” — 7 devices</li>
            </ul>
            <p className="mt-2 text-xs text-muted-foreground">Want me to publish either of them?</p>
          </div>
        </div>
      </div>
    </section>
  );
}

type Plan = { id: string; name: string; priceDisplay: string; artifacts: number; published: number; diagrams: number };

/** Free + two paid plans, linking to the full comparison. */
export function PricingTeaser() {
  const [plans, setPlans] = useState<Plan[]>([]);
  useEffect(() => { fetch('/api/subscriptions/plans').then(r => r.json()).then(d => setPlans(d.plans ?? [])).catch(() => {}); }, []);
  const pick = ['free', 'creator', 'professional'].map(id => plans.find(p => p.id === id)).filter(Boolean) as Plan[];
  if (!pick.length) return null;
  return (
    <section className="mx-auto max-w-6xl px-6 pb-20">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-xs tracking-[0.25em] text-accent">PRICING</p>
          <h2 className="mt-3 font-display text-3xl font-semibold tracking-tight md:text-4xl">Start free. Grow when you need to.</h2>
        </div>
        <Link to="/pricing" className="inline-flex items-center gap-1.5 text-sm font-semibold hover:underline">Compare all plans <ArrowRight size={15} /></Link>
      </div>
      <div className="mt-8 grid gap-4 md:grid-cols-3">
        {pick.map(p => (
          <div key={p.id} className={`rounded-2xl border p-6 ${p.id === 'creator' ? 'border-accent bg-accent/5' : 'border-border bg-card'}`}>
            <p className="font-display text-lg font-semibold">{p.name}</p>
            <p className="mt-2"><span className="font-display text-3xl font-bold">{p.priceDisplay}</span><span className="text-sm text-muted-foreground">{p.id === 'free' ? ' forever' : ' / 30 days'}</span></p>
            <ul className="mt-4 space-y-1.5 text-sm text-muted-foreground">
              <li>{p.artifacts} artifacts · {p.published} live sites</li>
              <li>{p.diagrams} diagrams{p.id === 'free' ? ' (watermarked)' : ', no watermark'}</li>
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Closing developer band. */
export function DeveloperBand() {
  return (
    <section className="mx-auto max-w-6xl px-6 pb-24">
      <div className="flex flex-col items-start gap-6 rounded-[2rem] bg-foreground p-8 text-background md:flex-row md:items-center md:p-12">
        <div className="flex-1">
          <p className="inline-flex items-center gap-2 font-mono text-xs tracking-[0.25em] opacity-70"><Globe size={14} /> FOR DEVELOPERS</p>
          <h2 className="mt-3 font-display text-2xl font-semibold md:text-3xl">An API, an MCP server and OAuth — documented.</h2>
          <p className="mt-2 opacity-75">Build your own integrations on top of every artifact, notebook and diagram.</p>
        </div>
        <Link to="/developers" className="inline-flex items-center gap-2 rounded-full bg-background px-6 py-3 text-sm font-semibold text-foreground">Read the docs <ArrowRight size={16} /></Link>
      </div>
    </section>
  );
}

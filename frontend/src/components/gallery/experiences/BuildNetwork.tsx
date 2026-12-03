import { useRef, useState } from "react";
import { Cable, CheckCircle2, Hand, RotateCcw, Trash2, XCircle } from "lucide-react";
import { Btn } from "./parts";

type Kind = "internet" | "router" | "switch" | "camera" | "pc" | "nvr" | "ap";
interface Dev { id: string; kind: Kind; x: number; y: number }
const LABEL: Record<Kind, string> = { internet: "Internet", router: "Router", switch: "Switch", camera: "Camera", pc: "PC", nvr: "NVR (recorder)", ap: "Wi-Fi AP" };
const PALETTE: Kind[] = ["router", "switch", "camera", "pc", "nvr", "ap"];
const W = 720, H = 400;

function Icon({ kind }: { kind: Kind }) {
  const s = { stroke: "#fff", strokeWidth: 1.6, fill: "none", strokeLinecap: "round" as const };
  switch (kind) {
    case "internet": return <path d="M-10 5h20a6 6 0 0 0-1-12 8 8 0 0 0-15-2 6 6 0 0 0-4 14z" {...s} />;
    case "router": return <><path d="M-10 6h20" {...s} /><path d="M-6 0a8 8 0 0 1 12 0M-10 -4a14 14 0 0 1 20 0" {...s} /></>;
    case "switch": return <>{[-10, -4, 2, 8].map((x) => <rect key={x} x={x} y={-3} width={4} height={6} fill="#fff" />)}</>;
    case "camera": return <><rect x={-10} y={-6} width={14} height={11} rx={2} fill="#fff" /><path d="M4 -4l7-3v11l-7-3z" fill="#fff" /></>;
    case "pc": return <><rect x={-10} y={-9} width={20} height={13} rx={1.5} {...s} /><path d="M-5 9h10M0 4v5" {...s} /></>;
    case "nvr": return <><rect x={-11} y={-6} width={22} height={12} rx={2} {...s} /><circle cx={-5} cy={0} r={2} fill="#fff" /><path d="M1 0h6" {...s} /></>;
    case "ap": return <><circle cx={0} cy={4} r={2} fill="#fff" /><path d="M-5 0a7 7 0 0 1 10 0M-9 -4a13 13 0 0 1 18 0" {...s} /></>;
  }
}

const START: { devs: Dev[]; links: [string, string][] } = {
  devs: [{ id: "net", kind: "internet", x: 70, y: 200 }, { id: "r1", kind: "router", x: 210, y: 200 }, { id: "s1", kind: "switch", x: 360, y: 200 }, { id: "c1", kind: "camera", x: 540, y: 90 }, { id: "c2", kind: "camera", x: 560, y: 200 }, { id: "n1", kind: "nvr", x: 520, y: 320 }],
  links: [["net", "r1"], ["s1", "c1"]],
};

function check(devs: Dev[], links: [string, string][]) {
  const adj = new Map<string, string[]>(devs.map((d) => [d.id, []]));
  links.forEach(([a, b]) => { adj.get(a)?.push(b); adj.get(b)?.push(a); });
  const reach = (from: string, ok: (d: Dev) => boolean) => { const seen = new Set([from]); const q = [from]; while (q.length) { const c = q.shift()!; const dv = devs.find((d) => d.id === c); if (dv && c !== from && ok(dv)) return true; for (const n of adj.get(c) ?? []) if (!seen.has(n)) { seen.add(n); q.push(n); } } return false; };
  const out: { ok: boolean; text: string; id?: string }[] = [];
  const bad = new Set<string>();
  const routers = devs.filter((d) => d.kind === "router");
  if (!routers.length) out.push({ ok: false, text: "Add a router: it connects your network to the internet." });
  routers.forEach((r) => { const ok = adj.get(r.id)!.includes("net"); if (!ok) bad.add(r.id); out.push({ ok, text: ok ? "Router is connected to the internet." : "Connect the router to the Internet.", id: r.id }); });
  devs.filter((d) => ["camera", "pc", "ap", "nvr"].includes(d.kind)).forEach((d) => {
    const online = reach(d.id, (x) => x.kind === "internet");
    if (!online) { bad.add(d.id); out.push({ ok: false, text: `${LABEL[d.kind]} ${d.id.toUpperCase()} can't reach the internet. Link it to a switch.`, id: d.id }); }
    if (d.kind === "camera") {
      const rec = reach(d.id, (x) => x.kind === "nvr");
      if (!rec) { bad.add(d.id); out.push({ ok: false, text: `Camera ${d.id.toUpperCase()} isn't recorded: connect it to an NVR through a switch.`, id: d.id }); }
      if (adj.get(d.id)!.some((n) => devs.find((x) => x.id === n)?.kind === "router")) out.push({ ok: false, text: `Camera ${d.id.toUpperCase()} is on the router directly; use a switch so ports and power (PoE) are shared.`, id: d.id });
    }
  });
  devs.filter((d) => d.kind === "switch").forEach((s) => { if ((adj.get(s.id)?.length ?? 0) > 8) { bad.add(s.id); out.push({ ok: false, text: `Switch ${s.id.toUpperCase()} has more than 8 cables.`, id: s.id }); } });
  if (out.every((o) => o.ok) && devs.length > 2) out.push({ ok: true, text: "Every device is online and every camera is recorded. Nice network!" });
  return { out, bad };
}

export function BuildNetwork() {
  const [devs, setDevs] = useState<Dev[]>(START.devs);
  const [links, setLinks] = useState<[string, string][]>(START.links);
  const [mode, setMode] = useState<"move" | "connect">("connect");
  const [pick, setPick] = useState<string | null>(null);
  const [result, setResult] = useState<ReturnType<typeof check> | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const dragging = useRef<{ id: string; dx: number; dy: number; moved: boolean } | null>(null);
  const counter = useRef(10);

  const toSvg = (e: React.PointerEvent) => { const p = svg.current!.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; const m = svg.current!.getScreenCTM()!.inverse(); const r = p.matrixTransform(m); return { x: r.x, y: r.y }; };
  const add = (kind: Kind) => {
    const id = `${kind[0]}${counter.current++}`;
    setDevs((d) => [...d, { id, kind, x: 120 + ((d.length * 97) % 480), y: 60 + ((d.length * 71) % 280) }]);
    setResult(null);
  };
  const tap = (id: string) => {
    if (mode !== "connect") { setPick(id === pick ? null : id); return; }
    if (!pick) { setPick(id); return; }
    if (pick !== id) {
      setLinks((ls) => ls.some(([a, b]) => (a === pick && b === id) || (a === id && b === pick)) ? ls.filter(([a, b]) => !((a === pick && b === id) || (a === id && b === pick))) : [...ls, [pick, id]]);
      setResult(null);
    }
    setPick(null);
  };
  const del = () => { if (!pick || pick === "net") return; setDevs((d) => d.filter((x) => x.id !== pick)); setLinks((ls) => ls.filter(([a, b]) => a !== pick && b !== pick)); setPick(null); setResult(null); };
  const pos = (id: string) => devs.find((d) => d.id === id)!;

  return (
    <div className="p-4 sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-full border border-border p-0.5">
          <button type="button" onClick={() => { setMode("connect"); setPick(null); }} className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-sm ${mode === "connect" ? "bg-foreground text-background" : ""}`}><Cable size={14} />Connect</button>
          <button type="button" onClick={() => { setMode("move"); setPick(null); }} className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-sm ${mode === "move" ? "bg-foreground text-background" : ""}`}><Hand size={14} />Move / select</button>
        </div>
        {PALETTE.map((k) => <Btn key={k} className="text-xs" onClick={() => add(k)}>+ {LABEL[k].split(" ")[0]}</Btn>)}
      </div>
      <div className="mt-4 overflow-hidden rounded-xl bg-[#1546a0]">
        <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className="h-auto w-full touch-none select-none" role="application" aria-label="Network canvas"
          onPointerMove={(e) => { const d = dragging.current; if (!d) return; const p = toSvg(e); d.moved = true; setDevs((ds) => ds.map((x) => x.id === d.id ? { ...x, x: Math.max(30, Math.min(W - 30, p.x - d.dx)), y: Math.max(30, Math.min(H - 30, p.y - d.dy)) } : x)); }}
          onPointerUp={() => { const d = dragging.current; dragging.current = null; if (d && !d.moved) tap(d.id); }}>
          {Array.from({ length: 37 }, (_, i) => <line key={`v${i}`} x1={i * 20} x2={i * 20} y1={0} y2={H} stroke="#fff" strokeOpacity={i % 5 ? .05 : .12} />)}
          {Array.from({ length: 21 }, (_, i) => <line key={`h${i}`} y1={i * 20} y2={i * 20} x1={0} x2={W} stroke="#fff" strokeOpacity={i % 5 ? .05 : .12} />)}
          {links.map(([a, b]) => { const A = pos(a), B = pos(b); if (!A || !B) return null; const d = `M${A.x} ${A.y}L${B.x} ${B.y}`; return <g key={`${a}-${b}`}><path d={d} stroke="#fff" strokeOpacity=".75" strokeWidth="2.5" /><circle r="3.5" fill="#ffcf5c" style={{ offsetPath: `path("${d}")`, animation: "cv-travel 1.8s linear infinite" }} /></g>; })}
          {devs.map((d) => {
            const bad = result?.bad.has(d.id), on = pick === d.id;
            return (
              <g key={d.id} transform={`translate(${d.x} ${d.y})`} className="cursor-pointer" role="button" aria-label={`${LABEL[d.kind]} ${d.id}`} tabIndex={0}
                onKeyDown={(e) => { if (e.key === "Enter") tap(d.id); }}
                onPointerDown={(e) => { e.stopPropagation(); (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture(e.pointerId); const p = toSvg(e); dragging.current = { id: d.id, dx: p.x - d.x, dy: p.y - d.y, moved: false }; }}>
                {on && <circle r={30} fill="#ffcf5c" opacity=".25" />}
                <rect x={-24} y={-19} width={48} height={38} rx={8} fill={bad ? "#a01e2a" : "#1546a0"} stroke={on ? "#ffcf5c" : bad ? "#ff8a8f" : "#fff"} strokeWidth={on ? 3 : 1.8} />
                <Icon kind={d.kind} />
                <text y={33} fontSize="10" fill="#fff" textAnchor="middle" opacity=".85">{LABEL[d.kind].split(" ")[0]} {d.kind === "internet" ? "" : d.id.toUpperCase()}</text>
              </g>
            );
          })}
        </svg>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Btn on onClick={() => setResult(check(devs, links))}><CheckCircle2 size={14} />Check connections</Btn>
        <Btn onClick={del} disabled={!pick || pick === "net"}><Trash2 size={14} />Delete selected</Btn>
        <Btn onClick={() => { setDevs(START.devs); setLinks(START.links); setPick(null); setResult(null); }}><RotateCcw size={14} />Reset</Btn>
        <p className="text-xs text-muted-foreground">{mode === "connect" ? (pick ? "Now tap a second device to add or remove a cable." : "Tap two devices to connect them. Drag to move.") : "Drag devices around. Tap one to select it."}</p>
      </div>
      {result && (
        <ul className="mt-4 grid gap-1.5 rounded-xl border border-border bg-card p-4 text-sm" aria-live="polite">
          {result.out.map((o, i) => <li key={i} className="flex items-start gap-2">{o.ok ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-[#0f9f6e]" /> : <XCircle size={16} className="mt-0.5 shrink-0 text-[#e5484d]" />}{o.text}</li>)}
        </ul>
      )}
    </div>
  );
}

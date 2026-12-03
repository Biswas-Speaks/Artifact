/**
 * Custom animated SVG scenes for the Library ideas (320 × 180).
 * phase 0 = the problem; phase k ≥ 1 = solution built up step by step.
 * Earlier steps stay still; only the newest layer animates (class ia-new).
 */
import { createContext, useContext, type CSSProperties, type ReactNode } from "react";
import "./ideas.css";

const C = {
  ink: "var(--foreground)", mute: "var(--muted-foreground)", card: "var(--card)", line: "var(--border)",
  acc: "var(--accent)", bg: "var(--background)", red: "#e5484d", green: "#0f9f6e", amber: "#f59e0b",
  blue: "var(--shape-blue)", yellow: "var(--shape-yellow)", mint: "var(--shape-mint)", coral: "var(--shape-coral)", violet: "var(--shape-violet)",
  paper: "#fffcf3",
};
const d = (s: number, extra?: CSSProperties) => ({ "--d": `${s}s`, ...extra }) as CSSProperties;

type Layer = { phase: number; children: ReactNode };
const Prob = ({ phase, children }: Layer) => (phase === 0 ? <g className="ia-new">{children}</g> : null);
/** In card previews every layer animates in; in the player only the newest one does. */
const AllNew = createContext(false);
function Step({ k, phase, children }: Layer & { k: number }) {
  const all = useContext(AllNew);
  return phase >= k ? <g className={phase === k || all ? "ia-new" : undefined}>{children}</g> : null;
}

function Box({ x, y, w, h, r = 8, fill = C.card, stroke = C.line, className, style }: { x: number; y: number; w: number; h: number; r?: number; fill?: string; stroke?: string; className?: string; style?: CSSProperties }) {
  return <rect x={x} y={y} width={w} height={h} rx={r} fill={fill} stroke={stroke} strokeWidth="1.2" className={className} style={style} />;
}
function Ln({ x, y, w, fill = C.ink, o = 0.16, h = 5, className, style }: { x: number; y: number; w: number; fill?: string; o?: number; h?: number; className?: string; style?: CSSProperties }) {
  return <rect x={x} y={y} width={w} height={h} rx={h / 2} fill={fill} opacity={o} className={className} style={style} />;
}
function T({ x, y, children, s = 9, w = 500, fill = C.ink, a = "start", mono, className, style }: { x: number; y: number; children: ReactNode; s?: number; w?: number; fill?: string; a?: "start" | "middle" | "end"; mono?: boolean; className?: string; style?: CSSProperties }) {
  return <text x={x} y={y} fontSize={s} fontWeight={w} fill={fill} textAnchor={a} className={`${mono ? "mono " : ""}${className ?? ""}`} style={style}>{children}</text>;
}
function Pill({ x, y, w, label, fill = C.acc, text = "#fff", h = 18, className, style, s = 8.5 }: { x: number; y: number; w: number; label: ReactNode; fill?: string; text?: string; h?: number; className?: string; style?: CSSProperties; s?: number }) {
  return <g className={className} style={style}><rect x={x} y={y} width={w} height={h} rx={h / 2} fill={fill} /><T x={x + w / 2} y={y + h / 2 + s / 2.8} s={s} w={650} fill={text} a="middle">{label}</T></g>;
}
/** Speech bubble for the problem's question. */
function Ask({ x, y, w, children, del = 1.2 }: { x: number; y: number; w: number; children: ReactNode; del?: number }) {
  return <g className="ia-pop" style={d(del)}><path d={`M${x + 8} ${y}h${w - 16}a8 8 0 0 1 8 8v12a8 8 0 0 1-8 8h-${w - 30}l-8 7v-7h-0a8 8 0 0 1-8-8v-12a8 8 0 0 1 8-8z`} fill="#fff4dc" stroke={C.amber} strokeOpacity=".6" /><T x={x + w / 2} y={y + 18} s={8.5} w={650} fill="#a35a00" a="middle">{children}</T></g>;
}
function Bad({ x, y, w, label, del = 1.8 }: { x: number; y: number; w: number; label: string; del?: number }) {
  return <Pill x={x} y={y} w={w} label={label} fill={C.red} className="ia-pop" style={d(del)} />;
}
function Good({ x, y, w, label, del = 0.8 }: { x: number; y: number; w: number; label: ReactNode; del?: number }) {
  return <g className="ia-pop" style={d(del)}><rect x={x} y={y} width={w} height={18} rx={9} fill={C.green} opacity=".14" /><T x={x + w / 2} y={y + 12.3} s={8.5} w={650} fill={C.green} a="middle">{label}</T></g>;
}
function Arrow({ d: path, del = 0.2, len = 120, color = C.acc }: { d: string; del?: number; len?: number; color?: string }) {
  return <path d={path} fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="ia-draw" style={d(del, { ["--len" as string]: len })} markerEnd="url(#ia-arrow)" />;
}
function Check({ x, y, r = 7, del = 0 }: { x: number; y: number; r?: number; del?: number }) {
  return <g className="ia-pop" style={d(del)}><circle cx={x} cy={y} r={r} fill={C.green} /><path d={`M${x - r * 0.45} ${y}l${r * 0.3} ${r * 0.32} ${r * 0.55}-${r * 0.6}`} stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" /></g>;
}
function Doc({ x, y, w = 70, h = 92, fill = C.paper, lines = 5 }: { x: number; y: number; w?: number; h?: number; fill?: string; lines?: number }) {
  return <g><Box x={x} y={y} w={w} h={h} r={4} fill={fill} />{Array.from({ length: lines }, (_, i) => <Ln key={i} x={x + 9} y={y + 14 + i * 13} w={i % 3 === 2 ? (w - 18) * 0.6 : w - 18} fill="#151515" o={0.2} />)}</g>;
}
function Phone({ x, y, w = 64, h = 120 }: { x: number; y: number; w?: number; h?: number }) {
  return <g><rect x={x} y={y} width={w} height={h} rx={12} fill={C.card} stroke={C.mute} strokeOpacity=".6" strokeWidth="2" /><Ln x={x + w / 2 - 9} y={y + 6} w={18} h={3} o={0.3} /></g>;
}

/* ── Scenes ─────────────────────────────────────────────────────────── */
const SCENES: Record<string, (p: number) => ReactNode> = {
  publish: (p) => <>
    <Prob phase={p}>
      <g className="ia-up" style={d(0.1)}><Box x={70} y={26} w={140} h={92} r={8} /><Box x={78} y={34} w={124} h={70} r={4} fill={C.bg} /><T x={140} y={66} s={12} w={700} a="middle">Hello, world</T><T x={140} y={80} s={7} fill={C.mute} a="middle">file:///my-site/index.html</T><path d="M56 124h168l-10 10H66z" fill={C.mute} opacity=".35" /></g>
      {[[248, 40], [262, 92], [236, 140]].map(([x, y], i) => <g key={i} className="ia-pop" style={d(0.6 + i * 0.25)}><circle cx={x} cy={y} r={11} fill={[C.coral, C.blue, C.mint][i]} /><T x={x} y={y + 4} s={11} w={800} fill="#fff" a="middle">?</T></g>)}
      <Ask x={14} y={140} w={160} del={1.4}>Friends can't open it</Ask>
    </Prob>
    <Step k={1} phase={p}>
      <g className="ia-pop" style={d(0.05)}><Box x={18} y={22} w={124} h={92} /><T x={28} y={40} s={9.5} w={700}>New artifact</T><T x={28} y={52} s={6.5} fill={C.mute}>Give it a name</T><Box x={28} y={60} w={104} h={18} r={5} fill={C.bg} /><T x={34} y={72} s={8} mono className="ia-type" style={d(0.5)}>my-first-site</T><Pill x={28} y={88} w={104} label="Create & open editor" s={7.5} className="ia-pop" style={d(1.3)} /></g>
    </Step>
    <Step k={2} phase={p}>
      <g className="ia-up" style={d(0.05)}><Box x={152} y={22} w={152} h={92} /><T x={160} y={36} s={6.5} w={700} fill={C.mute}>PAGES</T>{["index.html", "style.css", "script.js"].map((f, i) => <g key={f}><rect x={158} y={41 + i * 15} width={52} height={12} rx={3} fill={i === 0 ? C.acc : "transparent"} opacity={i === 0 ? 0.18 : 1} /><T x={162} y={50 + i * 15} s={6.5} mono>{f}</T></g>)}
        {["<main>", "  <h1>Hello</h1>", "  <p>My site</p>", "</main>"].map((l, i) => <T key={l} x={218} y={40 + i * 13} s={7} mono fill={i % 3 ? C.ink : C.acc} className="ia-left" style={d(0.4 + i * 0.25)}>{l}</T>)}
        <Good x={218} y={92} w={58} label="Saved" del={1.6} /></g>
    </Step>
    <Step k={3} phase={p}>
      <g className="ia-up" style={d(0.05)}><Box x={18} y={124} w={124} h={50} /><T x={26} y={136} s={6.5} w={700} fill={C.mute}>LIVE PREVIEW</T><T x={80} y={155} s={12} w={700} a="middle" className="ia-pop" style={d(0.4)}>Hello, world</T><T x={80} y={166} s={7} fill={C.mute} a="middle" className="ia-fade" style={d(0.8)}>My site</T></g>
    </Step>
    <Step k={4} phase={p}>
      <g className="ia-up" style={d(0.05)}><Box x={152} y={124} w={152} h={50} /><T x={160} y={138} s={8.5} w={700}>Publish artifact</T><Box x={160} y={144} w={90} h={16} r={4} fill={C.bg} /><T x={165} y={155} s={7} mono>my-first-site</T><Good x={254} y={143} w={46} label="Available" del={0.6} /></g>
      <g className="ia-pop" style={d(1.1)}><circle cx={290} cy={30} r={13} fill={C.acc} opacity=".14" /><circle cx={290} cy={30} r={9} fill="none" stroke={C.acc} strokeWidth="1.5" /><path d="M281 30h18M290 21c-4 5-4 13 0 18M290 21c4 5 4 13 0 18" fill="none" stroke={C.acc} strokeWidth="1.2" /></g>
      <Pill x={176} y={8} w={102} label="my-first-site.biswa.io ✓" fill={C.green} s={7} className="ia-pop" style={d(1.4)} />
    </Step>
  </>,

  resume: (p) => <>
    <Prob phase={p}>
      <g className="ia-up" style={d(0.1)}><Doc x={40} y={22} w={88} h={120} lines={7} /><Pill x={108} y={14} w={30} h={14} label="PDF" fill={C.red} s={7} /><T x={84} y={156} s={8} fill={C.mute} a="middle" mono>resume.pdf</T></g>
      <g className="ia-pop" style={d(0.7)}><circle cx={92} cy={84} r={7} fill="none" stroke={C.ink} strokeWidth="2" /><circle cx={92} cy={84} r={7} fill="none" stroke={C.acc} className="ia-pulse" style={d(1)} /></g>
      {[0, 1, 2].map(i => <g key={i} className="ia-pop" style={d(0.9 + i * 0.2)}><rect x={176 + i * 42} y={34} width={34} height={34} rx={6} fill={C.line} strokeDasharray="3 3" stroke={C.mute} strokeOpacity=".5" /><T x={193 + i * 42} y={56} s={12} w={800} fill={C.mute} a="middle">?</T></g>)}
      <Ask x={168} y={92} w={136} del={1.5}>Where are the projects?</Ask>
    </Prob>
    <Step k={1} phase={p}>
      <g className="ia-left" style={d(0.05)}><Box x={12} y={16} w={136} h={112} fill="#1d1b2e" stroke="#1d1b2e" />{[["const ENV = {", "#c9c3ff"], ["  name: \"Priya\",", "#fff"], ["  skills: [\"Code\",", "#fff"], ["    \"Design\"],", "#fff"], ["  projects: 6", "#a9f0d1"], ["};", "#c9c3ff"]].map(([t, f], i) => <T key={i} x={22} y={34 + i * 15} s={8} mono fill={f} className="ia-left" style={d(0.2 + i * 0.15)}>{t}</T>)}</g>
    </Step>
    <Step k={2} phase={p}>
      <g>{["All", "Design", "Code"].map((c, i) => <g key={c} className="ia-pop" style={d(0.1 + i * 0.1)}><rect x={160 + i * 46} y={16} width={42} height={16} rx={8} fill={i === 2 ? C.acc : C.card} stroke={C.acc} /><T x={181 + i * 46} y={27} s={7.5} w={600} fill={i === 2 ? "#fff" : C.ink} a="middle">{c}</T></g>)}
        {["App", "Poster", "Website", "Logo"].map((t, i) => <g key={t} className="ia-pop" style={d(0.4 + i * 0.1, { opacity: i % 2 ? 0.25 : 1 })}><Box x={160 + (i % 2) * 70} y={40 + Math.floor(i / 2) * 42} w={64} h={36} fill={i % 2 ? C.card : "color-mix(in srgb, var(--accent) 14%, var(--card))"} /><T x={192 + (i % 2) * 70} y={62 + Math.floor(i / 2) * 42} s={8} w={600} a="middle">{t}</T></g>)}</g>
      <Arrow d="M148 60 C152 60 152 40 156 30" del={0.1} len={40} />
    </Step>
    <Step k={3} phase={p}>
      <Pill x={40} y={144} w={120} label="priya.biswa.io" fill={C.ink} text={C.bg} className="ia-pop" style={d(0.1)} />
      <Check x={168} y={153} del={0.5} />
      {[0, 1, 2].map(i => <g key={i} className="ia-pop" style={d(0.8 + i * 0.15)}><circle cx={214 + i * 30} cy={153} r={10} fill={[C.blue, C.coral, C.mint][i]} /><T x={214 + i * 30} y={156} s={7} w={700} fill="#fff" a="middle">{["in", "@", "cv"][i]}</T></g>)}
    </Step>
  </>,

  register: (p) => <>
    <Prob phase={p}>
      {[["Count me in!", 0], ["Name: Ravi, 9B", 1], ["Good morning!", 0], ["Me + 2 friends", 1], ["Who else?", 0], ["Phone: 98…", 1]].map(([t, r], i) => <g key={i} className={r ? "" : "ia-up"} style={d(i * 0.15)}><g className={r ? "ia-out" : ""} style={d(1.2 + i * 0.15)}><rect x={r ? 120 : 16} y={10 + i * 25} width={110} height={19} rx={9} fill={r ? "color-mix(in srgb, var(--accent) 22%, var(--card))" : C.line} stroke={r ? C.red : "none"} strokeDasharray="3 2" /><T x={r ? 128 : 24} y={23 + i * 25} s={8}>{t}</T></g></g>)}
      <Bad x={236} y={150} w={76} label="3 entries lost" del={2.2} />
    </Prob>
    <Step k={1} phase={p}>
      <g className="ia-up" style={d(0.05)}><Box x={14} y={12} w={124} h={156} /><T x={24} y={28} s={9} w={700}>Science fair</T>
        {["Name", "Class", "Phone"].map((l, i) => <g key={l}><T x={24} y={46 + i * 34} s={7} fill={C.mute}>{l} *</T><Box x={24} y={50 + i * 34} w={104} h={16} r={4} fill={C.bg} stroke={i === 2 ? C.red : C.line} /><T x={29} y={61 + i * 34} s={7.5} mono className="ia-type" style={d(0.3 + i * 0.4)}>{["Ravi Kumar", "9B", "98765"][i]}</T></g>)}
        <T x={24} y={130} s={6.5} fill={C.red} w={600} className="ia-pop" style={d(1.6)}>Phone needs 10 digits</T>
        <Pill x={24} y={142} w={104} label="Submit" className="ia-pop" style={d(1.9)} /></g>
    </Step>
    <Step k={2} phase={p}>
      <Arrow d="M140 90 H160" del={0.05} len={24} />
      <g className="ia-up" style={d(0.15)}><Box x={166} y={20} w={142} h={102} r={6} /><rect x={166} y={20} width={142} height={18} rx={6} fill={C.green} opacity=".16" /><T x={174} y={32} s={7} w={700} fill={C.green}>Name · Class · Phone</T>
        {["Ravi · 9B · ✓", "Meera · 10A · ✓", "Arjun · 9C · ✓", "Sara · 8A · ✓"].map((r, i) => <g key={r} className="ia-left" style={d(0.5 + i * 0.3)}><line x1={166} x2={308} y1={56 + i * 18 - 12} y2={56 + i * 18 - 12} stroke={C.line} /><T x={174} y={56 + i * 18} s={7.5}>{r}</T></g>)}</g>
    </Step>
    <Step k={3} phase={p}>
      <g className="ia-pop" style={d(0.1)}><Box x={166} y={132} w={142} h={36} /><T x={176} y={154} s={15} w={800} fill={C.acc}>86</T><T x={206} y={148} s={7} fill={C.mute}>registered</T><T x={206} y={159} s={7} mono fill={C.mute}>fair.biswa.io</T></g>
      <circle cx={296} cy={142} r={4} fill={C.green} className="ia-blink" />
    </Step>
  </>,

  quiz: (p) => <>
    <Prob phase={p}>
      <g className="ia-up" style={d(0.1)}><Doc x={30} y={24} w={80} h={110} lines={6} /></g>
      <g className="ia-pop" style={d(0.4)}><circle cx={168} cy={70} r={30} fill={C.card} stroke={C.amber} strokeWidth="3" /><line x1={168} y1={70} x2={168} y2={50} stroke={C.amber} strokeWidth="3" strokeLinecap="round" className="ia-spin" style={{ transformOrigin: "168px 70px", transformBox: "view-box" }} /><circle cx={168} cy={70} r={3} fill={C.amber} /></g>
      {["Mon", "Tue", "Wed", "Thu"].map((dd, i) => <Pill key={dd} x={214} y={30 + i * 22} w={44} h={16} label={dd} fill={i === 3 ? C.red : C.line} text={i === 3 ? "#fff" : C.ink} className="ia-pop" style={d(0.6 + i * 0.3)} s={7.5} />)}
      <Ask x={60} y={142} w={150} del={1.9}>Result: next week…</Ask>
    </Prob>
    <Step k={1} phase={p}>
      <g className="ia-up" style={d(0.05)}><Box x={16} y={14} w={288} h={66} /><T x={28} y={36} s={11} w={700}>Q3. 2⁵ = ?</T>
        {["16", "32", "64"].map((o, i) => <g key={o} className="ia-pop" style={d(0.3 + i * 0.12)}><Box x={28 + i * 70} y={46} w={60} h={22} r={6} fill={C.bg} /><T x={58 + i * 70} y={61} s={9} w={600} a="middle">{o}</T></g>)}</g>
    </Step>
    <Step k={2} phase={p}>
      <g className="ia-pop" style={d(0.2)}><rect x={98} y={46} width={60} height={22} rx={6} fill={C.green} /><T x={128} y={61} s={9} w={700} fill="#fff" a="middle">32 ✓</T></g>
      <g className="ia-pop" style={d(0.4)}><circle cx={120} cy={62} r={5} fill="none" stroke={C.ink} strokeWidth="1.5" /></g>
      <T x={234} y={61} s={8} w={600} fill={C.green} className="ia-fade" style={d(0.7)}>Correct!</T>
      <T x={28} y={98} s={9} mono fill={C.green} className="ia-type" style={d(0.9)}>2 × 2 × 2 × 2 × 2 = 32</T>
    </Step>
    <Step k={3} phase={p}>
      <g className="ia-up" style={d(0.05)}><Box x={16} y={116} w={288} h={50} /><T x={28} y={136} s={8} fill={C.mute}>Your score</T><rect x={28} y={145} width={190} height={9} rx={4.5} fill={C.line} /><rect x={28} y={145} width={152} height={9} rx={4.5} fill={C.green} className="ia-fill" style={d(0.3)} /><T x={232} y={153} s={14} w={800}>8 / 10</T></g>
      <Good x={200} y={92} w={104} label="Saved to Sheet" del={1.1} />
    </Step>
  </>,

  notes: (p) => <>
    <Prob phase={p}>
      {[["WhatsApp", 20, 20, -8, C.mint], ["Board photo", 150, 14, 6, C.blue], ["Notebook", 90, 70, -3, C.yellow], ["PDF", 224, 84, 9, C.coral], ["Email", 30, 120, 5, C.violet], ["Voice note", 180, 136, -6, C.yellow]].map(([t, x, y, r, f], i) => <g key={i} className="ia-float" style={d(i * 0.3, { ["--r" as string]: `${r}deg` })}><g className="ia-pop" style={d(i * 0.15)}><rect x={x as number} y={y as number} width={82} height={26} rx={4} fill={f as string} opacity=".85" /><T x={(x as number) + 41} y={(y as number) + 17} s={8.5} w={650} fill="#1b1300" a="middle">{t}</T></g></g>)}
    </Prob>
    <Step k={1} phase={p}>
      {[["Chat", C.mint], ["Photo", C.blue], ["PDF", C.coral]].map(([t, f], i) => <g key={t} className="ia-left" style={d(i * 0.15)}><rect x={10} y={30 + i * 40} width={50} height={24} rx={4} fill={f} opacity=".85" /><T x={35} y={46 + i * 40} s={8} w={650} fill="#1b1300" a="middle">{t}</T></g>)}
      {[0, 1, 2].map(i => <Arrow key={i} d={`M62 ${42 + i * 40} C80 ${42 + i * 40} 80 86 94 86`} del={0.4 + i * 0.1} len={60} />)}
      <g className="ia-pop" style={d(0.7)}><Box x={100} y={18} w={150} h={136} fill={C.paper} /><T x={112} y={38} s={10} w={700} fill="#1b1300">Chapter 4 · Light</T>{[0, 1, 2, 3, 4].map(i => <Ln key={i} x={112} y={50 + i * 14} w={i === 2 ? 70 : 126} fill="#151515" o={0.18} />)}<path d="M120 132l20-22 20 14 22-26" stroke={C.acc} strokeWidth="2" fill="none" /></g>
    </Step>
    <Step k={2} phase={p}>
      <g className="ia-pop" style={d(0.2)}><path d="M228 58h74a6 6 0 0 1 6 6v18a6 6 0 0 1-6 6h-64l-10 8z" fill={C.acc} /><T x={268} y={76} s={8} w={650} fill="#fff" a="middle">Great diagram!</T></g>
      {[0, 1, 2].map(i => <circle key={i} cx={266 + i * 14} cy={106} r={8} fill={[C.coral, C.blue, C.mint][i]} stroke={C.bg} strokeWidth="2" className="ia-pop" style={d(0.6 + i * 0.12)} />)}
      <T x={262} y={128} s={7} fill={C.mute} className="ia-fade" style={d(1)}>Class can comment</T>
    </Step>
    <Step k={3} phase={p}>
      <rect x={94} y={12} width={162} height={148} rx={10} fill="none" stroke={C.acc} strokeWidth="2" className="ia-draw" style={d(0.1, { ["--len" as string]: 640 })} />
      <Pill x={130} y={160} w={90} h={18} label="▶ Present" fill={C.green} className="ia-pop" style={d(0.8)} />
    </Step>
  </>,

  status: (p) => <>
    <Prob phase={p}>
      {[["email.txt", 14, C.blue, -10], ["photo.jpg", 92, C.coral, 8], ["report.xlsx", 168, C.mint, -4], ["voice note", 240, C.yellow, 10]].map(([t, x, f, r], i) => <g key={i} className="ia-drop" style={d(0.2 + i * 0.35)}><rect x={x as number} y={128} width={68} height={28} rx={i === 3 ? 14 : 5} fill={f as string} opacity=".85" transform={`rotate(${r} ${(x as number) + 34} 142)`} /><T x={(x as number) + 34} y={146} s={8} w={650} fill="#1b1300" a="middle">{t}</T></g>)}
      <Ask x={70} y={20} w={170} del={1.8}>Who did what today?</Ask>
    </Prob>
    <Step k={1} phase={p}>
      <g className="ia-up" style={d(0.05)}><Phone x={16} y={20} w={72} h={140} />{["Done today", "Blockers", "Hours"].map((l, i) => <g key={l}><T x={24} y={46 + i * 28} s={6.5} fill={C.mute}>{l}</T><rect x={24} y={50 + i * 28} width={56} height={10} rx={3} fill={C.line} /><rect x={24} y={50 + i * 28} width={[48, 30, 20][i]} height={10} rx={3} fill={C.acc} opacity=".5" className="ia-fill" style={d(0.4 + i * 0.35)} /></g>)}<Pill x={24} y={134} w={56} h={14} label="Send" s={7} className="ia-pop" style={d(1.5)} /></g>
    </Step>
    <Step k={2} phase={p}>
      <Arrow d="M92 90 H108" del={0.05} len={20} />
      <g className="ia-up" style={d(0.1)}><Box x={112} y={30} w={92} h={120} r={6} /><rect x={112} y={30} width={92} height={16} rx={6} fill={C.green} opacity=".16" /><T x={118} y={41} s={6.5} w={700} fill={C.green}>Name · Date · ✓</T>
        {["Asha", "Vikram", "Neha", "Ravi", "Imran"].map((n, i) => <T key={n} x={118} y={60 + i * 18} s={7.5} className="ia-left" style={d(0.4 + i * 0.2)}>{n} · 03 Dec ✓</T>)}</g>
    </Step>
    <Step k={3} phase={p}>
      <Arrow d="M206 90 H214" del={0.05} len={12} />
      <g className="ia-up" style={d(0.1)}><Box x={218} y={30} w={90} h={120} />{[60, 85, 45, 95, 70].map((h, i) => <rect key={i} x={228 + i * 15} y={118 - h * 0.7} width={10} height={h * 0.7} rx={2} fill={C.acc} className="ia-grow" style={d(0.3 + i * 0.12)} />)}<line x1={226} x2={300} y1={118} y2={118} stroke={C.line} /><T x={263} y={138} s={9} w={800} fill={C.green} a="middle" className="ia-pop" style={d(1)}>12 / 12 sent</T></g>
    </Step>
  </>,

  survey: (p) => <>
    <Prob phase={p}>
      <g className="ia-up" style={d(0.1)}><rect x={30} y={22} width={84} height={116} rx={6} fill={C.paper} stroke={C.line} /><rect x={58} y={16} width={28} height={10} rx={3} fill="#8a6d3b" />{[0, 1, 2, 3, 4].map(i => <Ln key={i} x={40} y={42 + i * 16} w={i % 2 ? 40 : 64} fill="#151515" o={0.2} />)}</g>
      {[0, 1, 2, 3].map(i => <rect key={i} x={150 + (i % 2) * 48} y={24 + Math.floor(i / 2) * 48} width={42} height={42} rx={6} fill={[C.blue, C.mint, C.coral, C.violet][i]} opacity=".7" className="ia-float" style={d(i * 0.25, { ["--r" as string]: `${(i % 2 ? 1 : -1) * 6}deg` })} />)}
      <Ask x={120} y={136} w={186} del={1.4}>Where was this photo taken?</Ask>
    </Prob>
    <Step k={1} phase={p}>
      <g className="ia-up" style={d(0.05)}><Phone x={16} y={14} w={112} h={152} /><T x={26} y={38} s={8.5} w={700}>Site survey</T><T x={26} y={54} s={6.5} fill={C.mute}>Location</T><Box x={26} y={58} w={92} h={18} r={4} fill={C.bg} /><T x={42} y={70} s={7.5} mono fill={C.green} className="ia-type" style={d(0.5)}>19.81, 85.83</T>
        <g><circle cx={34} cy={67} r={4} fill={C.green} /><circle cx={34} cy={67} r={4} fill={C.green} className="ia-pulse" /></g></g>
    </Step>
    <Step k={2} phase={p}>
      <g className="ia-pop" style={d(0.1)}><rect x={26} y={84} width={92} height={50} rx={6} fill="url(#ia-photo)" /><path d="M36 124l18-18 14 12 10-8 20 14z" fill="#fff" opacity=".55" /></g>
      <Pill x={26} y={140} w={92} h={16} label="Saved to Drive" fill={C.green} s={7} className="ia-pop" style={d(0.7)} />
    </Step>
    <Step k={3} phase={p}>
      <g className="ia-up" style={d(0.05)}><rect x={146} y={16} width={162} height={150} rx={10} fill="color-mix(in srgb, var(--accent) 7%, var(--card))" stroke={C.line} />{Array.from({ length: 9 }, (_, i) => <line key={i} x1={146 + i * 18} x2={146 + i * 18} y1={16} y2={166} stroke={C.ink} opacity=".05" />)}
        <path d="M156 150 C190 120 200 70 250 60 S300 30 300 26" fill="none" stroke={C.green} strokeWidth="3" strokeDasharray="6 5" className="ia-draw" style={d(0.2, { ["--len" as string]: 260 })} /></g>
      {[[180, 116], [232, 64], [290, 36]].map(([x, y], i) => <g key={i} className="ia-drop" style={d(0.7 + i * 0.25)}><path d={`M${x} ${y}c-6-8-10-12-10-17a10 10 0 0 1 20 0c0 5-4 9-10 17z`} fill={i === 1 ? C.red : C.acc} /><circle cx={x} cy={y - 17} r={3.5} fill="#fff" /></g>)}
      <Pill x={196} y={72} w={56} h={16} label="Pole 14" fill={C.ink} text={C.bg} s={7} className="ia-pop" style={d(1.6)} />
    </Step>
  </>,

  csv: (p) => <>
    <Prob phase={p}>
      <g className="ia-shake" style={{ transformOrigin: "60px 80px", transformBox: "view-box" }}><path d="M40 40h40l-16 40 16 40H40l16-40z" fill={C.amber} opacity=".9" /></g>
      {["Day 1", "Day 2", "Day 3"].map((t, i) => <Pill key={t} x={110} y={36 + i * 28} w={60} h={20} label={t} fill={i === 2 ? C.red : C.line} text={i === 2 ? "#fff" : C.ink} className="ia-pop" style={d(0.3 + i * 0.5)} />)}
      <Ask x={176} y={120} w={132} del={1.8}>Is the chart ready yet?</Ask>
    </Prob>
    <Step k={1} phase={p}>
      <g className="ia-up" style={d(0.05)}><rect x={14} y={14} width={130} height={70} rx={10} fill="none" stroke={C.acc} strokeOpacity=".6" strokeWidth="2" strokeDasharray="6 5" /><T x={79} y={74} s={7} fill={C.mute} a="middle">Drop a CSV here</T></g>
      <g className="ia-drop" style={d(0.4)}><rect x={50} y={30} width={58} height={26} rx={5} fill={C.mint} /><T x={79} y={47} s={8.5} w={700} fill="#1b1300" a="middle">sales.csv</T></g>
    </Step>
    <Step k={2} phase={p}>
      <g className="ia-up" style={d(0.1)}><Box x={14} y={96} w={130} h={70} /><T x={24} y={124} s={15} w={800} fill={C.green}>₹4,82,000</T><T x={24} y={138} s={7.5} fill={C.mute}>Total sales · 6 months</T>
        <path d="M24 151h6v-4a3 3 0 0 1 6 0v4h0" fill="none" stroke={C.mute} strokeWidth="1.2" /><rect x={23} y={150} width={14} height={9} rx={2} fill={C.mute} opacity=".6" /><T x={42} y={158} s={6.5} fill={C.mute}>stays in your browser</T></g>
    </Step>
    <Step k={3} phase={p}>
      <g><line x1={160} x2={306} y1={150} y2={150} stroke={C.line} />{[52, 74, 61, 96, 83, 112].map((h, i) => <g key={i}><rect x={166 + i * 23} y={150 - h} width={16} height={h} rx={3} fill={i === 5 ? C.acc : "color-mix(in srgb, var(--accent) 45%, var(--card))"} className="ia-grow" style={d(0.1 + i * 0.12)} /><T x={174 + i * 23} y={162} s={6.5} fill={C.mute} a="middle">{["Jan", "Feb", "Mar", "Apr", "May", "Jun"][i]}</T></g>)}</g>
    </Step>
  </>,

  quote: (p) => {
    const rows: [string, string, string, string][] = [["Cable", "120", "45", "5,400"], ["Switch", "4", "2,150", "8,600"], ["Rack", "1", "4,900", "4,900"]];
    return <>
      <Prob phase={p}>
        <g className="ia-up" style={d(0.1)}><rect x={30} y={20} width={260} height={126} rx={6} fill={C.paper} stroke={C.line} transform="rotate(-1.5 160 83)" />
          {["Cable 120 × 45 = 5,400", "Switch 4 × 2,150 = 8,500", "Rack 1 × 4,900 = 4,900", "Total ₹18,800"].map((t, i) => <text key={t} x={48} y={46 + i * 24} fontSize={i === 3 ? 12 : 10.5} fontWeight={i === 3 ? 700 : 400} fill="#2a2a6e" className="ia-left" style={d(0.2 + i * 0.25, { fontFamily: "\"Segoe Print\", \"Comic Sans MS\", cursive" })}>{t}</text>)}
          <path d="M168 76h58" stroke={C.red} strokeWidth="2" className="ia-draw" style={d(1.3, { ["--len" as string]: 60 })} /></g>
        <g className="ia-stamp" style={d(1.6)}><rect x={176} y={110} width={118} height={26} rx={5} fill="#ffffffee" stroke={C.red} strokeWidth="2.5" /><T x={235} y={127} s={10} w={800} fill={C.red} a="middle">WRONG TOTAL</T></g>
      </Prob>
      <Step k={1} phase={p}>
        <g className="ia-up" style={d(0.05)}><Box x={12} y={12} w={296} h={110} r={6} /><rect x={12} y={12} width={296} height={18} rx={6} fill={C.ink} opacity=".06" />{["Item", "Qty", "Rate"].map((h, i) => <T key={h} x={[22, 140, 196][i]} y={25} s={7} w={700} fill={C.mute}>{h}</T>)}
          {rows.map((r, i) => <g key={r[0]} className="ia-left" style={d(0.3 + i * 0.25)}><T x={22} y={46 + i * 18} s={8.5} mono>{r[0]}</T><T x={140} y={46 + i * 18} s={8.5} mono>{r[1]}</T><T x={196} y={46 + i * 18} s={8.5} mono>{r[2]}</T></g>)}</g>
      </Step>
      <Step k={2} phase={p}>
        <T x={300} y={25} s={7} w={700} fill={C.mute} a="end" className="ia-fade">Amount</T>
        {rows.map((r, i) => <g key={r[0]} className="ia-pop" style={d(0.2 + i * 0.2)}>{i === 1 && <rect x={256} y={36 + i * 18} width={48} height={14} rx={3} fill={C.green} opacity=".16" />}<T x={300} y={46 + i * 18} s={8.5} w={i === 1 ? 800 : 500} mono fill={i === 1 ? C.green : C.ink} a="end">{r[3]}</T></g>)}
        <g className="ia-left" style={d(0.9)}><line x1={20} x2={300} y1={92} y2={92} stroke={C.line} /><T x={22} y={106} s={8} mono fill={C.mute}>GST 18%</T><T x={300} y={106} s={8.5} mono fill={C.mute} a="end">3,402</T></g>
      </Step>
      <Step k={3} phase={p}>
        <g className="ia-up" style={d(0.1)}><rect x={12} y={128} width={190} height={34} rx={6} fill={C.green} opacity=".14" /><T x={22} y={150} s={9} w={700} fill={C.green}>Total</T><T x={194} y={151} s={14} w={800} fill={C.green} a="end">₹22,302</T></g>
        <Pill x={214} y={136} w={92} h={20} label="Export CSV" className="ia-pop" style={d(0.6)} />
        <g className="ia-drop" style={d(1.1)}><path d="M282 104h16l6 6v18h-22z" fill={C.mint} /><T x={292} y={124} s={5.5} w={800} fill="#1b1300" a="middle">CSV</T></g>
      </Step>
    </>;
  },

  network: (p) => {
    const N: Record<string, [number, number, string]> = { net: [44, 90, "Internet"], fw: [120, 90, "Firewall"], sw: [196, 90, "Switch"], pc: [276, 46, "PC"], cam: [276, 134, "CCTV"] };
    return <>
      <Prob phase={p}>
        <g>{Array.from({ length: 9 }, (_, i) => <Ln key={i} x={24} y={20 + i * 14} w={i % 3 === 2 ? 170 : 270} o={0.15} className="ia-left" style={d(i * 0.08)} />)}</g>
        <Ask x={96} y={140} w={190} del={1.2}>…which one connects to which switch?</Ask>
      </Prob>
      <Step k={1} phase={p}>
        {Object.entries(N).map(([k, [x, y, l]], i) => <g key={k} className="ia-pop" style={d(i * 0.15)}><rect x={x - 26} y={y - 15} width={52} height={30} rx={7} fill={C.card} stroke={k === "net" ? C.blue : C.acc} strokeWidth="1.6" /><T x={x} y={y + 3.5} s={8} w={650} a="middle">{l}</T></g>)}
      </Step>
      <Step k={2} phase={p}>
        {[["M70 90H94", 30], ["M146 90H170", 30], ["M222 82 L250 52", 45], ["M222 98 L250 128", 45]].map(([path, len], i) => <path key={i} d={path as string} stroke={C.green} strokeWidth="2.2" fill="none" className="ia-draw" style={d(i * 0.2, { ["--len" as string]: len })} />)}
        {[["M70 90H94"], ["M146 90H170"], ["M222 98 L250 128"]].map(([path], i) => <circle key={i} r={3} fill={C.amber} style={{ offsetPath: `path("${path}")`, animation: `cv-travel 1.4s ${0.8 + i * 0.3}s linear infinite` }} />)}
      </Step>
      <Step k={3} phase={p}>
        <g className="ia-pop" style={d(0.1)}><rect x={70} y={150} width={180} height={22} rx={11} fill={C.ink} /><path d="M86 161c4-5 12-5 16 0-4 5-12 5-16 0z" fill="none" stroke={C.bg} strokeWidth="1.4" /><circle cx={94} cy={161} r={2} fill={C.bg} /><T x={170} y={165} s={8.5} w={650} fill={C.bg} a="middle">Read-only link copied</T></g>
        <g className="ia-pop" style={d(0.5)}><rect x={96} y={10} width={128} height={20} rx={10} fill={C.green} opacity=".14" /><T x={160} y={23} s={7.5} w={650} fill={C.green} a="middle">Client can view, not edit</T></g>
      </Step>
    </>;
  },

  catalogue: (p) => <>
    <Prob phase={p}>
      {[["Steel bottle", "₹499"], ["Lunch box", "₹299"]].map(([n, pr], i) => <g key={n} className="ia-pop" style={d(0.1 + i * 0.2)}><Box x={24 + i * 100} y={20} w={88} h={96} /><rect x={32 + i * 100} y={28} width={72} height={44} rx={6} fill={i ? C.coral : C.amber} opacity=".55" /><T x={32 + i * 100} y={88} s={8.5} w={650}>{n}</T><T x={32 + i * 100} y={104} s={9}>{pr}</T></g>)}
      <g className="ia-stamp" style={d(1.1)}><rect x={60} y={58} width={110} height={24} rx={5} fill="#ffffffee" stroke={C.red} strokeWidth="2.5" /><T x={115} y={74} s={9.5} w={800} fill={C.red} a="middle">OUT OF DATE</T></g>
      <Ask x={150} y={128} w={156} del={1.7}>Ask the developer to change it?</Ask>
    </Prob>
    <Step k={1} phase={p}>
      <g className="ia-up" style={d(0.05)}><Box x={12} y={22} w={136} h={82} r={6} /><rect x={12} y={22} width={136} height={18} rx={6} fill={C.green} opacity=".16" /><T x={20} y={34} s={7} w={700} fill={C.green}>Item · Price</T>
        {[["Steel bottle", "499"], ["Lunch box", "299"], ["Tiffin set", "649"]].map(([n, pr], i) => <g key={n} className="ia-left" style={d(0.3 + i * 0.2)}><T x={20} y={56 + i * 18} s={8}>{n}</T><T x={140} y={56 + i * 18} s={8} mono a="end">{pr}</T></g>)}</g>
    </Step>
    <Step k={2} phase={p}>
      <g className="ia-pop" style={d(0.1)}><circle cx={168} cy={62} r={11} fill={C.acc} opacity=".14" /><g className="ia-spin" style={{ transformOrigin: "168px 62px", transformBox: "view-box", animationDuration: "3s" }}><path d="M161 58a8 8 0 0 1 14-2M175 66a8 8 0 0 1-14 2" stroke={C.acc} strokeWidth="1.8" fill="none" strokeLinecap="round" /></g></g>
      <g className="ia-up" style={d(0.3)}><Box x={192} y={18} w={114} h={102} /><rect x={200} y={26} width={98} height={46} rx={6} fill={C.amber} opacity=".55" /><T x={200} y={88} s={9} w={650}>Steel bottle</T><T x={200} y={106} s={10} w={700}>₹499</T></g>
    </Step>
    <Step k={3} phase={p}>
      <g><rect x={108} y={46} width={36} height={14} rx={3} fill={C.green} opacity=".16" className="ia-pop" style={d(0.1)} /><T x={140} y={56} s={8} mono w={800} fill={C.green} a="end" className="ia-pop" style={d(0.4)}>549</T></g>
      <Arrow d="M146 52 C170 52 172 104 196 104" del={0.7} len={80} color={C.green} />
      <g className="ia-pop" style={d(1.2)}><rect x={198} y={92} width={60} height={20} rx={4} fill={C.card} /><T x={200} y={106} s={10} w={800} fill={C.green}>₹549</T><circle cx={246} cy={102} r={4} fill={C.green} className="ia-pulse" /></g>
      <Good x={30} y={140} w={180} label="Edit the Sheet, not the code" del={1.5} />
    </Step>
  </>,

  stock: (p) => {
    const items: [string, number, boolean][] = [["Rice 25 kg", 40, false], ["Sugar 1 kg", 22, false], ["Oil 1 L", 3, true], ["Tea 500 g", 26, false]];
    return <>
      <Prob phase={p}>
        <g className="ia-up" style={d(0.1)}>{[0, 1, 2].map(r => <g key={r}><rect x={40} y={50 + r * 40} width={240} height={4} fill="#8a6d3b" />{Array.from({ length: 6 }, (_, i) => <rect key={i} x={50 + i * 38} y={30 + r * 40} width={28} height={20} rx={3} fill="#8a6d3b" opacity={(i + r) % 4 === 0 ? 0.12 : 0.45} />)}</g>)}</g>
        {[[80, 22], [176, 62], [236, 102]].map(([x, y], i) => <T key={i} x={x} y={y} s={22} w={800} fill="#a35a00" className="ia-pop" style={d(0.6 + i * 0.3)}>?</T>)}
        <Ask x={150} y={140} w={130} del={1.7}>How many are left?</Ask>
      </Prob>
      <Step k={1} phase={p}>
        <g className="ia-pop" style={d(0.05)}><ellipse cx={40} cy={36} rx={24} ry={8} fill={C.acc} opacity=".25" /><path d="M16 36v40c0 4 11 8 24 8s24-4 24-8V36" fill={C.acc} opacity=".15" stroke={C.acc} strokeOpacity=".4" /><ellipse cx={40} cy={36} rx={24} ry={8} fill="none" stroke={C.acc} strokeOpacity=".5" /><T x={40} y={100} s={7} fill={C.mute} a="middle">Database</T></g>
        {items.map(([n, q], i) => <g key={n} className="ia-left" style={d(0.3 + i * 0.15)}><T x={84} y={34 + i * 26} s={8.5}>{n}</T><rect x={150} y={26 + i * 26} width={120} height={9} rx={4.5} fill={C.line} /><T x={304} y={34 + i * 26} s={8.5} w={700} mono a="end">{n === "Oil 1 L" ? 4 : q}</T></g>)}
      </Step>
      <Step k={2} phase={p}>
        <g className="ia-pop" style={d(0.1)}><rect x={12} y={128} width={70} height={36} rx={6} fill={C.paper} stroke={C.line} /><T x={47} y={143} s={7} fill="#1b1300" a="middle">Sale</T><T x={47} y={156} s={8.5} w={800} fill="#1b1300" a="middle" mono>−1 Oil</T></g>
        <Arrow d="M84 140 C120 140 130 86 146 86" del={0.4} len={90} />
        <g className="ia-pop" style={d(1)}><rect x={284} y={76} width={22} height={14} rx={3} fill={C.card} /><T x={304} y={86} s={8.5} w={800} mono a="end" fill={C.red}>3</T></g>
        <T x={110} y={172} s={7} fill={C.mute} className="ia-fade" style={d(1.2)}>POST /api/sale → count updated</T>
      </Step>
      <Step k={3} phase={p}>
        {items.map(([n, q, low], i) => <rect key={n} x={150} y={26 + i * 26} width={Math.max(6, q * 2.8)} height={9} rx={4.5} fill={low ? C.red : C.green} className={`ia-fill${low ? " ia-blink" : ""}`} style={d(0.1 + i * 0.12)} />)}
        <Bad x={176} y={136} w={130} label="Low stock: Oil (3 left)" del={0.9} />
      </Step>
    </>;
  },

  faq: (p) => <>
    <Prob phase={p}>
      {["What are your timings?", "What are your timings?", "Timings please?", "Open on Sunday?", "What time do you open?"].map((t, i) => <g key={i} className="ia-pop" style={d(i * 0.3)}><rect x={14 + (i % 3) * 30} y={12 + i * 28} width={140} height={20} rx={10} fill={C.line} /><T x={24 + (i % 3) * 30} y={25 + i * 28} s={8}>{t}</T></g>)}
      <Bad x={230} y={74} w={70} label="×27 today" del={1.8} />
    </Prob>
    <Step k={1} phase={p}>
      <g className="ia-up" style={d(0.05)}><Box x={12} y={14} w={110} h={150} fill={C.paper} /><T x={22} y={32} s={9} w={700} fill="#1b1300">Clinic FAQ</T>
        {[["Timings", "9 am–8 pm"], ["Days", "Mon–Sat"], ["Fee", "₹300"], ["Parking", "Yes"]].map(([k, v], i) => <g key={k} className="ia-left" style={d(0.3 + i * 0.15)}><T x={22} y={52 + i * 26} s={6.5} fill="#6b6b6b">{k}</T><T x={22} y={63 + i * 26} s={8.5} w={650} fill="#1b1300">{v}</T></g>)}</g>
    </Step>
    <Step k={2} phase={p}>
      <g className="ia-pop" style={d(0.05)}><rect x={176} y={14} width={130} height={20} rx={10} fill={C.line} /><T x={186} y={27} s={8}>What are your timings?</T></g>
      <g className="ia-pop" style={d(0.4)}><rect x={186} y={44} width={58} height={36} rx={8} fill={C.card} stroke={C.acc} /><rect x={207} y={56} width={16} height={12} rx={2} fill={C.acc} /><path d="M210 56v-3a5 5 0 0 1 10 0v3" stroke={C.acc} strokeWidth="1.6" fill="none" /><T x={215} y={92} s={6.5} fill={C.mute} a="middle">Secret Proxy</T></g>
      <Arrow d="M190 36 L204 44" del={0.3} len={20} />
      <g className="ia-pop" style={d(0.8)}><circle cx={282} cy={62} r={14} fill={C.violet} opacity=".3" /><path d="M282 52l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill={C.violet} /><T x={282} y={92} s={6.5} fill={C.mute} a="middle">AI API</T></g>
      <path d="M246 62 H266" stroke={C.acc} strokeWidth="1.8" className="ia-flow" />
      <g className="ia-pop" style={d(1.3)}><rect x={132} y={104} width={174} height={20} rx={10} fill="color-mix(in srgb, var(--accent) 22%, var(--card))" /><T x={142} y={117} s={8}>9 am–8 pm, Mon–Sat. Closed Sunday.</T></g>
      <T x={132} y={140} s={7} fill={C.green} w={600} className="ia-fade" style={d(1.6)}>Key added on the server, never in the page</T>
    </Step>
    <Step k={3} phase={p}>
      {[["Calls per day", 200, 0.62], ["Per visitor / min", 5, 0.4]].map(([l, v, f], i) => <g key={l as string} className="ia-up" style={d(0.1 + i * 0.2)}><T x={132 + i * 90} y={156} s={6.5} fill={C.mute}>{l}</T><rect x={132 + i * 90} y={161} width={80} height={7} rx={3.5} fill={C.line} /><rect x={132 + i * 90} y={161} width={80 * (f as number)} height={7} rx={3.5} fill={C.green} className="ia-fill" style={d(0.4 + i * 0.2)} /><T x={212 + i * 90} y={156} s={7.5} w={800} a="end" mono>{v}</T></g>)}
    </Step>
  </>,
};

export function IdeaScene({ id, phase, className, all = false }: { id: string; phase: number; className?: string; all?: boolean }) {
  const draw = SCENES[id];
  return (
    <svg key={phase} viewBox="0 0 320 180" className={`ia-svg ${className ?? ""}`} aria-hidden="true">
      <defs>
        <marker id="ia-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--accent)" /></marker>
        <linearGradient id="ia-photo" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="var(--accent)" /><stop offset="1" stopColor="#0f9f6e" /></linearGradient>
      </defs>
      <AllNew.Provider value={all}>{draw ? draw(phase) : null}</AllNew.Provider>
    </svg>
  );
}

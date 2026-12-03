import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { reducedMotion } from "./parts";

function Count({ to, prefix = "", suffix = "", decimals = 0 }: { to: number; prefix?: string; suffix?: string; decimals?: number }) {
  const [v, setV] = useState(reducedMotion() ? to : 0);
  useEffect(() => {
    if (reducedMotion()) return;
    const start = performance.now(); let raf = 0;
    const f = (now: number) => { const p = Math.min(1, (now - start) / 1400); setV(to * (1 - Math.pow(1 - p, 3))); if (p < 1) raf = requestAnimationFrame(f); };
    raf = requestAnimationFrame(f); return () => cancelAnimationFrame(raf);
  }, [to]);
  return <>{prefix}{v.toLocaleString("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}{suffix}</>;
}

const OPTIONS = ["Yes, I'd invest", "Show me more data", "Not for me"];
const SEED = [41, 33, 12]; // sample votes, so the chart isn't empty
const KEY = "biswa-pitch-vote";

export function PitchDeck() {
  const [i, setI] = useState(0);
  const [vote, setVote] = useState<number | null>(() => { const v = typeof window !== "undefined" ? window.localStorage.getItem(KEY) : null; return v === null ? null : Number(v); });
  const go = (n: number) => setI(Math.max(0, Math.min(4, n)));
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.target as HTMLElement)?.closest("input,textarea")) return; if (e.key === "ArrowRight") go(i + 1); if (e.key === "ArrowLeft") go(i - 1); };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [i]);
  const votes = SEED.map((v, k) => v + (vote === k ? 1 : 0)); const total = votes.reduce((a, b) => a + b, 0);

  const slides = [
    <div key="0"><p className="font-mono text-xs">01 · THE PROBLEM</p><h2 className="mt-4 font-display text-4xl font-bold leading-[1.02] sm:text-6xl">Our 60 pilot shops threw away <span className="text-white">18%</span> of their stock.</h2><p className="mt-5 max-w-lg text-lg">Expiry dates live on packets, not in a system. Nobody sees what's about to go bad until it's too late.</p></div>,
    <div key="1"><p className="font-mono text-xs">02 · THE SOLUTION</p><h2 className="mt-4 font-display text-4xl font-bold leading-[1.02] sm:text-6xl">ShelfSense.</h2><p className="mt-5 max-w-lg text-lg">Scan the barcode once. We remind the shop 10 days before expiry and suggest a discount that sells it in time.</p>
      <div className="mt-6 flex flex-wrap gap-2">{["Scan", "Remind", "Discount", "Sell"].map((s, k) => <span key={s} className="ia-caption rounded-full bg-[#1a1a1a] px-4 py-2 text-sm text-white" style={{ animationDelay: `${k * .15}s` }}>{k + 1}. {s}</span>)}</div></div>,
    <div key="2"><p className="font-mono text-xs">03 · THE MARKET</p><div className="mt-6 grid gap-6 sm:grid-cols-3">{[[1.2, "crore kirana shops in India", 1, ""], [25000, "stores we can reach in 2 years", 0, ""], [18, "% stock lost (our pilot of 60 shops)", 0, ""]].map(([n, l, dec, pre], k) => <div key={k}><p className="font-display text-5xl font-bold sm:text-6xl"><Count to={n as number} decimals={dec as number} prefix={pre as string} /></p><p className="mt-1 text-sm">{l}</p></div>)}</div></div>,
    <div key="3"><p className="font-mono text-xs">04 · TRACTION</p><div className="mt-4 grid items-end gap-8 sm:grid-cols-[1fr_1.2fr]"><div><p className="font-display text-6xl font-bold"><Count to={2.4} decimals={1} prefix="₹" suffix=" Cr" /></p><p className="text-sm">annual recurring revenue</p><p className="mt-4 font-display text-4xl font-bold"><Count to={1800} /></p><p className="text-sm">stores · +38% this quarter</p></div>
      <div className="flex h-44 items-end gap-3 border-b-2 border-[#1a1a1a]">{[18, 30, 44, 61, 84, 100].map((h, k) => <div key={k} className="flex-1 rounded-t-md bg-[#1a1a1a]" style={{ height: `${h}%`, animation: `ia-grow .7s ease ${k * .12}s both`, transformOrigin: "bottom" }} />)}</div></div></div>,
    <div key="4"><p className="font-mono text-xs">05 · THE ASK</p><h2 className="mt-4 font-display text-4xl font-bold leading-[1.02] sm:text-5xl">Raising ₹8 Cr to reach 25,000 stores.</h2>
      <p className="mt-6 text-sm font-semibold">Quick poll: would you invest?</p>
      <div className="mt-3 grid max-w-lg gap-2">{OPTIONS.map((o, k) => { const pct = Math.round((votes[k] / total) * 100); return (
        <button key={o} type="button" onClick={() => { setVote(k); window.localStorage.setItem(KEY, String(k)); }} className={`relative overflow-hidden rounded-xl border-2 border-[#1a1a1a] px-4 py-2.5 text-left text-sm font-medium ${vote === k ? "bg-[#1a1a1a] text-white" : "bg-white/40"}`}>
          {vote !== null && <span className="absolute inset-y-0 left-0 bg-white/30 transition-[width] duration-700" style={{ width: `${pct}%` }} />}
          <span className="relative flex justify-between"><span>{o}</span>{vote !== null && <b>{pct}%</b>}</span>
        </button>); })}</div>
      {vote !== null && <p className="mt-2 text-xs">{total} votes: sample votes plus yours. Your vote is kept only in this browser.</p>}</div>,
  ];

  return (
    <div className="p-4 sm:p-6">
      <div className="relative min-h-[440px] overflow-hidden rounded-xl bg-[#ff6a1a] p-6 text-[#1a1a1a] sm:p-10">
        <div key={i} className="ia-caption">{slides[i]}</div>
        <span className="absolute bottom-5 right-6 font-mono text-xs">ShelfSense · sample startup</span>
      </div>
      <div className="mt-4 flex items-center justify-between">
        <button type="button" onClick={() => go(i - 1)} disabled={i === 0} className="inline-flex items-center gap-1 rounded-full border border-border px-4 py-2 text-sm disabled:opacity-40"><ArrowLeft size={14} />Back</button>
        <div className="flex gap-1.5">{[0, 1, 2, 3, 4].map((k) => <button key={k} type="button" aria-label={`Slide ${k + 1}`} onClick={() => go(k)} className={`h-2 rounded-full transition-all ${k === i ? "w-8 bg-foreground" : "w-2 bg-border"}`} />)}</div>
        <button type="button" onClick={() => go(i + 1)} disabled={i === 4} className="inline-flex items-center gap-1 rounded-full bg-foreground px-4 py-2 text-sm text-background disabled:opacity-40">Next<ArrowRight size={14} /></button>
      </div>
      <p className="mt-2 text-center text-xs text-muted-foreground">Use ← → keys. ShelfSense is a made-up company for this demo.</p>
    </div>
  );
}

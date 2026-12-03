import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { Btn, reducedMotion } from "./parts";

const EVENTS = [
  { h: 5.5, title: "Streetlights fade off", text: "Light sensors see the dawn and switch 4,200 streetlights off, saving power." },
  { h: 7.5, title: "Rush hour: signals adapt", text: "Cameras count cars; main roads get 20 seconds more green." },
  { h: 9, title: "Buses every 5 minutes", text: "Demand on the metro feeder routes doubles, so more buses are sent out." },
  { h: 13, title: "Solar peak", text: "Rooftop panels make the most power; city batteries charge for the evening." },
  { h: 18.5, title: "Lights on, batteries help", text: "Streetlights switch on and stored solar energy covers the evening peak." },
  { h: 22, title: "Water tanks refill", text: "Pumps run at night when electricity is cheapest and demand is low." },
  { h: 23.5, title: "Quiet streets dim", text: "Lights on empty streets drop to 40% and brighten when motion is seen." },
];
const DEMAND = [30, 28, 27, 27, 29, 34, 45, 62, 70, 66, 62, 64, 66, 63, 60, 61, 66, 78, 92, 95, 86, 68, 50, 38, 32];
const mix = (a: number[], b: number[], t: number) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const SKY: [number, number[], number[]][] = [[0, [10, 12, 40], [20, 18, 60]], [5, [20, 22, 70], [60, 50, 110]], [6.5, [255, 160, 110], [120, 170, 230]], [9, [110, 190, 255], [190, 225, 255]], [16, [120, 190, 250], [200, 225, 250]], [18.5, [250, 130, 90], [110, 80, 170]], [20, [40, 30, 90], [70, 50, 130]], [24, [10, 12, 40], [20, 18, 60]]];
function sky(h: number) {
  const k = SKY.findIndex(([at]) => at > h); const [a0, t0, b0] = SKY[Math.max(0, k - 1)]; const [a1, t1, b1] = SKY[k < 0 ? SKY.length - 1 : k];
  const t = a1 === a0 ? 0 : (h - a0) / (a1 - a0); return [mix(t0, t1, t), mix(b0, b1, t)].map((c) => `rgb(${c.join(",")})`);
}
const fmt = (h: number) => `${String(Math.floor(h) % 24).padStart(2, "0")}:${String(Math.round((h % 1) * 60) % 60).padStart(2, "0")}`;

/** Scroll inside the scene (or use the slider) to move from 05:00 to midnight. */
export function SmartCity() {
  const [hour, setHour] = useState(6);
  const [auto, setAuto] = useState(() => !reducedMotion());
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!auto) return;
    const t = setInterval(() => setHour((h) => (h >= 24 ? 5 : Math.min(24, h + 0.1))), 80);
    return () => clearInterval(t);
  }, [auto]);

  const night = hour < 6 || hour > 18.6;
  const [top, bottom] = sky(hour);
  const sunT = (hour - 6) / 12.5; const sunX = 40 + sunT * 640; const sunY = 230 - Math.sin(Math.PI * Math.min(1, Math.max(0, sunT))) * 180;
  const moonT = ((hour + 24 - 18.6) % 24) / 11.4; const moonX = 40 + moonT * 640; const moonY = 230 - Math.sin(Math.PI * Math.min(1, Math.max(0, moonT))) * 160;
  const traffic = Math.round(DEMAND[Math.floor(hour) % 24] / 8);
  const past = EVENTS.filter((e) => e.h <= hour);
  const now = past[past.length - 1];

  return (
    <div className="p-4 sm:p-6">
      <div ref={box} className="relative overflow-hidden rounded-xl" onWheel={(e) => { setAuto(false); setHour((h) => Math.max(5, Math.min(24, h + e.deltaY / 220))); }}>
        <svg viewBox="0 0 720 320" className="h-auto w-full" role="img" aria-label={`The city at ${fmt(hour)}`}>
          <defs><linearGradient id="sc-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={top} /><stop offset="1" stopColor={bottom} /></linearGradient></defs>
          <rect width="720" height="320" fill="url(#sc-sky)" />
          {night && Array.from({ length: 40 }, (_, i) => <circle key={i} cx={(i * 131) % 720} cy={(i * 37) % 150} r={i % 5 ? .8 : 1.4} fill="#fff" opacity=".7" />)}
          {sunT >= 0 && sunT <= 1 && <circle cx={sunX} cy={sunY} r="22" fill="#fff2b0" />}
          {moonT >= 0 && moonT <= 1 && night && <g><circle cx={moonX} cy={moonY} r="16" fill="#eef" /><circle cx={moonX + 7} cy={moonY - 4} r="14" fill={top} /></g>}
          {/* rooftop solar glints at midday */}
          {[[40, 120], [130, 160], [250, 110], [380, 150], [520, 120], [620, 170]].map(([x, h], i) => {
            const lit = night ? (i * 7 + Math.floor(hour)) % 3 !== 0 : false;
            return <g key={i}><rect x={x} y={250 - h} width="70" height={h} fill={night ? "#1b1a3a" : "#3b3f63"} />
              <rect x={x + 6} y={244 - h} width="58" height="6" fill={hour > 9 && hour < 16 ? "#7ec8ff" : "#2a2f55"} />
              {Array.from({ length: Math.floor(h / 22) * 3 }, (_, k) => <rect key={k} x={x + 10 + (k % 3) * 18} y={262 - h + Math.floor(k / 3) * 22} width="10" height="10" fill={lit && (k + i) % 4 ? "#ffd84d" : "#ffffff"} opacity={lit && (k + i) % 4 ? .95 : .12} />)}</g>;
          })}
          <rect y="250" width="720" height="70" fill="#25253a" />
          <line x1="0" x2="720" y1="285" y2="285" stroke="#fff" strokeOpacity=".4" strokeDasharray="18 14" />
          {Array.from({ length: 8 }, (_, i) => { const on = hour < 5.5 || hour >= 18.5; const dim = hour >= 23.5 || hour < 5; return <g key={i}><rect x={40 + i * 92} y="218" width="3" height="34" fill="#888" /><circle cx={44 + i * 92} cy="218" r="5" fill={on ? "#ffd84d" : "#666"} />{on && <path d={`M44 ${222} l-22 30h44z`} transform={`translate(${i * 92} 0)`} fill="#ffd84d" opacity={dim ? .12 : .28} />}</g>; })}
          {Array.from({ length: traffic }, (_, i) => <rect key={i} x="-40" y={i % 2 ? 292 : 262} width="26" height="12" rx="4" fill={["#ff5a5f", "#7cf7c8", "#fff", "#ffcf5c"][i % 4]} style={{ animation: `sc-car ${3 + (i % 3)}s linear ${-(i * 0.9)}s infinite`, animationDirection: i % 2 ? "reverse" : "normal" }} />)}
          <text x="20" y="34" fontSize="28" fontWeight="700" fill="#fff" style={{ fontFamily: "var(--font-mono, monospace)" }}>{fmt(hour)}</text>
        </svg>
        <style>{"@keyframes sc-car { from { transform: translateX(0); } to { transform: translateX(780px); } }"}</style>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Btn on={auto} onClick={() => { if (hour >= 24) setHour(5); setAuto((a) => !a); }}>{auto ? <><Pause size={14} />Pause</> : <><Play size={14} />Play the day</>}</Btn>
        <label className="flex flex-1 items-center gap-3 text-sm"><span className="font-mono text-xs">05:00</span>
          <input type="range" min={5} max={24} step={0.25} value={hour} onChange={(e) => { setAuto(false); setHour(Number(e.target.value)); }} className="flex-1 accent-accent" aria-label="Time of day" />
          <span className="font-mono text-xs">24:00</span></label>
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-[1fr_1.1fr]">
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">City electricity demand</p>
          <svg viewBox="0 0 240 90" className="mt-2 h-24 w-full" role="img" aria-label="Demand through the day">
            <path d={`M0 90 ${DEMAND.map((v, i) => `L${i * 10} ${90 - v * .85}`).join(" ")} L240 90z`} fill="var(--accent)" opacity=".15" />
            <path d={DEMAND.map((v, i) => `${i ? "L" : "M"}${i * 10} ${90 - v * .85}`).join(" ")} stroke="var(--accent)" strokeWidth="2" fill="none" />
            <line x1={hour * 10} x2={hour * 10} y1="0" y2="90" stroke="var(--foreground)" strokeDasharray="3 3" />
          </svg>
          <p className="text-sm">Now: <b>{DEMAND[Math.floor(hour) % 24]}%</b> of peak · {traffic} cars on screen</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="font-mono text-[10px] uppercase tracking-widest text-accent">Systems responding</p>
          {now ? <div key={now.title} className="ia-caption mt-2"><p className="font-mono text-xs text-muted-foreground">{fmt(now.h)}</p><h3 className="font-display text-lg font-semibold">{now.title}</h3><p className="text-sm text-muted-foreground">{now.text}</p></div> : <p className="mt-2 text-sm text-muted-foreground">The city is waking up…</p>}
          <div className="mt-3 flex flex-wrap gap-1">{EVENTS.map((e) => <button key={e.h} type="button" onClick={() => { setAuto(false); setHour(e.h); }} className={`rounded-full px-2 py-0.5 font-mono text-[10px] ${e.h <= hour ? "bg-foreground text-background" : "bg-secondary"}`}>{fmt(e.h)}</button>)}</div>
        </div>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">Scroll over the city, drag the slider or press <b>Play the day</b>. An illustrative model of a smart city, not live data.</p>
    </div>
  );
}

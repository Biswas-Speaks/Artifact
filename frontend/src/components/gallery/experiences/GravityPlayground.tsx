import { useEffect, useRef, useState } from "react";
import { Eraser, Pause, Play, Plus, Sparkles } from "lucide-react";
import { Btn } from "./parts";

interface Body { x: number; y: number; vx: number; vy: number; m: number; r: number; hue: number; trail: [number, number][] }
const G = 900, STAR = 1000;

export function GravityPlayground() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const bodies = useRef<Body[]>([]);
  const drag = useRef<{ x: number; y: number; cx: number; cy: number } | null>(null);
  const size = useRef({ w: 800, h: 480 });
  const [paused, setPaused] = useState(false);
  const [mutual, setMutual] = useState(false);
  const [count, setCount] = useState(0);
  const pausedRef = useRef(paused); pausedRef.current = paused;
  const mutualRef = useRef(mutual); mutualRef.current = mutual;

  const add = (x: number, y: number, vx: number, vy: number) => {
    bodies.current.push({ x, y, vx, vy, m: 4 + Math.random() * 6, r: 4 + Math.random() * 4, hue: Math.floor(Math.random() * 360), trail: [] });
    setCount(bodies.current.length);
  };
  const orbit = (r: number, angle: number) => {
    const { w, h } = size.current; const v = Math.sqrt((G * STAR) / r);
    add(w / 2 + Math.cos(angle) * r, h / 2 + Math.sin(angle) * r, -Math.sin(angle) * v, Math.cos(angle) * v);
  };
  const preset = () => { bodies.current = []; [70, 120, 175, 230].forEach((r, i) => orbit(r, i * 1.7)); };

  useEffect(() => {
    const c = canvas.current!; const ctx = c.getContext("2d")!;
    const fit = () => { const b = c.getBoundingClientRect(); const dpr = window.devicePixelRatio || 1; c.width = b.width * dpr; c.height = b.height * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); size.current = { w: b.width, h: b.height }; };
    fit(); const ro = new ResizeObserver(fit); ro.observe(c);
    if (!bodies.current.length) preset();
    let raf = 0;
    const loop = () => {
      const { w, h } = size.current; const cx = w / 2, cy = h / 2;
      if (!pausedRef.current) {
        for (let s = 0; s < 4; s++) {
          const dt = 0.004;
          for (const b of bodies.current) {
            let ax = 0, ay = 0;
            const dx = cx - b.x, dy = cy - b.y, d2 = dx * dx + dy * dy + 40, d = Math.sqrt(d2);
            ax += (G * STAR * dx) / (d2 * d); ay += (G * STAR * dy) / (d2 * d);
            if (mutualRef.current) for (const o of bodies.current) { if (o === b) continue; const ex = o.x - b.x, ey = o.y - b.y, e2 = ex * ex + ey * ey + 60, e = Math.sqrt(e2); ax += (G * o.m * 6 * ex) / (e2 * e); ay += (G * o.m * 6 * ey) / (e2 * e); }
            b.vx += ax * dt; b.vy += ay * dt;
          }
          for (const b of bodies.current) { b.x += b.vx * 0.004; b.y += b.vy * 0.004; }
        }
        for (const b of bodies.current) { b.trail.push([b.x, b.y]); if (b.trail.length > 90) b.trail.shift(); }
        const before = bodies.current.length;
        bodies.current = bodies.current.filter((b) => Math.hypot(b.x - cx, b.y - cy) > 16 && Math.abs(b.x - cx) < w * 3 && Math.abs(b.y - cy) < h * 3);
        if (bodies.current.length !== before) setCount(bodies.current.length);
      }
      ctx.fillStyle = "#05060f"; ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 70; i++) { ctx.fillStyle = "rgba(255,255,255,.35)"; ctx.fillRect((i * 97) % w, (i * 53) % h, 1, 1); }
      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, 46); glow.addColorStop(0, "#ffcf5c"); glow.addColorStop(.35, "rgba(255,207,92,.5)"); glow.addColorStop(1, "rgba(255,207,92,0)");
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(cx, cy, 46, 0, 7); ctx.fill();
      ctx.fillStyle = "#ffcf5c"; ctx.beginPath(); ctx.arc(cx, cy, 13, 0, 7); ctx.fill();
      for (const b of bodies.current) {
        ctx.lineWidth = 2;
        for (let i = 1; i < b.trail.length; i++) { ctx.strokeStyle = `hsla(${b.hue},90%,65%,${i / b.trail.length * .6})`; ctx.beginPath(); ctx.moveTo(b.trail[i - 1][0], b.trail[i - 1][1]); ctx.lineTo(b.trail[i][0], b.trail[i][1]); ctx.stroke(); }
        ctx.fillStyle = `hsl(${b.hue},90%,65%)`; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 7); ctx.fill();
      }
      const dr = drag.current;
      if (dr) { ctx.strokeStyle = "#fff"; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(dr.x, dr.y); ctx.lineTo(dr.cx, dr.cy); ctx.stroke(); ctx.setLineDash([]); ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(dr.x, dr.y, 6, 0, 7); ctx.fill(); }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pos = (e: React.PointerEvent) => { const r = canvas.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  return (
    <div className="p-4 sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <Btn onClick={() => setPaused((p) => !p)} on={paused}>{paused ? <><Play size={14} />Play</> : <><Pause size={14} />Pause</>}</Btn>
        <Btn onClick={() => orbit(60 + Math.random() * 180, Math.random() * 6.28)}><Plus size={14} />Add planet</Btn>
        <Btn onClick={() => { preset(); setCount(bodies.current.length); }}><Sparkles size={14} />Stable system</Btn>
        <Btn onClick={() => { bodies.current = []; setCount(0); }}><Eraser size={14} />Clear</Btn>
        <label className="ml-auto flex items-center gap-2 text-sm"><input type="checkbox" checked={mutual} onChange={(e) => setMutual(e.target.checked)} className="accent-accent" />Planets pull each other</label>
      </div>
      <canvas ref={canvas} className="mt-4 h-[420px] w-full cursor-crosshair touch-none rounded-xl sm:h-[480px]"
        aria-label={`Gravity simulation with ${count} planets. Drag to launch a planet.`}
        onPointerDown={(e) => { const p = pos(e); drag.current = { x: p.x, y: p.y, cx: p.x, cy: p.y }; e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => { if (drag.current) { const p = pos(e); drag.current.cx = p.x; drag.current.cy = p.y; } }}
        onPointerUp={() => { const d = drag.current; drag.current = null; if (d) add(d.x, d.y, (d.cx - d.x) * 2.2, (d.cy - d.y) * 2.2); }} />
      <p className="mt-3 text-xs text-muted-foreground"><b>Tap</b> to drop a planet, or <b>drag</b> to throw it: the line sets its speed and direction. {count} planet{count === 1 ? "" : "s"} in orbit. Turn on “Planets pull each other” and watch the orbits start to wobble.</p>
    </div>
  );
}

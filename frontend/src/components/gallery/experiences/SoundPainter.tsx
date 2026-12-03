import { useEffect, useRef, useState } from "react";
import { Eraser, Mic, MicOff, MousePointer2, ShieldCheck } from "lucide-react";
import { Btn } from "./parts";

interface Shape { x: number; y: number; r: number; vy: number; vx: number; hue: number; kind: number; life: number; rot: number }

/** Voice → shapes. Audio is analysed on the device and never recorded or sent anywhere. */
export function SoundPainter() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const shapes = useRef<Shape[]>([]);
  const input = useRef({ level: 0, pitch: 0.5 });
  const audio = useRef<{ ctx: AudioContext; stream: MediaStream; an: AnalyserNode } | null>(null);
  const [mode, setMode] = useState<"idle" | "mic" | "pointer">("idle");
  const [error, setError] = useState("");
  const [level, setLevel] = useState(0);
  const modeRef = useRef(mode); modeRef.current = mode;

  const stopMic = () => { if (audio.current) { audio.current.stream.getTracks().forEach((t) => t.stop()); void audio.current.ctx.close(); audio.current = null; } };
  const startMic = async () => {
    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const ctx = new AudioContext(); const an = ctx.createAnalyser(); an.fftSize = 2048;
      ctx.createMediaStreamSource(stream).connect(an);
      audio.current = { ctx, stream, an }; setMode("mic");
    } catch {
      setError("The microphone isn't available or permission was refused. Use pointer mode instead.");
    }
  };
  useEffect(() => () => stopMic(), []);

  useEffect(() => {
    const c = canvas.current!; const ctx = c.getContext("2d")!;
    let w = 0, h = 0;
    const fit = () => { const b = c.getBoundingClientRect(); const dpr = window.devicePixelRatio || 1; c.width = b.width * dpr; c.height = b.height * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); w = b.width; h = b.height; };
    fit(); const ro = new ResizeObserver(fit); ro.observe(c);
    const buf = new Float32Array(2048); const freq = new Uint8Array(1024);
    let raf = 0, frame = 0;
    const loop = () => {
      frame++;
      const a = audio.current;
      if (a) {
        a.an.getFloatTimeDomainData(buf); let sum = 0; for (const v of buf) sum += v * v;
        input.current.level = Math.min(1, Math.sqrt(sum / buf.length) * 6);
        a.an.getByteFrequencyData(freq); let best = 0, bi = 0; for (let i = 3; i < 200; i++) if (freq[i] > best) { best = freq[i]; bi = i; }
        input.current.pitch = Math.min(1, bi / 120);
      } else if (modeRef.current === "idle") {
        input.current.level = 0.25 + Math.sin(frame / 25) * 0.2; input.current.pitch = 0.5 + Math.sin(frame / 90) * 0.45;
      } else { input.current.level *= 0.94; }
      const { level: lv, pitch } = input.current;
      if (lv > 0.08 && frame % 2 === 0) shapes.current.push({ x: w * (0.1 + pitch * 0.8) + (Math.random() - .5) * 40, y: h * 0.62, r: 6 + lv * 46, vy: -(0.6 + lv * 3), vx: (Math.random() - .5) * 1.4, hue: 300 - pitch * 260, kind: pitch < .33 ? 0 : pitch < .66 ? 1 : 2, life: 1, rot: Math.random() * 6 });
      if (frame % 6 === 0) setLevel(lv);
      ctx.fillStyle = "rgba(5,5,7,.22)"; ctx.fillRect(0, 0, w, h);
      // live waveform
      ctx.beginPath(); for (let i = 0; i <= 80; i++) { const x = (i / 80) * w; const y = h * 0.82 + Math.sin(i * (0.25 + pitch * 0.6) + frame * 0.15) * lv * 40; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
      ctx.strokeStyle = `hsl(${300 - pitch * 260},100%,65%)`; ctx.lineWidth = 2.5; ctx.shadowBlur = 12; ctx.shadowColor = ctx.strokeStyle; ctx.stroke(); ctx.shadowBlur = 0;
      shapes.current = shapes.current.filter((s) => s.life > 0.02);
      for (const s of shapes.current) {
        s.x += s.vx; s.y += s.vy; s.vy *= 0.985; s.life *= 0.975; s.rot += 0.02;
        ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.rot); ctx.globalAlpha = s.life;
        ctx.strokeStyle = `hsl(${s.hue},100%,62%)`; ctx.lineWidth = 2.5; ctx.shadowBlur = 16; ctx.shadowColor = ctx.strokeStyle;
        ctx.beginPath();
        if (s.kind === 0) ctx.arc(0, 0, s.r, 0, 7);
        else if (s.kind === 1) { ctx.moveTo(0, -s.r); ctx.lineTo(s.r * .87, s.r * .5); ctx.lineTo(-s.r * .87, s.r * .5); ctx.closePath(); }
        else ctx.rect(-s.r * .7, -s.r * .7, s.r * 1.4, s.r * 1.4);
        ctx.stroke(); ctx.restore();
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, []);

  return (
    <div className="p-4 sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        {mode === "mic"
          ? <Btn on onClick={() => { stopMic(); setMode("idle"); }}><MicOff size={14} />Stop microphone</Btn>
          : <Btn on onClick={startMic}><Mic size={14} />Use my voice</Btn>}
        <Btn on={mode === "pointer"} onClick={() => { stopMic(); setMode("pointer"); }}><MousePointer2 size={14} />Paint with pointer</Btn>
        <Btn onClick={() => { shapes.current = []; }}><Eraser size={14} />Clear</Btn>
        <div className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">Level
          <span className="h-2 w-24 overflow-hidden rounded-full bg-secondary"><span className="block h-full bg-accent transition-[width]" style={{ width: `${Math.round(level * 100)}%` }} /></span>
        </div>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
      <canvas ref={canvas} className="mt-4 h-[420px] w-full touch-none rounded-xl bg-[#050507] sm:h-[480px]" aria-label="Shapes drawn from sound"
        onPointerMove={(e) => { if (modeRef.current !== "pointer") return; const r = e.currentTarget.getBoundingClientRect(); input.current.pitch = (e.clientX - r.left) / r.width; input.current.level = Math.min(1, input.current.level + Math.hypot(e.movementX, e.movementY) / 60); }} />
      <p className="mt-3 flex items-start gap-2 text-xs text-muted-foreground"><ShieldCheck size={14} className="mt-0.5 shrink-0 text-[#0f9f6e]" />Your voice is analysed inside this page. Nothing is recorded or uploaded. Low sounds make circles, middle sounds triangles, high sounds squares; louder means bigger.</p>
    </div>
  );
}

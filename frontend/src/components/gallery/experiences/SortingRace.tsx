import { useCallback, useEffect, useRef, useState } from "react";
import { Pause, Play, Shuffle, Trophy } from "lucide-react";
import { Btn } from "./parts";

type Op = ["cmp", number, number] | ["swap", number, number] | ["set", number, number];
type Algo = { name: string; ops: (a: number[]) => Op[]; note: string };

const bubble = (src: number[]) => { const a = [...src], ops: Op[] = []; for (let i = 0; i < a.length; i++) { let swapped = false; for (let j = 0; j < a.length - i - 1; j++) { ops.push(["cmp", j, j + 1]); if (a[j] > a[j + 1]) { [a[j], a[j + 1]] = [a[j + 1], a[j]]; ops.push(["swap", j, j + 1]); swapped = true; } } if (!swapped) break; } return ops; };
const insertion = (src: number[]) => { const a = [...src], ops: Op[] = []; for (let i = 1; i < a.length; i++) { let j = i; while (j > 0) { ops.push(["cmp", j - 1, j]); if (a[j - 1] <= a[j]) break; [a[j - 1], a[j]] = [a[j], a[j - 1]]; ops.push(["swap", j - 1, j]); j--; } } return ops; };
const selection = (src: number[]) => { const a = [...src], ops: Op[] = []; for (let i = 0; i < a.length - 1; i++) { let m = i; for (let j = i + 1; j < a.length; j++) { ops.push(["cmp", m, j]); if (a[j] < a[m]) m = j; } if (m !== i) { [a[i], a[m]] = [a[m], a[i]]; ops.push(["swap", i, m]); } } return ops; };
const merge = (src: number[]) => { const a = [...src], ops: Op[] = []; const sort = (lo: number, hi: number) => { if (hi - lo < 1) return; const mid = (lo + hi) >> 1; sort(lo, mid); sort(mid + 1, hi); const left = a.slice(lo, mid + 1), right = a.slice(mid + 1, hi + 1); let i = 0, j = 0, k = lo; while (i < left.length && j < right.length) { ops.push(["cmp", lo + i, mid + 1 + j]); a[k] = left[i] <= right[j] ? left[i++] : right[j++]; ops.push(["set", k, a[k]]); k++; } while (i < left.length) { a[k] = left[i++]; ops.push(["set", k, a[k]]); k++; } while (j < right.length) { a[k] = right[j++]; ops.push(["set", k, a[k]]); k++; } }; sort(0, a.length - 1); return ops; };
const quick = (src: number[]) => { const a = [...src], ops: Op[] = []; const sort = (lo: number, hi: number) => { if (lo >= hi) return; const p = a[hi]; let i = lo; for (let j = lo; j < hi; j++) { ops.push(["cmp", j, hi]); if (a[j] < p) { [a[i], a[j]] = [a[j], a[i]]; if (i !== j) ops.push(["swap", i, j]); i++; } } [a[i], a[hi]] = [a[hi], a[i]]; if (i !== hi) ops.push(["swap", i, hi]); sort(lo, i - 1); sort(i + 1, hi); }; sort(0, a.length - 1); return ops; };

const ALGOS: Algo[] = [
  { name: "Bubble", ops: bubble, note: "Swaps neighbours, pass after pass. O(n²)" },
  { name: "Insertion", ops: insertion, note: "Slides each bar back into place. Fast on nearly sorted data." },
  { name: "Selection", ops: selection, note: "Finds the smallest, puts it first. Always O(n²) comparisons." },
  { name: "Merge", ops: merge, note: "Splits in halves, merges back in order. O(n log n)" },
  { name: "Quick", ops: quick, note: "Partitions around a pivot. O(n log n) on average." },
];
type Shape = "Random" | "Nearly sorted" | "Reversed";
function makeData(n: number, shape: Shape) {
  const a = Array.from({ length: n }, (_, i) => i + 1);
  if (shape === "Reversed") return a.reverse();
  if (shape === "Nearly sorted") { for (let k = 0; k < n / 8; k++) { const i = Math.floor(Math.random() * (n - 1)); [a[i], a[i + 1]] = [a[i + 1], a[i]]; } return a; }
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

interface Lane { algo: Algo; arr: number[]; ops: Op[]; at: number; cmp: number; hi: [number, number] | null; place: number }

export function SortingRace({ compact = false }: { compact?: boolean }) {
  const n = compact ? 28 : 36;
  const algos = compact ? [ALGOS[0], ALGOS[1], ALGOS[4]] : ALGOS;
  const [shape, setShape] = useState<Shape>("Random");
  const [speed, setSpeed] = useState(3);
  const [running, setRunning] = useState(false);
  const lanes = useRef<Lane[]>([]);
  const [, force] = useState(0);
  const finished = useRef(0);

  const reset = useCallback((s: Shape = shape) => {
    const data = makeData(n, s);
    lanes.current = algos.map((algo) => ({ algo, arr: [...data], ops: algo.ops(data), at: 0, cmp: 0, hi: null, place: 0 }));
    finished.current = 0;
    setRunning(false);
    force((x) => x + 1);
  }, [n, shape]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { reset(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!running) return;
    let raf = 0;
    const frame = () => {
      let active = 0;
      for (const lane of lanes.current) {
        if (lane.at >= lane.ops.length) { lane.hi = null; continue; }
        active++;
        for (let k = 0; k < speed && lane.at < lane.ops.length; k++) {
          const [t, i, j] = lane.ops[lane.at++];
          if (t === "cmp") { lane.cmp++; lane.hi = [i, j]; }
          else if (t === "swap") { [lane.arr[i], lane.arr[j]] = [lane.arr[j], lane.arr[i]]; lane.hi = [i, j]; }
          else { lane.arr[i] = j; lane.hi = [i, i]; }
        }
        if (lane.at >= lane.ops.length && !lane.place) lane.place = ++finished.current;
      }
      force((x) => x + 1);
      if (active) raf = requestAnimationFrame(frame); else setRunning(false);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [running, speed]);

  const done = lanes.current.length > 0 && lanes.current.every((l) => l.at >= l.ops.length);
  return (
    <div className="p-4 sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <Btn on={running} onClick={() => { if (done) { reset(); setTimeout(() => setRunning(true), 30); } else setRunning((r) => !r); }}>
          {running ? <><Pause size={14} />Pause</> : <><Play size={14} />{done ? "Race again" : "Start race"}</>}
        </Btn>
        <Btn onClick={() => reset()}><Shuffle size={14} />New data</Btn>
        <div className="flex flex-wrap gap-1">
          {(["Random", "Nearly sorted", "Reversed"] as Shape[]).map((s) => <Btn key={s} on={shape === s} className="px-3 text-xs" onClick={() => { setShape(s); reset(s); }}>{s}</Btn>)}
        </div>
        <label className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">Speed
          <input type="range" min={1} max={12} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="w-24 accent-accent" />
        </label>
      </div>
      <div className={`mt-4 grid gap-3 ${compact ? "md:grid-cols-3" : "md:grid-cols-2 lg:grid-cols-3"}`}>
        {lanes.current.map((lane) => {
          const pct = Math.round((lane.at / Math.max(1, lane.ops.length)) * 100);
          return (
            <div key={lane.algo.name} className="rounded-xl border border-border bg-[#0d0d12] p-3 text-white">
              <div className="flex items-center justify-between">
                <p className="font-display text-base font-semibold">{lane.algo.name}</p>
                {lane.place ? <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] ${lane.place === 1 ? "bg-[#ffcf5c] text-black" : "bg-white/10"}`}>{lane.place === 1 && <Trophy size={11} />}#{lane.place}</span> : <span className="font-mono text-[10px] text-white/50">{pct}%</span>}
              </div>
              <svg viewBox={`0 0 ${n * 10} 120`} className="mt-2 h-28 w-full" preserveAspectRatio="none" aria-label={`${lane.algo.name} sort bars`} role="img">
                {lane.arr.map((v, i) => {
                  const hot = lane.hi && (lane.hi[0] === i || lane.hi[1] === i);
                  return <rect key={i} x={i * 10 + 1} y={120 - (v / n) * 116} width={8} height={(v / n) * 116} rx={1.5} fill={hot ? "#ffffff" : `hsl(${(v / n) * 300}, 90%, ${lane.place ? 62 : 58}%)`} />;
                })}
              </svg>
              <div className="mt-2 flex justify-between font-mono text-[10px] text-white/60"><span>{lane.cmp.toLocaleString()} comparisons</span><span>{lane.at.toLocaleString()} steps</span></div>
              {!compact && <p className="mt-1 text-[11px] text-white/50">{lane.algo.note}</p>}
            </div>
          );
        })}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">Every lane sorts the same {n} bars. One step is one comparison, swap or write, so the race is fair. Try <b>Nearly sorted</b> and watch Insertion win.</p>
    </div>
  );
}

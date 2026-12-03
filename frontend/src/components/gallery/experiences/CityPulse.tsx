import { useEffect, useState } from "react";
import { RefreshCw, Thermometer, Wind } from "lucide-react";
import { Btn } from "./parts";

interface City { name: string; lat: number; lon: number }
interface Reading { temp: number; humidity: number; wind: number; aqi: number; pm25: number }

const CITIES: City[] = [
  { name: "Delhi", lat: 28.61, lon: 77.21 }, { name: "Mumbai", lat: 19.08, lon: 72.88 }, { name: "Bengaluru", lat: 12.97, lon: 77.59 },
  { name: "Chennai", lat: 13.08, lon: 80.27 }, { name: "Kolkata", lat: 22.57, lon: 88.36 }, { name: "Hyderabad", lat: 17.39, lon: 78.49 },
  { name: "Pune", lat: 18.52, lon: 73.86 }, { name: "Ahmedabad", lat: 23.02, lon: 72.57 }, { name: "Jaipur", lat: 26.91, lon: 75.79 },
  { name: "Lucknow", lat: 26.85, lon: 80.95 }, { name: "Bhubaneswar", lat: 20.3, lon: 85.82 }, { name: "Guwahati", lat: 26.14, lon: 91.74 },
  { name: "Kochi", lat: 9.93, lon: 76.27 }, { name: "Chandigarh", lat: 30.73, lon: 76.78 },
];
// Used only if the live request fails; shown with a clear "sample" label.
const SAMPLE: Reading[] = [[18, 62, 7, 186, 98], [29, 70, 12, 96, 41], [24, 66, 9, 62, 24], [29, 74, 14, 71, 28], [23, 68, 6, 142, 66], [26, 55, 10, 88, 35], [25, 52, 8, 92, 38], [24, 40, 9, 124, 52], [20, 45, 7, 138, 61], [19, 71, 5, 168, 84], [27, 70, 8, 82, 31], [22, 80, 4, 74, 29], [30, 78, 11, 48, 14], [16, 58, 6, 132, 58]]
  .map(([temp, humidity, wind, aqi, pm25]) => ({ temp, humidity, wind, aqi, pm25 }));

const W = 420, H = 470;
const px = (c: City) => [((c.lon - 68) / (97 - 68)) * W, ((36.5 - c.lat) / (36.5 - 7)) * H] as const;
const AQI = [[50, "#2bd47d", "Good"], [100, "#ffcf5c", "Moderate"], [150, "#ff9f43", "Unhealthy for sensitive groups"], [200, "#ff5a5f", "Unhealthy"], [300, "#b46cff", "Very unhealthy"], [999, "#a0154a", "Hazardous"]] as const;
const aqiBand = (v: number) => AQI.find(([max]) => v <= max) ?? AQI[AQI.length - 1];
const LABEL_AT: Record<string, [number, number, "start" | "end"]> = { Pune: [9, 15, "start"], Mumbai: [-10, 4, "end"], Bengaluru: [-10, 4, "end"], Jaipur: [-10, 4, "end"], Chandigarh: [10, -6, "start"] };
const tempColor = (t: number) => `hsl(${Math.max(0, Math.min(220, 220 - (t - 5) * 7))}, 90%, 62%)`;

export function CityPulse() {
  const [data, setData] = useState<Reading[] | null>(null);
  const [live, setLive] = useState<boolean | null>(null);
  const [updated, setUpdated] = useState("");
  const [metric, setMetric] = useState<"aqi" | "temp">("aqi");
  const [sel, setSel] = useState(0);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    const lat = CITIES.map((c) => c.lat).join(","), lon = CITIES.map((c) => c.lon).join(",");
    try {
      const [w, a] = await Promise.all([
        fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,wind_speed_10m&timezone=auto`).then((r) => { if (!r.ok) throw new Error(); return r.json(); }),
        fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lon}&current=us_aqi,pm2_5`).then((r) => { if (!r.ok) throw new Error(); return r.json(); }),
      ]);
      const ws = Array.isArray(w) ? w : [w], as = Array.isArray(a) ? a : [a];
      const rows = CITIES.map((_, i) => ({ temp: Math.round(ws[i].current.temperature_2m), humidity: Math.round(ws[i].current.relative_humidity_2m), wind: Math.round(ws[i].current.wind_speed_10m), aqi: Math.round(as[i].current.us_aqi ?? 0), pm25: Math.round(as[i].current.pm2_5 ?? 0) }));
      if (rows.some((r) => Number.isNaN(r.temp))) throw new Error();
      setData(rows); setLive(true);
    } catch {
      setData(SAMPLE); setLive(false);
    }
    setUpdated(new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }));
    setLoading(false);
  };
  useEffect(() => { void load(); }, []);

  const r = data?.[sel];
  const ranked = data ? CITIES.map((c, i) => ({ c, i, v: data[i] })).sort((x, y) => (metric === "aqi" ? x.v.aqi - y.v.aqi : y.v.temp - x.v.temp)) : [];
  const valueOf = (v: Reading) => (metric === "aqi" ? v.aqi : v.temp);
  const colorOf = (v: Reading) => (metric === "aqi" ? aqiBand(v.aqi)[1] : tempColor(v.temp));

  return (
    <div className="grid gap-4 p-4 sm:p-6 lg:grid-cols-[1.15fr_1fr]">
      <div className="relative overflow-hidden rounded-xl bg-[#07070a] p-3">
        <div className="absolute left-3 top-3 z-10 flex gap-1">
          <button type="button" onClick={() => setMetric("aqi")} className={`rounded-full px-3 py-1 text-xs ${metric === "aqi" ? "bg-[#7cf7c8] text-black" : "bg-white/10 text-white"}`}>Air quality</button>
          <button type="button" onClick={() => setMetric("temp")} className={`rounded-full px-3 py-1 text-xs ${metric === "temp" ? "bg-[#ffcf5c] text-black" : "bg-white/10 text-white"}`}>Temperature</button>
        </div>
        <span className={`absolute right-3 top-3 z-10 rounded-full px-2.5 py-1 font-mono text-[10px] ${live ? "bg-[#2bd47d]/20 text-[#2bd47d]" : "bg-white/10 text-white/70"}`}>
          {live === null ? "Loading…" : live ? `● LIVE · ${updated}` : `SAMPLE DATA · ${updated}`}
        </span>
        <svg viewBox={`0 0 ${W} ${H}`} className="mx-auto mt-6 h-[380px] w-full sm:h-[460px]" role="img" aria-label="Map of Indian cities">
          <defs><radialGradient id="cp-g"><stop offset="0" stopColor="#fff" stopOpacity=".9" /><stop offset=".3" stopColor="#fff" stopOpacity=".25" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></radialGradient></defs>
          {Array.from({ length: 30 }, (_, rr) => Array.from({ length: 28 }, (_, cc) => <circle key={`${rr}-${cc}`} cx={8 + cc * 15} cy={8 + rr * 15.6} r=".9" fill="#fff" opacity=".08" />))}
          {data && CITIES.map((c, i) => {
            const [x, y] = px(c); const v = data[i]; const col = colorOf(v); const big = Math.min(24, metric === "aqi" ? 8 + v.aqi / 14 : 8 + v.temp / 3); const [lx, ly, la] = LABEL_AT[c.name] ?? [10, 4, "start"];
            return (
              <g key={c.name} role="button" tabIndex={0} aria-label={`${c.name}: ${metric === "aqi" ? `AQI ${v.aqi}` : `${v.temp} °C`}`} onClick={() => setSel(i)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") setSel(i); }} className="cursor-pointer outline-none">
                <circle cx={x} cy={y} r={big} fill={col} opacity=".22" className="cv-glow" style={{ ["--d" as string]: `${i * .2}s` }} />
                <circle cx={x} cy={y} r={sel === i ? 7 : 5} fill={col} stroke={sel === i ? "#fff" : "none"} strokeWidth="2" />
                <text x={x + lx} y={y + ly} textAnchor={la} fontSize="11" fill="#fff" opacity={sel === i ? 1 : .7} fontWeight={sel === i ? 700 : 400}>{c.name}</text>
              </g>
            );
          })}
        </svg>
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 px-1 text-[10px] text-white/70">
          {metric === "aqi" ? AQI.slice(0, 5).map(([max, col, lab]) => <span key={max} className="inline-flex items-center gap-1"><i className="size-2 rounded-full" style={{ background: col }} />{lab.split(" ")[0]} ≤{max}</span>) : <span>Blue = cooler · red = hotter (°C)</span>}
        </div>
      </div>

      <div className="flex flex-col gap-3">
        {r && (
          <div className="rounded-xl border border-border bg-card p-4">
            <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Selected city</p>
            <h3 className="mt-1 font-display text-3xl font-semibold">{CITIES[sel].name}</h3>
            <div className="mt-3 flex items-center gap-3">
              <span className="rounded-lg px-3 py-1.5 font-display text-2xl font-bold text-black" style={{ background: aqiBand(r.aqi)[1] }}>{r.aqi}</span>
              <div><p className="text-sm font-medium">US AQI · {aqiBand(r.aqi)[2]}</p><p className="text-xs text-muted-foreground">PM2.5 {r.pm25} µg/m³</p></div>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2 text-center text-sm">
              <div className="rounded-lg bg-secondary/60 p-2"><Thermometer size={14} className="mx-auto text-accent" /><b className="mt-1 block text-lg">{r.temp}°</b><span className="text-[11px] text-muted-foreground">Temp</span></div>
              <div className="rounded-lg bg-secondary/60 p-2"><span className="mx-auto block text-accent">%</span><b className="block text-lg">{r.humidity}</b><span className="text-[11px] text-muted-foreground">Humidity</span></div>
              <div className="rounded-lg bg-secondary/60 p-2"><Wind size={14} className="mx-auto text-accent" /><b className="mt-1 block text-lg">{r.wind}</b><span className="text-[11px] text-muted-foreground">km/h wind</span></div>
            </div>
          </div>
        )}
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between"><p className="text-sm font-medium">{metric === "aqi" ? "Cleanest air first" : "Hottest first"}</p><Btn className="px-2.5 py-1 text-xs" onClick={() => void load()} disabled={loading}><RefreshCw size={12} className={loading ? "animate-spin" : ""} />Refresh</Btn></div>
          <ol className="mt-3 grid max-h-56 gap-1 overflow-y-auto pr-1">
            {ranked.map(({ c, i, v }) => (
              <li key={c.name}><button type="button" onClick={() => setSel(i)} className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-secondary ${sel === i ? "bg-secondary" : ""}`}>
                <i className="size-2.5 rounded-full" style={{ background: colorOf(v) }} /><span className="flex-1">{c.name}</span><b className="font-mono text-xs">{valueOf(v)}{metric === "temp" ? "°" : ""}</b>
              </button></li>
            ))}
          </ol>
        </div>
        <p className="text-[11px] text-muted-foreground">{live === false ? "Live data couldn't be loaded, so sample readings are shown. " : ""}Weather and air quality from Open-Meteo (open data). Only the city coordinates are sent; nothing about you.</p>
      </div>
    </div>
  );
}

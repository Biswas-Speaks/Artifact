import { useMemo, useState } from "react";
import { MapPin } from "lucide-react";
import { Btn, Stat, seeded } from "./parts";

type Status = "Done" | "Pending" | "Issue";
type Pole = "Steel" | "Concrete" | "Wooden";
interface Site { id: string; route: string; km: number; status: Status; pole: Pole; height: number; x: number; y: number; note: string; visited: string }

const ROUTES = [
  { name: "Route A", path: "M30 330 C120 300 150 210 250 190 S420 110 560 60", color: "#c6f432" },
  { name: "Route B", path: "M40 380 C160 370 260 330 330 260 S470 200 570 210", color: "#7cf7c8" },
  { name: "Route C", path: "M20 170 C110 180 200 240 300 250 S420 320 560 340", color: "#ffcf5c" },
];
const STATUS_COLOR: Record<Status, string> = { Done: "#2bd47d", Pending: "#ffcf5c", Issue: "#ff5a5f" };
const NOTES = ["Clear access", "Tree trimming needed", "Earthing missing", "Pole tilted 6°", "Shared with telecom", "Near school gate", "Waterlogging in monsoon", "Good condition"];

// Sample sites along each route path, generated the same way every time.
function makeSites(): Site[] {
  const rnd = seeded(42); const out: Site[] = [];
  if (typeof document === "undefined") return out;
  // Measure the route paths in a hidden SVG (some browsers can't measure detached paths).
  const host = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  host.setAttribute("style", "position:absolute;width:0;height:0;visibility:hidden");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "path");
  host.appendChild(svg); document.body.appendChild(host);
  ROUTES.forEach((r, ri) => {
    svg.setAttribute("d", r.path); const len = svg.getTotalLength();
    for (let i = 0; i < 16; i++) {
      const pt = svg.getPointAtLength((len * (i + 0.5)) / 16);
      const roll = rnd();
      out.push({ id: `${"ABC"[ri]}-${String(i + 1).padStart(2, "0")}`, route: r.name, km: Math.round(((i + 0.5) / 16) * 12 * 10) / 10,
        status: roll < 0.55 ? "Done" : roll < 0.85 ? "Pending" : "Issue", pole: (["Steel", "Concrete", "Wooden"] as Pole[])[Math.floor(rnd() * 3)],
        height: 8 + Math.floor(rnd() * 5), x: pt.x, y: pt.y, note: NOTES[Math.floor(rnd() * NOTES.length)], visited: `${1 + Math.floor(rnd() * 28)} Nov` });
    }
  });
  host.remove();
  return out;
}

export function SiteSurvey() {
  const sites = useMemo(makeSites, []);
  const [route, setRoute] = useState("All");
  const [status, setStatus] = useState<"All" | Status>("All");
  const [pole, setPole] = useState<"All" | Pole>("All");
  const [sel, setSel] = useState<Site | null>(null);
  const shown = sites.filter((s) => (route === "All" || s.route === route) && (status === "All" || s.status === status) && (pole === "All" || s.pole === pole));
  const count = (st: Status) => shown.filter((s) => s.status === st).length;

  return (
    <div className="p-4 sm:p-6">
      <div className="flex flex-wrap gap-2">
        {["All", ...ROUTES.map((r) => r.name)].map((r) => <Btn key={r} on={route === r} className="text-xs" onClick={() => setRoute(r)}>{r}</Btn>)}
        <span className="mx-1 hidden w-px bg-border sm:block" />
        {(["All", "Done", "Pending", "Issue"] as const).map((st) => <Btn key={st} on={status === st} className="text-xs" onClick={() => setStatus(st)}>{st !== "All" && <i className="size-2 rounded-full" style={{ background: STATUS_COLOR[st] }} />}{st}</Btn>)}
        <select value={pole} onChange={(e) => setPole(e.target.value as "All" | Pole)} className="rounded-full border border-border bg-card px-3 py-1.5 text-xs" aria-label="Pole type">
          {["All", "Steel", "Concrete", "Wooden"].map((p) => <option key={p} value={p}>{p === "All" ? "All pole types" : `${p} poles`}</option>)}
        </select>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Sites shown" value={shown.length} /><Stat label="Done" value={count("Done")} tone="#16a34a" /><Stat label="Pending" value={count("Pending")} tone="#ca8a04" /><Stat label="Issues" value={count("Issue")} tone="#e5484d" />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="overflow-hidden rounded-xl bg-[#0d2a1c]">
          <svg viewBox="0 0 600 420" className="h-auto w-full" role="img" aria-label="Survey route map">
            {Array.from({ length: 14 }, (_, i) => <path key={i} d={`M0 ${i * 32} Q300 ${i * 32 - 24} 600 ${i * 32 + 10}`} stroke="#1c4a33" fill="none" />)}
            {ROUTES.map((r) => <g key={r.name} opacity={route === "All" || route === r.name ? 1 : 0.15}><path d={r.path} stroke={r.color} strokeOpacity=".22" strokeWidth="10" fill="none" strokeLinecap="round" /><path d={r.path} stroke={r.color} strokeWidth="3" fill="none" strokeLinecap="round" /></g>)}
            {shown.map((s) => <g key={s.id} role="button" tabIndex={0} aria-label={`Site ${s.id}, ${s.status}`} onClick={() => setSel(s)} onKeyDown={(e) => e.key === "Enter" && setSel(s)} className="cursor-pointer outline-none">
              <circle cx={s.x} cy={s.y} r={sel?.id === s.id ? 10 : 7} fill="#0d2a1c" stroke={STATUS_COLOR[s.status]} strokeWidth="3" />
              {sel?.id === s.id && <circle cx={s.x} cy={s.y} r={16} fill="none" stroke="#fff" strokeWidth="1.5" className="ia-pulse" />}
            </g>)}
            {ROUTES.map((r, i) => <text key={r.name} x={14} y={22 + i * 18} fontSize="12" fill={r.color} style={{ fontFamily: "var(--font-mono, monospace)" }}>— {r.name}</text>)}
          </svg>
        </div>
        <div className="flex flex-col gap-3">
          {sel ? (
            <div className="rounded-xl border border-border bg-card p-4">
              <div className="flex items-center justify-between"><p className="inline-flex items-center gap-1.5 font-display text-2xl font-semibold"><MapPin size={18} className="text-accent" />{sel.id}</p><span className="rounded-full px-2.5 py-0.5 text-xs font-medium text-black" style={{ background: STATUS_COLOR[sel.status] }}>{sel.status}</span></div>
              <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                {[["Route", sel.route], ["Chainage", `${sel.km} km`], ["Pole type", sel.pole], ["Height", `${sel.height} m`], ["Last visit", sel.visited], ["Note", sel.note]].map(([k, v]) => <div key={k}><dt className="text-[11px] text-muted-foreground">{k}</dt><dd className="font-medium">{v}</dd></div>)}
              </dl>
            </div>
          ) : <div className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">Tap a site on the map or in the list to see its details.</div>}
          <div className="max-h-72 overflow-y-auto rounded-xl border border-border">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 bg-card text-[11px] text-muted-foreground"><tr><th className="px-3 py-2 font-normal">Site</th><th className="font-normal">Route</th><th className="font-normal">Pole</th><th className="font-normal">Status</th></tr></thead>
              <tbody>{shown.map((s) => <tr key={s.id} onClick={() => setSel(s)} className={`cursor-pointer border-t border-border hover:bg-secondary ${sel?.id === s.id ? "bg-secondary" : ""}`}><td className="px-3 py-1.5 font-mono text-xs">{s.id}</td><td className="text-xs">{s.route.replace("Route ", "")}</td><td className="text-xs">{s.pole}</td><td><span className="inline-flex items-center gap-1 text-xs"><i className="size-2 rounded-full" style={{ background: STATUS_COLOR[s.status] }} />{s.status}</span></td></tr>)}</tbody>
            </table>
          </div>
        </div>
      </div>
      <p className="mt-3 text-[11px] text-muted-foreground">Sample survey data: 48 sites on 3 routes.</p>
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { BellRing, CheckCircle2, Users } from "lucide-react";
import { Stat, reducedMotion, seeded } from "./parts";

const CAMS = ["Main gate", "Parking A", "Lobby", "Corridor 2", "Loading bay", "Junction 4", "Server room", "Roof", "Car park exit"];
const KINDS = [
  { type: "Motion after hours", team: "Patrol" }, { type: "Camera offline", team: "Tech" }, { type: "Crowd building up", team: "Patrol" },
  { type: "Vehicle in wrong lane", team: "Traffic" }, { type: "Door held open", team: "Patrol" }, { type: "Signal loss", team: "Tech" },
];
const TEAMS = ["Patrol", "Tech", "Traffic"];
type St = "new" | "assigned" | "resolved";
interface Alert { id: number; cam: number; type: string; team: string; st: St; at: number; took?: number }

function Feed({ i, alert }: { i: number; alert: boolean }) {
  const kind = i % 3;
  return (
    <svg viewBox="0 0 160 90" className="h-full w-full" aria-hidden="true">
      <rect width="160" height="90" fill={alert ? "#2a0f12" : "#101820"} />
      {kind === 0 && <><path d="M0 70h160" stroke="#2a3a4a" strokeWidth="18" /><rect x="0" y="64" width="16" height="9" rx="2" fill="#ffcf5c" style={{ animation: `cr-drive ${4 + i}s linear ${-i}s infinite` }} /><rect x="0" y="66" width="14" height="7" rx="2" fill="#7cf7c8" style={{ animation: `cr-drive ${6 + i}s linear ${-i * 2}s infinite reverse` }} /></>}
      {kind === 1 && <><path d="M30 90L60 30h40l30 60" fill="#16202b" stroke="#2a3a4a" /><circle cx="80" cy="56" r="5" fill="#9bb4cc" style={{ animation: `cr-walk 5s ease-in-out ${-i}s infinite alternate` }} /></>}
      {kind === 2 && <>{[0, 1, 2, 3].map((k) => <rect key={k} x={14 + k * 36} y={40} width={26} height={30} fill="#16202b" stroke="#2a3a4a" />)}<rect x="14" y="40" width="26" height="30" fill="#3d8bff" opacity=".15" style={{ animation: `ia-blink 3s ${i * .3}s infinite` }} /></>}
      <text x="6" y="12" fontSize="8" fill="#7f93a8" style={{ fontFamily: "var(--font-mono, monospace)" }}>CAM {String(i + 1).padStart(2, "0")} · {CAMS[i]}</text>
      <circle cx="152" cy="9" r="3" fill={alert ? "#ff5a5f" : "#2bd47d"} className="ia-blink" />
    </svg>
  );
}

export function ControlRoom() {
  const rnd = useRef(seeded(7));
  const next = useRef(1);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const [tick, setTick] = useState(0);

  const raise = () => {
    const k = KINDS[Math.floor(rnd.current() * KINDS.length)];
    setAlerts((a) => [{ id: next.current++, cam: Math.floor(rnd.current() * CAMS.length), type: k.type, team: k.team, st: "new" as St, at: Date.now() }, ...a].slice(0, 14));
  };
  useEffect(() => { raise(); raise(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = setInterval(() => { setTick((x) => x + 1); if (!reducedMotion() && Math.random() < 0.35) raise(); }, 2500);
    return () => clearInterval(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (id: number, st: St, team?: string) => setAlerts((a) => a.map((x) => x.id === id ? { ...x, st, team: team ?? x.team, took: st === "resolved" ? Math.round((Date.now() - x.at) / 1000) : x.took } : x));
  const open = alerts.filter((a) => a.st !== "resolved");
  const done = alerts.filter((a) => a.st === "resolved");
  const avg = done.length ? Math.round(done.reduce((s, a) => s + (a.took ?? 0), 0) / done.length) : 0;
  const active = alerts.find((a) => a.id === sel);
  const alertCams = new Set(open.map((a) => a.cam));
  void tick;

  return (
    <div className="p-4 sm:p-6">
      <style>{"@keyframes cr-drive { from { transform: translateX(-20px); } to { transform: translateX(170px); } } @keyframes cr-walk { from { transform: translate(-18px, 10px); } to { transform: translate(22px, -6px); } }"}</style>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Open alerts" value={alerts.filter((a) => a.st === "new").length} tone="#e5484d" /><Stat label="Assigned" value={alerts.filter((a) => a.st === "assigned").length} tone="#ca8a04" />
        <Stat label="Resolved" value={done.length} tone="#16a34a" /><Stat label="Avg. response" value={done.length ? `${avg}s` : "–"} />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-[#0b0f14] p-1.5">
          {CAMS.map((c, i) => (
            <button key={c} type="button" onClick={() => { const a = open.find((x) => x.cam === i); setSel(a ? a.id : null); }} aria-label={`Camera ${i + 1}, ${c}${alertCams.has(i) ? ", alert" : ""}`}
              className={`aspect-video overflow-hidden rounded-md ring-2 transition ${active?.cam === i ? "ring-[#ffcf5c]" : alertCams.has(i) ? "ring-[#ff5a5f]" : "ring-transparent"}`}>
              <Feed i={i} alert={alertCams.has(i)} />
            </button>
          ))}
        </div>
        <div className="flex flex-col gap-3">
          {active ? (
            <div className="rounded-xl border border-border bg-card p-4">
              <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Alert #{active.id} · CAM {String(active.cam + 1).padStart(2, "0")}</p>
              <h3 className="mt-1 font-display text-xl font-semibold">{active.type}</h3>
              <p className="text-sm text-muted-foreground">{CAMS[active.cam]} · suggested team: {active.team}</p>
              {active.st === "new" && <div className="mt-3 flex flex-wrap gap-1.5">{TEAMS.map((t) => <button key={t} type="button" onClick={() => set(active.id, "assigned", t)} className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-sm ${t === active.team ? "border-foreground bg-foreground text-background" : "border-border"}`}><Users size={13} />{t}</button>)}</div>}
              {active.st === "assigned" && <button type="button" onClick={() => set(active.id, "resolved")} className="mt-3 inline-flex items-center gap-1 rounded-full bg-[#0f9f6e] px-4 py-2 text-sm text-white"><CheckCircle2 size={14} />Mark resolved ({active.team})</button>}
              {active.st === "resolved" && <p className="mt-3 text-sm text-[#0f9f6e]">Resolved in {active.took}s by {active.team}.</p>}
            </div>
          ) : <div className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">Pick an alert, check the camera, send a team, then mark it resolved.</div>}
          <ul className="max-h-72 overflow-y-auto rounded-xl border border-border" aria-live="polite">
            {alerts.map((a) => (
              <li key={a.id}><button type="button" onClick={() => setSel(a.id)} className={`flex w-full items-center gap-2 border-b border-border px-3 py-2 text-left text-sm hover:bg-secondary ${sel === a.id ? "bg-secondary" : ""}`}>
                {a.st === "resolved" ? <CheckCircle2 size={15} className="text-[#0f9f6e]" /> : <BellRing size={15} className={a.st === "new" ? "text-[#e5484d]" : "text-[#ca8a04]"} />}
                <span className="flex-1">{a.type}<span className="block text-[11px] text-muted-foreground">CAM {String(a.cam + 1).padStart(2, "0")} · {CAMS[a.cam]}</span></span>
                <span className="font-mono text-[10px] text-muted-foreground">{a.st === "new" ? `${Math.round((Date.now() - a.at) / 1000)}s` : a.st}</span>
              </button></li>
            ))}
          </ul>
        </div>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">A simulation: alerts are generated by the page. Cameras watch → the system flags → an operator checks → a team responds.</p>
    </div>
  );
}

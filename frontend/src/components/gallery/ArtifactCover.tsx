/**
 * Custom SVG covers for the showcase gallery (400 × 250). Fixed artwork colours,
 * with motion on hover: bars grow, orbits spin, dots travel (styles in ideas/ideas.css).
 */
import type { CSSProperties, ReactNode } from "react";
import "../ideas/ideas.css";

const v = (o: Record<string, string | number>) => o as CSSProperties;
const label = (text: string, fill: string, x = 20, y = 30) => <text x={x} y={y} fontSize="10" fill={fill} letterSpacing="2" className="mono" style={{ fontFamily: "var(--font-mono, monospace)" }}>{text}</text>;
const title = (text: string, fill: string, x = 20, y = 228, size = 26) => <text x={x} y={y} fontSize={size} fontWeight="700" fill={fill} style={{ fontFamily: "var(--font-display, 'Space Grotesk', sans-serif)", letterSpacing: "-.02em" }}>{text}</text>;

// Approximate positions of Indian cities on a 400 × 250 cover.
const CITIES: [number, number, number][] = [[190, 70, 1], [175, 98, .7], [160, 140, .9], [232, 128, .6], [262, 112, 1], [204, 184, .8], [186, 206, .9], [212, 160, .5], [150, 118, .6], [242, 86, .7], [292, 92, .5], [196, 130, .6]];

const COVERS: Record<string, () => ReactNode> = {
  "city-pulse": () => <>
    <rect width="400" height="250" fill="#07070a" />
    <defs><radialGradient id="cv-glow"><stop offset="0" stopColor="#7cf7c8" /><stop offset=".4" stopColor="#7cf7c8" stopOpacity=".35" /><stop offset="1" stopColor="#7cf7c8" stopOpacity="0" /></radialGradient></defs>
    {Array.from({ length: 22 }, (_, r) => Array.from({ length: 36 }, (_, c) => <circle key={`${r}-${c}`} cx={10 + c * 11} cy={8 + r * 11} r=".9" fill="#ffffff" opacity=".07" />))}
    {CITIES.map(([x, y, s], i) => <g key={i}><circle cx={x} cy={y} r={18 * s} fill="url(#cv-glow)" className="cv-glow" style={v({ "--d": `${i * .21}s` })} /><circle cx={x} cy={y} r={3} fill={i % 3 === 1 ? "#ffcf5c" : "#7cf7c8"} /></g>)}
    {CITIES.slice(0, 6).map(([x, y], i) => { const [x2, y2] = CITIES[(i + 3) % CITIES.length]; return <circle key={i} r="2" fill="#fff" className="cv-travel" style={v({ offsetPath: `path("M${x} ${y} L${x2} ${y2}")`, animationDelay: `${i * .5}s` })} />; })}
    {label("LIVE · 12 CITIES", "#7cf7c8")}
    <text x="380" y="30" fontSize="10" fill="#ffcf5c" textAnchor="end" style={{ fontFamily: "var(--font-mono, monospace)" }}>AQI 112 · 31°C</text>
    {title("City Pulse", "#fff")}
  </>,

  "site-survey-command": () => <>
    <rect width="400" height="250" fill="#0d2a1c" />
    {Array.from({ length: 10 }, (_, i) => <path key={i} d={`M0 ${20 + i * 25} Q200 ${i * 25 - 10} 400 ${30 + i * 25}`} stroke="#1c4a33" fill="none" />)}
    {[["M20 200 C90 170 120 120 190 110 S300 60 380 40", 0], ["M40 230 C120 210 200 190 250 150 S330 120 390 130", .4], ["M10 120 C80 130 140 160 210 170", .8]].map(([d, del], i) => <g key={i}><path d={d as string} stroke="#c6f432" strokeOpacity=".25" strokeWidth="6" fill="none" strokeLinecap="round" /><path d={d as string} stroke="#c6f432" strokeWidth="2.5" fill="none" className="cv-dash" style={v({ animationDelay: `${del}s` })} /></g>)}
    {[[190, 110, "#c6f432"], [300, 70, "#c6f432"], [250, 150, "#ffcf5c"], [120, 145, "#ff6b6b"], [90, 178, "#c6f432"], [340, 124, "#ffcf5c"]].map(([x, y, f], i) => <g key={i} className="cv-lift" style={v({ transitionDelay: `${i * 50}ms` })}><rect x={(x as number) - 2} y={(y as number) - 16} width="4" height="16" fill={f as string} /><circle cx={x as number} cy={y as number} r="4" fill="#0d2a1c" stroke={f as string} strokeWidth="2" /></g>)}
    {label("ROUTES 3 · SITES 48", "#c6f432")}
    {title("Site Survey Command", "#effbd6", 20, 228, 24)}
  </>,

  "build-your-network": () => <>
    <rect width="400" height="250" fill="#1546a0" />
    {Array.from({ length: 21 }, (_, i) => <line key={`v${i}`} x1={i * 20} x2={i * 20} y1="0" y2="250" stroke="#fff" strokeOpacity={i % 5 ? .06 : .14} />)}
    {Array.from({ length: 13 }, (_, i) => <line key={`h${i}`} y1={i * 20} y2={i * 20} x1="0" x2="400" stroke="#fff" strokeOpacity={i % 5 ? .06 : .14} />)}
    {[["M90 110H190"], ["M230 110 L300 60"], ["M230 110 L300 160"], ["M230 110 L330 110"]].map(([d], i) => <g key={i}><path d={d} stroke="#ffffff" strokeOpacity=".7" strokeWidth="2" fill="none" className="cv-dash" /><circle r="3.5" fill="#ffcf5c" className="cv-travel" style={v({ offsetPath: `path("${d}")`, animationDuration: "1.8s", animationDelay: `${i * .3}s` })} /></g>)}
    {[[70, 110, "router"], [210, 110, "switch"], [310, 56, "cam"], [310, 164, "cam"], [342, 110, "pc"]].map(([x, y, k], i) => <g key={i} transform={`translate(${x} ${y})`}>
      <rect x="-20" y="-16" width="40" height="32" rx="7" fill="#1546a0" stroke="#fff" strokeWidth="1.6" />
      {k === "router" && <><path d="M-10 4h20M-6 -2a8 8 0 0 1 12 0M-10 -6a14 14 0 0 1 20 0" stroke="#fff" strokeWidth="1.5" fill="none" /></>}
      {k === "switch" && [-10, -4, 2, 8].map((xx) => <rect key={xx} x={xx} y="-3" width="4" height="6" fill="#fff" />)}
      {k === "cam" && <><rect x="-10" y="-6" width="14" height="10" rx="2" fill="#fff" /><path d="M4 -4l7-3v10l-7-3z" fill="#fff" /></>}
      {k === "pc" && <><rect x="-10" y="-9" width="20" height="13" rx="1.5" fill="none" stroke="#fff" strokeWidth="1.5" /><path d="M-5 9h10M0 4v5" stroke="#fff" strokeWidth="1.5" /></>}
    </g>)}
    {label("BLUEPRINT / DRAG · CONNECT · CHECK", "#cfe0ff")}
    {title("Build Your Network", "#fff")}
  </>,

  "sorting-race": () => <>
    <rect width="400" height="250" fill="#0d0d12" />
    {Array.from({ length: 24 }, (_, i) => { const h = 30 + ((i * 37) % 23) * 6; return <rect key={i} x={20 + i * 15.4} y={190 - h} width="11" height={h} rx="2" fill={`hsl(${i * 15}, 90%, 62%)`} className="cv-bar" style={v({ "--s": (0.75 + ((i * 7) % 10) / 15).toFixed(2), transitionDelay: `${i * 18}ms` })} />; })}
    <line x1="16" x2="384" y1="191" y2="191" stroke="#fff" strokeOpacity=".2" />
    {label("BUBBLE · INSERTION · QUICK", "#9b9bb0")}
    {title("Sorting Race", "#fff")}
  </>,

  "gravity-playground": () => <>
    <rect width="400" height="250" fill="#05060f" />
    {Array.from({ length: 60 }, (_, i) => <circle key={i} cx={(i * 67) % 400} cy={(i * 41) % 250} r={i % 7 ? .7 : 1.3} fill="#fff" opacity=".5" />)}
    <circle cx="200" cy="118" r="18" fill="#ffcf5c" /><circle cx="200" cy="118" r="30" fill="#ffcf5c" opacity=".12" />
    {[[46, "#7c9cff", 9], [72, "#ff7ac6", 15], [98, "#7cf7c8", 24]].map(([r, f, t], i) => <g key={i}>
      <circle cx="200" cy="118" r={r as number} fill="none" stroke={f as string} strokeOpacity=".22" strokeDasharray="2 4" />
      <g className="cv-orbit" style={v({ "--ox": "200px", "--oy": "118px", "--t": `${t}s` })}>{[0, 1, 2, 3, 4, 5].map((k) => <circle key={k} cx={200 + (r as number)} cy="118" r={(4 + i) * (1 - k / 7)} fill={f as string} opacity={k ? .45 - k * .07 : 1} transform={`rotate(${k * 6} 200 118)`} />)}</g>
    </g>)}
    {label("N-BODY · TAP TO ADD", "#9aa3c7")}
    {title("Gravity Playground", "#fff")}
  </>,

  "sound-painter": () => <>
    <rect width="400" height="250" fill="#050507" />
    <defs><linearGradient id="cv-neon" x1="0" x2="1"><stop offset="0" stopColor="#ff3dbb" /><stop offset=".5" stopColor="#7c5cff" /><stop offset="1" stopColor="#21e6ff" /></linearGradient></defs>
    <g className="cv-wave">{[0, 1, 2].map((k) => <path key={k} d={Array.from({ length: 61 }, (_, i) => { const x = i * 8; const y = 118 + Math.sin(i * .45 + k) * (28 - k * 8) * Math.sin(i * .09 + 1); return `${i ? "L" : "M"}${x} ${y.toFixed(1)}`; }).join(" ")} stroke="url(#cv-neon)" strokeWidth={3 - k * .8} fill="none" opacity={1 - k * .3} style={{ filter: "drop-shadow(0 0 6px #7c5cff)" }} />)}</g>
    {[[60, 60, 10, "#ff3dbb"], [320, 70, 14, "#21e6ff"], [280, 180, 8, "#7c5cff"], [110, 182, 12, "#21e6ff"]].map(([x, y, r, f], i) => <circle key={i} cx={x as number} cy={y as number} r={r as number} fill="none" stroke={f as string} strokeWidth="2" className="cv-glow" style={v({ "--d": `${i * .4}s` })} />)}
    {label("MIC → SHAPES · STAYS ON YOUR DEVICE", "#8b8ba0")}
    {title("Sound Painter", "#fff")}
  </>,

  "journey-of-an-email": () => <>
    <rect width="400" height="250" fill="#ffd84d" />
    <path d="M40 190 C90 110 150 210 200 130 S300 60 360 80" stroke="#1a1a1a" strokeWidth="2.5" strokeDasharray="2 8" strokeLinecap="round" fill="none" />
    {[[40, 190], [200, 130], [360, 80]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="9" fill="#1a1a1a" />)}
    <g className="cv-travel" style={v({ offsetPath: 'path("M40 190 C90 110 150 210 200 130 S300 60 360 80")', animationDuration: "3.2s", animationDelay: "-1.15s" })}><rect x="-14" y="-10" width="28" height="20" rx="3" fill="#fff" stroke="#1a1a1a" strokeWidth="2" /><path d="M-14 -10l14 11 14-11" fill="none" stroke="#1a1a1a" strokeWidth="2" /></g>
    <text x="40" y="214" fontSize="9" textAnchor="middle" fill="#1a1a1a" style={{ fontFamily: "var(--font-mono, monospace)" }}>PHONE</text>
    <text x="200" y="156" fontSize="9" textAnchor="middle" fill="#1a1a1a" style={{ fontFamily: "var(--font-mono, monospace)" }}>SMTP</text>
    <text x="360" y="106" fontSize="9" textAnchor="middle" fill="#1a1a1a" style={{ fontFamily: "var(--font-mono, monospace)" }}>INBOX</text>
    {label("7 STOPS · 2 SECONDS", "#1a1a1a")}
    {title("Journey of an Email", "#1a1a1a")}
  </>,

  "smart-city-day": () => <>
    <defs><linearGradient id="cv-sky" x1="0" x2="1"><stop offset="0" stopColor="#ffb36b" /><stop offset=".45" stopColor="#7ec8ff" /><stop offset=".75" stopColor="#6a4bc4" /><stop offset="1" stopColor="#0f1030" /></linearGradient></defs>
    <rect width="400" height="250" fill="url(#cv-sky)" />
    <circle cx="70" cy="80" r="22" fill="#fff4c2" className="cv-sun" />
    {[[20, 70], [60, 110], [96, 60], [140, 130], [180, 90], [216, 150], [256, 100], [296, 140], [336, 80], [370, 120]].map(([x, h], i) => <g key={i}><rect x={x} y={200 - h} width="34" height={h} fill={`hsl(250, 30%, ${22 - i}%)`} />{Array.from({ length: Math.floor(h / 18) }, (_, r) => <rect key={r} x={x + 7 + (r % 2) * 12} y={208 - h + r * 18} width="6" height="6" fill="#ffd84d" opacity={i > 5 ? .9 : .15} className={i > 5 ? "cv-glow" : undefined} style={v({ "--d": `${(i + r) * .2}s` })} />)}</g>)}
    <rect y="200" width="400" height="50" fill="#14122a" />
    {label("06:00 → 24:00", "#1a1440")}
    {title("A Day in a Smart City", "#fff", 20, 232, 24)}
  </>,

  "pitch-in-five-slides": () => <>
    <rect width="400" height="250" fill="#ff6a1a" />
    <text x="-6" y="214" fontSize="250" fontWeight="800" fill="#1a1a1a" opacity=".92" style={{ fontFamily: "var(--font-display, sans-serif)", letterSpacing: "-.06em" }}>5</text>
    {[0, 1, 2, 3, 4].map((i) => <rect key={i} x={200 + i * 34} y={150 - [30, 52, 70, 96, 124][i]} width="22" height={[30, 52, 70, 96, 124][i]} rx="3" fill={i === 4 ? "#fff" : "#1a1a1a"} className="cv-bar" style={v({ "--s": 1.15, transitionDelay: `${i * 60}ms` })} />)}
    <line x1="196" x2="372" y1="150" y2="150" stroke="#1a1a1a" strokeWidth="2" />
    {label("SLIDES 01–05 · LIVE POLL", "#1a1a1a", 200, 30)}
    {title("Pitch in Five Slides", "#1a1a1a", 200, 200, 20)}
    <text x="200" y="222" fontSize="11" fill="#1a1a1a" style={{ fontFamily: "var(--font-mono, monospace)" }}>₹2.4 Cr ARR · +38%</text>
  </>,

  "control-room": () => <>
    <rect width="400" height="250" fill="#0b0f14" />
    {Array.from({ length: 12 }, (_, i) => { const x = 18 + (i % 4) * 92; const y = 42 + Math.floor(i / 4) * 52; const alert = i === 5 || i === 10; return <g key={i}><rect x={x} y={y} width="84" height="44" rx="4" fill={alert ? "#3a1214" : "#16202b"} stroke={alert ? "#ff5a5f" : "#2a3a4a"} className={alert ? "cv-alert" : "cv-tile"} /><path d={`M${x + 8} ${y + 34} l14 -12 10 8 16 -14 18 18`} stroke={alert ? "#ff5a5f" : "#3d8bff"} strokeOpacity=".6" fill="none" /><circle cx={x + 76} cy={y + 8} r="2.5" fill={alert ? "#ff5a5f" : "#2bd47d"} className="cv-glow" style={v({ "--d": `${i * .17}s` })} /></g>; })}
    {label("CAM 12 · ALERTS 2 · TEAMS 3", "#7f93a8")}
    {title("Inside a Control Room", "#fff", 20, 232, 22)}
  </>,

  "living-resume": () => <>
    <rect width="400" height="250" fill="#bff0d4" />
    <g className="cv-lift"><rect x="60" y="40" width="280" height="150" rx="16" fill="#fff" stroke="#0e3b2a" strokeWidth="2" />
      <circle cx="110" cy="92" r="28" fill="#0e3b2a" /><circle cx="110" cy="84" r="10" fill="#bff0d4" /><path d="M92 108a18 14 0 0 1 36 0" fill="#bff0d4" />
      <rect x="152" y="74" width="140" height="12" rx="6" fill="#0e3b2a" /><rect x="152" y="96" width="96" height="8" rx="4" fill="#0e3b2a" opacity=".35" />
      {["Code", "Design", "Data", "Writing"].map((c, i) => <g key={c} className={i % 2 ? "cv-flip cv-chip-off" : "cv-flip"}><rect x={80 + i * 64} y="140" width="56" height="22" rx="11" fill={i % 2 ? "#e6f7ee" : "#0e3b2a"} stroke="#0e3b2a" /><text x={108 + i * 64} y="155" fontSize="10" textAnchor="middle" fill={i % 2 ? "#0e3b2a" : "#bff0d4"} fontWeight="600">{c}</text></g>)}
    </g>
    {label("RESUME · 6 PROJECT STORIES", "#0e3b2a")}
    {title("The Living Resume", "#0e3b2a")}
  </>,

  "ip-address-field-guide": () => <>
    <rect width="400" height="250" fill="#f6efdf" />
    <text x="20" y="120" fontSize="62" fontWeight="800" fill="#1c1a16" style={{ fontFamily: "var(--font-display, sans-serif)", letterSpacing: "-.04em" }}>192.168</text>
    <text x="20" y="176" fontSize="62" fontWeight="800" fill="#c2410c" style={{ fontFamily: "var(--font-display, sans-serif)", letterSpacing: "-.04em" }}>.1.0/24</text>
    {Array.from({ length: 32 }, (_, i) => <text key={i} x={20 + i * 11.4} y="200" fontSize="10" fill={i < 24 ? "#1c1a16" : "#c2410c"} className="cv-glow" style={v({ fontFamily: "var(--font-mono, monospace)", "--d": `${i * .08}s` })}>{i < 24 ? "1" : "0"}</text>)}
    {label("FIELD GUIDE · SUBNETTING", "#6b5f4b")}
    {title("The IP Address Field Guide", "#1c1a16", 20, 232, 20)}
  </>,
};

export function ArtifactCover({ slug, live = false, className = "" }: { slug: string; live?: boolean; className?: string }) {
  const draw = COVERS[slug];
  return (
    <svg viewBox="0 0 400 250" preserveAspectRatio="xMidYMid slice" className={`cv ${live ? "cv-live" : ""} ${className}`} role="img" aria-label={`${slug.replace(/-/g, " ")} cover`}>
      {draw ? draw() : <rect width="400" height="250" fill="var(--secondary)" />}
    </svg>
  );
}

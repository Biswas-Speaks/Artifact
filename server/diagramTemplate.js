/**
 * server/diagramTemplate.js
 * Returns the HTML for the Biswa Diagrams editor — a single-file web app.
 *
 * The editor communicates with the server via fetch() for:
 *   GET  /api/diagrams/:id    — load diagram data + watermark info
 *   PUT  /api/diagrams/:id    — autosave diagram data
 *   DELETE /api/diagrams/:id  — delete
 *
 * If watermark=true, a watermark overlay is injected and all exports include it.
 *
 * @param {object} opts
 * @param {string} opts.diagramId  — UUID of the diagram
 * @param {string} opts.token      — JWT token for auth (passed as cookie already)
 * @param {boolean} opts.watermark — whether to show watermark
 * @param {string} opts.watermarkText — watermark text
 * @param {string} opts.userName   — for display
 */
'use strict';

function diagramEditorHTML(opts) {
  const { diagramId, watermark, watermarkText } = opts;
  const wmText = watermarkText || 'biswa.io';
  const escapeHTML = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const scriptJSON = value => JSON.stringify(value).replace(/</g, '\\u003c');

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Biswa Diagrams</title>
<style>
:root{--bg:#f6f7ff;--bgi:radial-gradient(ellipse at 50% 40%,#fff 3%,#f6f8ff 49%,#e7e5ff 100%);--pn:#ffffffc7;--tx:#0a0b0f;--mu:#7471ac;--bd:#dedff0;--ac:#6755f6;--nd:#fff;--gr:#c4c7ea;box-sizing:border-box;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#13151a;--pn:#1c1f26;--tx:#e8eaf0;--mu:#8b93a3;--bd:#2c303a;--ac:#818cf8;--nd:#242833;--gr:#262a34;--bgi:#13151a}}
:root[data-theme="dark"]{--bgi:#13151a;--bg:#13151a;--pn:#1c1f26;--tx:#e8eaf0;--mu:#8b93a3;--bd:#2c303a;--ac:#818cf8;--nd:#242833;--gr:#262a34}
*{box-sizing:border-box}html,body{height:100%;margin:0}
body{background:var(--bgi);color:var(--tx);font:13px Inter,system-ui,-apple-system,"Segoe UI",sans-serif;display:flex;flex-direction:column}
header{display:flex;gap:6px;align-items:center;padding:10px 14px;margin:10px 10px 0;background:var(--pn);border:1px solid #fff;border-radius:18px;box-shadow:0 18px 55px #8989bd2e;backdrop-filter:blur(18px);flex-wrap:wrap}
header,main{position:relative;z-index:1}
.sh{position:fixed;pointer-events:none;z-index:0;opacity:.4;animation:fl 7s ease-in-out infinite alternate}
.t1{width:120px;height:120px;border-radius:50%;border:30px solid #f08071;right:22%;top:8%}
.t2{width:90px;height:90px;border-radius:50%;border:22px solid #3bd0a0;left:32%;bottom:5%}
.cb{width:90px;height:90px;border-radius:20px;background:linear-gradient(135deg,#7bc9ff,#187cf1);right:4%;bottom:9%;transform:rotate(-17deg)}
@keyframes fl{to{translate:0 -20px;rotate:8deg}}
header b{font-size:13px;font-weight:850;letter-spacing:.25em;margin-right:10px}
header b i{color:var(--ac);font-style:normal}
button,select,input,textarea{font:inherit;color:var(--tx);background:#ffffffcc;border:1px solid var(--bd);border-radius:10px;padding:6px 11px}
button{border-radius:100px;cursor:pointer}
button.pr{background:#0b0c11;color:#fff;border-color:#0b0c11}
button:hover{border-color:var(--ac)}
button.ic{display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;padding:0;border-radius:10px;border:1px solid var(--bd);background:#ffffffcc;cursor:pointer;transition:border-color .15s}
button.ic:hover{border-color:var(--ac);background:var(--ac);color:#fff}
button.ic svg{width:18px;height:18px}
main{flex:1;display:flex;min-height:0;gap:10px;padding:10px}
aside{width:220px;background:var(--pn);border:1px solid #fff;border-radius:18px;box-shadow:0 18px 55px #8989bd2e;backdrop-filter:blur(18px);overflow:auto;padding:12px;flex-shrink:0}
aside.r{width:240px}
aside h4{margin:12px 0 6px;font-size:11px;text-transform:uppercase;color:var(--mu);letter-spacing:.2em;font-family:ui-monospace,monospace}
.it{display:flex;gap:8px;align-items:center;padding:6px 8px;border:1px solid var(--bd);border-radius:8px;margin-bottom:5px;cursor:grab;background:var(--nd)}
.it:hover{border-color:var(--ac)}
.it span{font-size:18px}
#cv{flex:1;min-width:0;touch-action:none;background:transparent;border:1px solid var(--bd);border-radius:18px}
label{display:block;margin:8px 0 3px;color:var(--mu);font-size:11px}
aside input,aside select,aside textarea{width:100%}
#code{display:flex;gap:8px;padding:8px;background:var(--pn);border-top:1px solid var(--bd);height:190px}
#code[hidden]{display:none}
#code textarea{flex:1;font:12px ui-monospace,monospace;resize:none}
.fl{animation:dash .7s linear infinite}
.rv{animation-direction:reverse}
@keyframes dash{to{stroke-dashoffset:-14}}
.lg{position:absolute;right:12px;bottom:12px;z-index:2;background:var(--pn);border:1px solid #fff;border-radius:12px;padding:8px 12px;font:11px ui-monospace,monospace;color:var(--mu);pointer-events:none;backdrop-filter:blur(12px)}
.lg i{display:inline-block;width:9px;height:9px;border-radius:50%;margin:0 4px 0 8px}
#tt{font-size:20px;font-weight:800;border:0;background:transparent;padding:4px 8px;width:100%;letter-spacing:-.02em}
#bar{padding:8px 4px 0;display:flex;gap:10px;align-items:center}
#md{position:fixed;inset:0;background:#0a0b0f66;display:flex;align-items:center;justify-content:center;z-index:9;backdrop-filter:blur(4px)}
#md[hidden]{display:none}
#md .card{background:var(--nd);border-radius:20px;padding:20px;width:min(680px,92vw);max-height:82vh;overflow:auto;box-shadow:0 30px 80px #0004}
.hint{color:var(--mu);font-size:12px;line-height:1.5}
.wm{position:fixed;inset:0;pointer-events:none;z-index:0;display:flex;align-items:center;justify-content:center;overflow:hidden}
.wm-grid{position:absolute;inset:0;display:flex;flex-wrap:wrap;gap:0;transform:rotate(-25deg) scale(3)}
.wm-item{color:rgba(103,85,246,.07);font:600 14px Inter,sans-serif;white-space:nowrap;padding:40px 60px;user-select:none}
.save-badge{position:fixed;top:16px;right:20px;z-index:5;font:11px ui-monospace,monospace;color:var(--mu);background:var(--pn);border:1px solid var(--bd);border-radius:8px;padding:4px 10px;backdrop-filter:blur(8px)}
.save-badge.ok{color:#10b981;border-color:#10b98133}
.save-badge.save{color:#f59e0b;border-color:#f59e0b33}
@media(max-width:760px){aside{width:140px}aside.r{width:160px}}
</style></head><body>
${watermark ? `<div class="wm"><div class="wm-grid">${Array.from({length: 48 }, () => `<div class="wm-item">${escapeHTML(wmText)}</div>`).join('')}</div></div>` : ''}
<div class="sh t1"></div><div class="sh t2"></div><div class="sh cb"></div>
<div class="save-badge" id="sb">Loading…</div>
<header>
<b>BISWA<i>/</i>DIAGRAMS</b>
<button class="ic" id="un" title="Undo (Ctrl+Z)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 00-15-6.7L3 13"/></svg></button>
<button class="ic" id="re" title="Redo (Ctrl+Y)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0115-6.7L21 13"/></svg></button>
<button class="ic" id="zo" title="Zoom out"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 12h14"/></svg></button>
<button class="ic" id="zi" title="Zoom in"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></button>
<button class="ic" id="fit" title="Fit to screen"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4"/></svg></button>
<button id="lay">Auto-layout</button>
<button id="cd">&lt;/&gt; Code</button>
<button id="fw">Flow: on</button>
<button id="aib" class="pr">✨ AI</button>
<button id="ex1">⬇ JSON</button>
<button id="ex2">SVG</button>
<button id="ex3">PNG</button>
<button id="ex4" class="pr">PDF</button>
<button id="imp">⬆ JSON</button>
<button id="clr">New</button>
<button class="ic" id="th" title="Toggle theme"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg></button>
<input type="file" id="fi" accept=".json" hidden>
</header>
<main>
<aside><input id="q" placeholder="Search devices…" style="width:100%"><div id="lib"></div></aside>
<div style="flex:1;min-width:0;display:flex;flex-direction:column;position:relative">
<div class="lg">LINK LOAD<i style="background:#10b981"></i>&lt;60%<i style="background:#f59e0b"></i>&lt;85%<i style="background:#ef4444"></i>&gt;85% · ⚡ PoE watts · moving dashes = data direction</div>
<input id="tt" placeholder="Untitled diagram — click to name it">
<svg id="cv" style="flex:1;min-height:0;width:100%"></svg>
<div id="bar"><button id="sg" class="pr">✨ Get AI suggestions</button><span class="hint">Reviews load, power, storage and specs, then lets you accept changes</span></div>
<div id="code" hidden>
<div style="flex:1;display:flex;flex-direction:column;gap:6px">
<div style="display:flex;gap:6px"><input id="ai" style="flex:1" placeholder="✨ e.g. 16 cameras 4MP H.265+ 30fps 30 days 8 port switch 32TB"><button id="gen" class="pr">Generate</button></div>
<textarea id="ct" spellcheck="false" placeholder="Camera 1 [icon: ip camera, ip: 10.0.0.5] > PoE Switch: Cat6&#10;PoE Switch > NVR > Server"></textarea>
</div>
<div><button id="ap">Apply</button><p class="hint" style="width:170px">A &gt; B &gt; C<br>A &gt; B: label<br>A [icon: nvr, ip: 1.2.3.4]<br># comment</p></div>
</div>
</div>
<aside class="r" id="pp"></aside>
</main>
<div id="md" hidden><div class="card"><h3 style="margin:0 0 6px">✨ AI suggestions</h3><div id="mb"></div><div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px"><button id="mc">Close</button><button id="ma" class="pr">Accept selected &amp; apply</button></div></div></div>
<script src="https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js"></script>
<script>
const DIAGRAM_ID=${scriptJSON(diagramId)};
const WM=${watermark ? 'true' : 'false'};
const WM_TEXT=${scriptJSON(wmText)};

// ── Icon SVGs for toolbar buttons ──────────────────────────────────────


// ── Symbol library (90+ icons, grouped by category) ─────────────────────
const LIB=[["CCTV","📹","IP Camera"],["CCTV","🎥","PTZ Camera"],["CCTV","🔭","ANPR Camera"],["Recording","💽","NVR"],["Recording","🖥️","VMS Server"],
["Network","🔀","PoE Switch"],["Network","🔁","L3 Switch"],["Network","📡","Router"],["Security","🛡️","Firewall"],["Security","🔐","VPN Gateway"],
["Wireless","📶","Access Point"],["Compute","🗄️","Server"],["Compute","💻","Workstation"],["Storage","📦","NAS"],["Storage","🧱","SAN"],
["Cloud","☁️","Internet"],["Cloud","🟠","AWS"],["Cloud","🔷","Azure"],["Power","🔋","UPS"],["Power","🔌","PDU"],
["Fiber","🧵","ODF / Patch Panel"],["Flow","▭","Process"],["Flow","◇","Decision"],["Flow","🛢️","Database"],["Flow","📝","Note"]];
[["Shapes","⬤ Circle|▲ Triangle|⭐ Star|⬡ Hexagon|◆ Diamond Shape|➕ Plus|➡️ Arrow|💬 Speech Bubble|🔲 Frame|❤️ Heart|🅣 Text Label"],["People","👤 User|👥 Team|🧑\\u200d💼 Manager|🧑\\u200d💻 Developer|🛒 Customer|🧑\\u200d🔧 Technician|👮 Guard|🤖 Bot|🧠 AI Model"],["Dev","🌐 Web Browser|📱 Mobile App|🔗 API|📬 Queue|⚡ Cache|⚖️ Load Balancer|🐳 Container|☸️ Kubernetes|🧩 Microservice|🪝 Webhook|🔒 Auth|🗂️ Repository|⏱️ Scheduler|📊 Analytics|🧪 Test|🚀 Deploy"],["Business","💰 Payment|🛍️ Shop|🏢 Company|🏠 Home|🏦 Bank|📅 Calendar|📄 Document|📁 Folder|✉️ Email|📞 Phone|🎯 Goal|💡 Idea|📈 Growth|🧾 Invoice|⚙️ Process Gear"],["IoT","📟 Sensor|🚁 Drone|🚗 Vehicle|🏭 Factory|🔊 Speaker|🎙️ Microphone|🖨️ Printer|📺 Display|🚪 Door Access|🔔 Alarm|🌡️ Temperature|🧯 Fire Safety"],["Status","✅ Done|❌ Error|⚠️ Warning|🚩 Milestone|▶️ Start|⏹️ End|🔄 Loop|⏳ Wait|🔑 Key|❓ Question"]].forEach(([c,s])=>s.split('|').forEach(t=>{const i=t.indexOf(' ');LIB.push([c,t.slice(0,i),t.slice(i+1)])}));
const nk=e=>String(e||'').replace(/\\uFE0F/g,''),ICONS={},CL='<path d="M7 18a4 4 0 010-8 5 5 0 019.5-1A4.5 4.5 0 0117 18z"/>',US='<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',LK='<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>',FD='<path d="M3 6h7l2 2h9v11H3z"/>',ML='<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 8l9 6 9-6"/>',DB='<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',SV='<rect x="4" y="3" width="16" height="7" rx="1"/><rect x="4" y="14" width="16" height="7" rx="1"/><path d="M8 6.5h.01M8 17.5h.01"/>',SW='<rect x="2" y="9" width="20" height="7" rx="1.5"/><path d="M6 12.5h.01M9 12.5h.01M12 12.5h.01M15 12.5h.01M18 12.5h.01',LN='<path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3A4 4 0 0011 18.7l1-1"/>',DC='<path d="M12 4l9 16H3z"/>',DM='<path d="M12 3l9 9-9 9-9-9z"/>';
Object.entries({'📹':'<rect x="3" y="8" width="13" height="8" rx="2"/><path d="M16 11l5-3v8l-5-3"/>','🎥':'<circle cx="12" cy="10" r="5"/><circle cx="12" cy="10" r="1.5"/><path d="M12 15v4M8 20h8"/>','🔭':'<rect x="2" y="8" width="14" height="7" rx="1"/><path d="M16 10l6-2v7l-6-2M5 18h6M6 11h4"/>','💽':'<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="8" cy="12" r="2"/><path d="M14 10h4M14 14h4"/>','🖥':SV,'🗄':SV,'💻':'<rect x="5" y="5" width="14" height="10" rx="1"/><path d="M2 19h20"/>','🔀':SW+'M12 9V5M9 5h6"/>','🔁':SW+'M6 9V6l3 3M18 16v3l-3-3"/>','📡':'<rect x="3" y="12" width="18" height="7" rx="2"/><path d="M7 15.5h.01M11 15.5h.01M8 8a6 6 0 018 0M10 10a3 3 0 014 0"/>','🛡':'<path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z"/>','🔐':LK,'🔒':LK,'📶':'<path d="M3 9a13 13 0 0118 0M6 12.5a8.5 8.5 0 0112 0M9 16a4 4 0 016 0"/><circle cx="12" cy="19" r="1"/>','📦':'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h2"/>','🧱':DB,'🛢':DB,'☁':CL,'🟠':CL,'🔷':CL,'🔋':'<rect x="2" y="8" width="18" height="9" rx="2"/><path d="M22 11v3M11 10l-2 3h4l-2 3"/>','🔌':'<path d="M9 3v5M15 3v5M6 8h12v4a6 6 0 01-12 0zM12 18v3"/>','🧵':'<rect x="3" y="6" width="18" height="12" rx="1"/><circle cx="7.5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="16.5" cy="12" r="1.5"/>','▭':'<rect x="3" y="6" width="18" height="12" rx="2"/>','◇':DM,'◆':DM,'📝':'<path d="M5 3h10l4 4v14H5zM15 3v4h4M8 12h8M8 16h6"/>','⬤':'<circle cx="12" cy="12" r="8"/>','▲':DC,'⭐':'<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>','⬡':'<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/>','➕':'<path d="M12 5v14M5 12h14"/>','➡':'<path d="M4 12h15M13 6l6 6-6 6"/>','💬':'<path d="M4 5h16v11H9l-5 4z"/>','🔲':'<rect x="4" y="4" width="16" height="16" rx="2" stroke-dasharray="3 3"/>','❤':'<path d="M12 20s-8-5-8-11a4.5 4.5 0 018-2.5A4.5 4.5 0 0120 9c0 6-8 11-8 11z"/>','🅣':'<path d="M6 6h12M12 6v13"/>','👤':US,'👥':'<circle cx="9" cy="8" r="3.5"/><circle cx="17" cy="9" r="2.5"/><path d="M2 20c0-3.5 3-5 7-5s7 1.5 7 5M17 14c3 0 5 1.5 5 4"/>','🤖':'<rect x="4" y="8" width="16" height="11" rx="3"/><path d="M12 8V4M9 13h.01M15 13h.01M9 16h6"/>','🧠':'<path d="M9 4a3 3 0 00-3 3 3 3 0 00-2 5 3 3 0 002 5 3 3 0 006 0V4a3 3 0 00-3 0zM15 4a3 3 0 013 3 3 3 0 012 5 3 3 0 01-2 5 3 3 0 01-3 2"/>','🌐':'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>','📱':'<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>','🔗':LN,'🪝':LN,'📬':ML,'✉':ML,'⚡':'<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>','⚖':'<path d="M12 4v16M6 20h12M5 8h14M5 8l-3 7h6zM19 8l-3 7h6z"/>','🐳':'<rect x="3" y="10" width="4" height="4"/><rect x="8" y="10" width="4" height="4"/><rect x="13" y="10" width="4" height="4"/><rect x="8" y="5" width="4" height="4"/><path d="M2 16c2 5 14 5 18-3"/>','☸':'<circle cx="12" cy="12" r="3"/><path d="M12 3v6M12 15v6M4 7.5l5 3M15 13.5l5 3M4 16.5l5-3M15 10.5l5-3"/>','🧩':'<path d="M10 4a2 2 0 114 0v2h4v4h-2a2 2 0 100 4h2v4h-4v-2a2 2 0 10-4 0v2H6v-4h2a2 2 0 100-4H6V6h4z"/>','🗂':FD,'📁':FD,'⏱':'<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M10 3h4"/>','📊':'<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>','🧪':'<path d="M9 3h6M10 3v6l-5 9a2 2 0 002 3h10a2 2 0 002-3l-5-9V3"/>','🚀':'<path d="M12 3c4 2 6 6 5 11l-3 3h-4l-3-3c-1-5 1-9 5-11zM9 17l-3 4M15 17l3 4"/><circle cx="12" cy="10" r="1.5"/>','💰':'<circle cx="12" cy="12" r="9"/><path d="M14.5 9a3 3 0 00-5 1c0 3 5 1.5 5 4.5a3 3 0 01-5 1M12 6v12"/>','🛍':'<path d="M5 8h14l-1 12H6zM9 8a3 3 0 016 0"/>','🏢':'<rect x="5" y="3" width="14" height="18"/><path d="M9 7h.01M15 7h.01M9 11h.01M15 11h.01M9 15h.01M15 15h.01M11 21v-3h2v3"/>','🏠':'<path d="M3 11l9-8 9 8M5 10v10h14V10"/>','🏦':'<path d="M3 10l9-6 9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18"/>','📅':'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>','📄':'<path d="M6 3h8l4 4v14H6zM14 3v4h4M9 13h6M9 17h6"/>','📞':'<path d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z"/>','🎯':'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>','💡':'<path d="M9 18h6M10 21h4M12 3a6 6 0 00-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0012 3z"/>','📈':'<path d="M3 17l6-6 4 4 8-9M15 6h6v6"/>','🧾':'<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/>','⚙':'<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>','📟':'<rect x="4" y="6" width="16" height="12" rx="2"/><path d="M8 14l2-3 2 2 3-4"/>','🚁':'<circle cx="12" cy="13" r="2.5"/><path d="M6 8h5M13 8h5M8 8l3 3M16 8l-3 3"/>','🚗':'<path d="M4 15l2-6h12l2 6v4H4zM4 15h16"/><circle cx="8" cy="17" r="1"/><circle cx="16" cy="17" r="1"/>','🏭':'<path d="M3 21V10l6 4v-4l6 4V6h3v15z"/>','🔊':'<path d="M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 010 6"/>','🎙':'<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/>','🖨':'<path d="M7 9V3h10v6M5 9h14a2 2 0 012 2v6h-4v4H7v-4H3v-6a2 2 0 012-2zM7 14h10"/>','📺':'<rect x="3" y="5" width="18" height="12" rx="2"/><path d="M8 21h8"/>','🚪':'<path d="M6 21V4h12v17M4 21h16M14 12h.01"/>','🔔':'<path d="M6 17V11a6 6 0 0112 0v6l2 2H4zM10 21h4"/>','🌡':'<path d="M10 14V5a2 2 0 014 0v9a4 4 0 11-4 0z"/>','🧯':'<path d="M9 8h6v13H9zM12 8V5h4M16 5l3 2"/>','✅':'<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>','❌':'<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>','⚠':'<path d="M12 3l10 18H2zM12 10v5M12 18h.01"/>','🚩':'<path d="M5 21V4M5 4h13l-3 4 3 4H5"/>','▶':'<path d="M7 4l13 8-13 8z"/>','⏹':'<rect x="5" y="5" width="14" height="14" rx="2"/>','🔄':'<path d="M4 12a8 8 0 0114-5l2 2M20 4v5h-5M20 12a8 8 0 01-14 5l-2-2M4 20v-5h5"/>','⏳':'<path d="M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9"/>','🔑':'<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>','❓':'<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 114 2c-1 .8-1.5 1.2-1.5 2.5M12 17h.01"/>'}).forEach(([k,v])=>ICONS[nk(k)]=v);
['🧑\\u200d💼','🧑\\u200d💻','🧑\\u200d🔧','👮','🛒'].forEach(k=>ICONS[k]=US);
const ico=(e,s=22)=>ICONS[nk(e)]?'<svg width="'+s+'" height="'+s+'" viewBox="0 0 24 24" fill="none" stroke="#6755f6" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+ICONS[nk(e)]+'</svg>':e;

// ── State ────────────────────────────────────────────────────────────────
const W=120,H=64,P={t:[60,0,0,-1],r:[120,32,1,0],b:[60,64,0,1],l:[0,32,-1,0]};
let S={name:'',nodes:[],edges:[]},V={x:0,y:0,k:1},sel=null,undo=[],redo=[],drag=null,conn=null,seq=1;
let saveTimer=null,saveState='loading';
const $=id=>document.getElementById(id),cv=$('cv');
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const snap=()=>JSON.stringify({name:S.name,nodes:S.nodes,edges:S.edges});
function commit(){undo.push(snap());if(undo.length>100)undo.shift();redo=[]}
function uid(p){return p+(seq++)}

// ── Server save/load ─────────────────────────────────────────────────────
function setSave(s){saveState=s;const b=$('sb');b.textContent=s==='ok'?'✓ Saved':s==='save'?'Saving…':s==='error'?'⚠ Save error':'Loading…';b.className='save-badge '+s}
function serverSave(){
  setSave('save');
  fetch('/api/diagrams/'+DIAGRAM_ID,{
    method:'PUT',credentials:'include',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({title:S.name,data:{nodes:S.nodes,edges:S.edges}})
  }).then(r=>{if(r.ok)setSave('ok');else setSave('error')}).catch(()=>setSave('error'));
}
function debouncedSave(){clearTimeout(saveTimer);saveTimer=setTimeout(serverSave,800)}
function serverLoad(){
  fetch('/api/diagrams/'+DIAGRAM_ID,{credentials:'include'})
  .then(r=>{if(!r.ok)throw new Error('Load failed');return r.json()})
  .then(d=>{
    if(d.data){S={name:d.title||'',nodes:d.data.nodes||[],edges:d.data.edges||[]}}
    else if(d.title){S={name:d.title,nodes:[],edges:[]}}
    seq=Date.now()%1e6;
    setSave('ok');
    lib();draw();setTimeout(fit,50);
  })
  .catch(()=>{setSave('error')});
}

function addNode(i,x,y){commit();const n={id:uid('n'),icon:LIB[i][1],label:LIB[i][2],kind:LIB[i][0],x:Math.round(x/20)*20,y:Math.round(y/20)*20,ip:'',model:'',notes:''};S.nodes.push(n);sel={t:'n',id:n.id};draw();debouncedSave()}
function pt(n,p){const q=P[p];return[n.x+q[0],n.y+q[1]]}
function C(x){return x?{nd:'#fff',tx:'#1b1f27',bd:'#8b93a3',ln:'#4f46e5',bg:'#fff'}:{nd:'var(--nd)',tx:'var(--tx)',bd:'var(--bd)',ln:'var(--ac)',bg:'var(--bg)'}}

// ── Render ───────────────────────────────────────────────────────────────
function body(x){const c=C(x);let o='';
for(const e of S.edges){const a=S.nodes.find(n=>n.id==e.s),b=S.nodes.find(n=>n.id==e.t);if(!a||!b)continue;
const A=pt(a,e.sp),B=pt(b,e.tp),d=P[e.sp],f=P[e.tp],a2=[A[0]+d[2]*24,A[1]+d[3]*24],b2=[B[0]+f[2]*24,B[1]+f[3]*24];
const m=d[2]?[a2[0],b2[1]]:[b2[0],a2[1]];const pts=[A,a2,m,b2,B].map(p=>p.join(',')).join(' ');
const fo=FLOW&&CI.em[e.id],on=!x&&sel&&sel.t=='e'&&sel.id==e.id,col=fo&&fo.col?fo.col:(e.color||c.ln);
o+='<g data-e="'+e.id+'"><polyline points="'+pts+'" fill="none" stroke="transparent" stroke-width="12"/><polyline points="'+pts+'" fill="none" stroke="'+col+'" stroke-width="'+(on?3.5:fo?3:2)+'"'+(fo?' stroke-dasharray="8 6" class="'+(x?'':'fl'+(fo.rev?' rv':''))+'"':'')+'/>';
const lb=[e.label,e.cable,e.bw,fo&&fo.txt].filter(Boolean).join(' · ');if(lb)o+='<text x="'+m[0]+'" y="'+(m[1]-6)+'" text-anchor="middle" font-size="11" fill="'+c.tx+'">'+esc(lb)+'</text>';o+='</g>'}
for(const n of S.nodes){const on=!x&&sel&&sel.t=='n'&&sel.id==n.id;
o+='<g data-n="'+n.id+'" transform="translate('+n.x+','+n.y+')"><rect width="'+W+'" height="'+H+'" rx="'+(n.shape=='pill'?32:n.shape=='sharp'?2:10)+'" fill="'+(n.fill||c.nd)+'" stroke="'+(on?'#4f46e5':c.bd)+'" stroke-width="'+(on?2.5:1.5)+'"/>';
if(ICONS[nk(n.icon)]){o+='<svg x="46" y="6" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#6755f6" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+ICONS[nk(n.icon)]+'</svg>'}else{o+='<text x="60" y="30" text-anchor="middle" font-size="22">'+esc(n.icon)+'</text>'}
o+='<text x="60" y="53" text-anchor="middle" font-size="11" fill="'+c.tx+'">'+esc(n.label)+'</text>';
if(n.ip)o+='<text x="60" y="'+(H+13)+'" text-anchor="middle" font-size="10" fill="#8b93a3">'+esc(n.ip)+'</text>';
var bg=CI.badge[n.id];if(bg)o+='<text x="60" y="'+(H+(n.ip?26:13))+'" text-anchor="middle" font-size="10" font-weight="600" fill="'+(bg.bad?'#ef4444':'#6755f6')+'">'+esc(bg.t)+'</text>';
if(!x)for(var k in P)o+='<circle class="p" data-n="'+n.id+'" data-p="'+k+'" cx="'+P[k][0]+'" cy="'+P[k][1]+'" r="7" fill="#4f46e5" opacity=".6" style="cursor:crosshair"/>';
o+='</g>'}return o}

let CI={em:{},badge:{},info:{},sum:{n:0,m:0,w:0}},FLOW=true;
const CF={'H.264':1,'H.264+':.6,'H.265':.5,'H.265+':.3,MJPEG:4},A=(a,v)=>{a.v=v;return a};
const isCam=n=>n.kind=='CCTV',isRec=n=>n.kind=='Recording'||n.icon=='🗄️',wDef=n=>n.icon=='🎥'?25:n.icon=='🔭'?12:8;
const camMbps=n=>n.bitrate?+n.bitrate:(+(n.mp||4))*((+(n.fps||15))/15)*(CF[n.codec||'H.265']||1);
const linkMbps=s=>{const m=String(s||'').match(/([\\d.]+)\\s*([GMgm])/);return m?(+m[1])*(m[2].toLowerCase()=='g'?1000:1):1000};

// ── Engineering calculators ────────────────────────────────────────────────
function calc(){
  const N=S.nodes,adj={},em={},poe={},ing={},cnt={},by=id=>N.find(n=>n.id==id),cams=N.filter(isCam);
  let tm=0,tw=0;
  N.forEach(n=>adj[n.id]=[]);
  S.edges.forEach(e=>{if(adj[e.s]&&adj[e.t]){adj[e.s].push([e.t,e]);adj[e.t].push([e.s,e])}});
  cams.forEach(c=>{
    const m=camMbps(c),w=+(c.watts??wDef(c))||0;tm+=m;tw+=w;
    // The start node is marked visited (null) so the path walk below terminates.
    const prev={[c.id]:null},q=[c.id];let rec=null;
    while(q.length){const u=q.shift();if(u!=c.id&&isRec(by(u))){rec=u;break}adj[u].forEach(([v,e])=>{if(!(v in prev)){prev[v]=[u,e];q.push(v)}})}
    const f=adj[c.id][0];if(f){const sw=by(f[0]);if(sw&&sw.kind=='Network'){poe[sw.id]=(poe[sw.id]||0)+w;(em[f[1].id]=em[f[1].id]||{mbps:0,w:0}).w+=w}}
    if(rec){cnt[rec]=(cnt[rec]||0)+1;ing[rec]=(ing[rec]||0)+m;let v=rec;while(prev[v]){const[u,e]=prev[v],o=em[e.id]=em[e.id]||{mbps:0,w:0};o.mbps+=m;o.rev=e.s!=u;v=u}}
  });
  S.edges.forEach(e=>{const o=em[e.id];if(!o)return;const u=o.mbps/linkMbps(e.bw);o.col=u>.85?'#ef4444':u>.6?'#f59e0b':'#10b981';o.txt=(o.mbps?o.mbps.toFixed(1)+' Mbps '+Math.round(u*100)+'%':'')+(o.w?' ⚡'+o.w+'W':'')});
  const badge={},info={};
  N.forEach(n=>{
    if(isCam(n)){const m=camMbps(n);badge[n.id]={t:m.toFixed(1)+' Mbps · '+(+(n.watts??wDef(n)))+'W'};info[n.id]=m.toFixed(2)+' Mbps = '+(m*10.8).toFixed(1)+' GB/day'}
    else if(n.kind=='Network'){const b=+(n.poe??(n.icon=='🔀'?120:0));if(b){const l=poe[n.id]||0;badge[n.id]={t:'⚡ '+l+'/'+b+' W',bad:l>b};info[n.id]=l>b?'⚠ PoE over budget by '+(l-b)+' W':'PoE load '+l+'/'+b+' W'}}
    else if(isRec(n)&&ing[n.id]!=null){const tb=+(n.tb||8),d=+(n.days||30),mb=ing[n.id],per=mb*0.0108,have=tb/per;badge[n.id]={t:mb.toFixed(0)+' Mbps · '+have.toFixed(0)+'d',bad:have<d};info[n.id]='Ingest '+mb.toFixed(1)+' Mbps. Needs '+(per*d).toFixed(1)+' TB for '+d+'d; '+tb+' TB lasts '+have.toFixed(1)+' days'+(have<d?' ⚠':'')}
  });
  return{em,badge,info,ing,cnt,poe,sum:{n:cams.length,m:tm,w:tw}}
}

function spec(st,mb,ai){
  const need=Math.max(4,Math.ceil(st*.06+mb*.03+ai*.5+2));
  const c=[4,8,12,16,24,32,48,64].find(x=>x>=need)||64;
  const ram=[8,16,32,64,128,256].find(x=>x>=4+st*.1+ai*.5)||256;
  const gpu=ai?Math.ceil(ai/20):0;
  const nic=mb*1.3>1000?'10GbE':'1GbE';
  return{c,ram,gpu,nic,t:c+' cores / '+ram+' GB RAM'+(gpu?' / '+gpu+'× GPU (T4/RTX A2000 class)':'')+' / '+nic+' NIC / SSD for OS+DB'}
}

const G={cloud:['☁','🟠','🔷'],net:['🛡','📡','🔐'], ups:['🔋','🔌'], sto:['📦','🧱']};
const inG=(n,g)=>G[g].includes(nk(n.icon));

function cloudSz(n,sp){
  const k=nk(n.icon),c=sp.c;
  if(k=='🟠')return 'AWS '+(sp.gpu?'g4dn.xlarge (GPU)':'c6i.'+(c<=4?'xlarge':c<=8?'2xlarge':c<=16?'4xlarge':c<=32?'8xlarge':'16xlarge'))+' + EBS/S3 storage';
  if(k=='🔷')return 'Azure Standard_D'+c+'s_v5'+(sp.gpu?' + NC4as_T4_v3 GPU':'')+' + Blob storage';
  return sp.c+' vCPU / '+sp.ram+' GB RAM'+(sp.gpu?' + GPU':'')+' + object storage'
}

function more(){
  const I=CI.info,N=S.nodes,tm=CI.sum.m,tw=CI.sum.w,rc=N.filter(isRec).length;
  N.forEach(n=>{
    const es=S.edges.filter(e=>e.s==n.id||e.t==n.id);
    const pk=Math.max(0,...es.map(e=>{const o=CI.em[e.id];return o?o.mbps/linkMbps(e.bw)*100:0}));
    let t=I[n.id]||'';
    if(isRec(n)&&CI.ing[n.id]!=null){const ai=+(n.ai||0);t+=' | Analytics decode '+ai*2+' Mbps | Server: '+spec(CI.cnt[n.id],CI.ing[n.id]+ai*2,ai).t}
    else if(inG(n,'cloud')&&tm)t='If all streams go to cloud: uplink ≥ '+Math.ceil(tm*1.2)+' Mbps, '+(tm*.0108*30).toFixed(1)+' TB/month, '+cloudSz(n,spec(CI.sum.n,tm,0));
    else if(inG(n,'net')&&tm)t='Needs ≥ '+Math.ceil(tm*1.5)+' Mbps routed/VPN throughput';
    else if(inG(n,'ups')){const l=tw+rc*350;t='Load ≈ '+l+' W → ≥ '+Math.ceil(l*1.3/.9/100)*100+' VA UPS (30 min)'}
    else if(inG(n,'sto')&&tm)t='Ingest '+(tm*.0108).toFixed(2)+' TB/day → '+(+(n.tb||8)/(tm*.0108)).toFixed(0)+' days on '+(n.tb||8)+' TB';
    if(es.length&&!isCam(n)&&!isRec(n))t+=(t?' · ':'')+'ports in use '+es.length+(pk?' · peak link '+Math.round(pk)+'%':'');
    if(t)I[n.id]=t
  })
}

function suggest(){
  const L=[],N=S.nodes,tm=CI.sum.m,by=id=>N.find(n=>n.id==id),tier=(a,v)=>a.find(x=>x>=v)||a[a.length-1];
  N.forEach(n=>{
    if(isCam(n)&&['H.264','MJPEG'].includes(n.codec||'H.265')){const m=camMbps(n);L.push({t:n.label+': switch '+n.codec+' → H.265+ to cut bitrate from '+m.toFixed(1)+' to ~'+(m*CF['H.265+']/CF[n.codec]).toFixed(1)+' Mbps',ap:()=>{n.codec='H.265+'}})}
    if(n.kind=='Network'){const l=CI.poe[n.id]||0,es=S.edges.filter(e=>e.s==n.id||e.t==n.id).length;if(l||+(n.poe||0)){const bud=tier([60,120,240,370,740],Math.ceil(l*1.25)),pc=tier([8,16,24,48],Math.ceil(es*1.2)),out=n.loc=='Outdoor',hi=l/Math.max(1,es)>25,txt=pc+'-port '+(hi?'802.3bt PoE++':'802.3at PoE+')+' managed switch, '+bud+' W PoE budget, '+(tm>600?'10G SFP+':'1G SFP')+' uplink'+(out?', IP67 industrial, -40~75 °C, 6 kV surge, pole/wall mount, fiber uplink':', indoor rack/desktop, fanless if possible');L.push({t:n.label+' ('+(n.loc||'Indoor')+'): '+txt,ap:()=>{n.model=txt;n.poe=String(bud);n.ports=String(pc)}})}}
    if(isRec(n)&&CI.ing[n.id]!=null){const mb=CI.ing[n.id],ai=+(n.ai||0),sp=spec(CI.cnt[n.id],mb+ai*2,ai),d=+(n.days||30),need=Math.ceil(mb*.0108*d*1.25),txt=sp.t+'; storage '+need+' TB usable ('+(Math.ceil(need/16)+1)+'× 16 TB HDD, RAID5/6, +25% headroom)';L.push({t:n.label+': '+txt,ap:()=>{n.model=txt;n.tb=String(need)}})}
    if(inG(n,'cloud')&&tm){const c=cloudSz(n,spec(CI.sum.n,tm,0));L.push({t:n.label+': '+c+'; uplink ≥ '+Math.ceil(tm*1.2)+' Mbps',ap:()=>{n.model=c}})}
    if(inG(n,'net')&&tm){const th=Math.ceil(tm*1.5);L.push({t:n.label+': choose ≥ '+th+' Mbps throughput (VPN/IPS on)',ap:()=>{n.model='≥ '+th+' Mbps throughput'}})}
    if(inG(n,'ups')){const l=CI.sum.w+N.filter(isRec).length*350,va=Math.ceil(l*1.3/.9/100)*100;L.push({t:n.label+': ≥ '+va+' VA online UPS for '+l+' W (30 min)',ap:()=>{n.model=va+' VA online UPS'}})}
  });
  S.edges.forEach(e=>{const o=CI.em[e.id];if(o&&o.mbps){const u=o.mbps/linkMbps(e.bw);if(u>.6){const nb=tier([1000,2500,10000,25000],o.mbps/.6),lab=nb>=1000?nb/1000+' Gbps':nb+' Mbps',a=by(e.s),b=by(e.t);L.push({t:'Link '+(a?a.label:'?')+' ↔ '+(b?b.label:'?')+': '+Math.round(u*100)+'% loaded ('+o.mbps.toFixed(0)+' Mbps) → upgrade to '+lab+(nb>=10000?' fiber':''),ap:()=>{e.bw=lab;if(nb>=10000)e.cable='Fiber SM'}})}}});
  return L
}

function draw(){
  CI=calc();more();
  const T=$('tt');if(T&&document.activeElement!==T)T.value=S.name||'';
  const g='<defs><pattern id="gp" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="var(--gr)"/></pattern></defs><rect x="-1e5" y="-1e5" width="2e5" height="2e5" fill="url(#gp)" data-bg="1"/>';
  cv.innerHTML=g+'<g transform="translate('+V.x+','+V.y+') scale('+V.k+')">'+body(false)+(conn?'<line x1="'+conn.x1+'" y1="'+conn.y1+'" x2="'+conn.x2+'" y2="'+conn.y2+'" stroke="#4f46e5" stroke-width="2" stroke-dasharray="5" pointer-events="none"/>':'')+'</g>';
  panel();debouncedSave()
}

// ── Pointer events ───────────────────────────────────────────────────────
function w(ev){const r=cv.getBoundingClientRect();return[(ev.clientX-r.left-V.x)/V.k,(ev.clientY-r.top-V.y)/V.k]}
cv.addEventListener('pointerover',e=>{const g=e.target.closest('[data-n]');cv.querySelectorAll('.p').forEach(p=>p.setAttribute('opacity',g&&p.dataset.n==g.dataset.n||conn?'.9':'0'))});
cv.addEventListener('pointerdown',e=>{cv.setPointerCapture(e.pointerId);const t=e.target,[x,y]=w(e);
  if(t.classList.contains('p')){const n=S.nodes.find(n=>n.id==t.dataset.n),a=pt(n,t.dataset.p);conn={n:n.id,p:t.dataset.p,x1:a[0],y1:a[1],x2:x,y2:y};return}
  const ng=t.closest('[data-n]'),eg=t.closest('[data-e]');
  if(ng){const n=S.nodes.find(n=>n.id==ng.dataset.n);sel={t:'n',id:n.id};drag={m:'n',n,dx:x-n.x,dy:y-n.y,moved:false};draw()}
  else if(eg){sel={t:'e',id:eg.dataset.e};draw()}
  else{sel=null;drag={m:'p',sx:e.clientX-V.x,sy:e.clientY-V.y};draw()}
});
cv.addEventListener('pointermove',e=>{const[x,y]=w(e);
  if(conn){conn.x2=x;conn.y2=y;draw();return}
  if(!drag)return;
  if(drag.m=='p'){V.x=e.clientX-drag.sx;V.y=e.clientY-drag.sy;draw()}
  else{if(!drag.moved){commit();drag.moved=true}drag.n.x=Math.round((x-drag.dx)/20)*20;drag.n.y=Math.round((y-drag.dy)/20)*20;draw()}
});
cv.addEventListener('pointerup',e=>{if(conn){const el=nearPort(w(e),conn.n);
  if(el){commit();const id=uid('e');S.edges.push({id,s:conn.n,sp:conn.p,t:el.n,tp:el.p,cable:'Cat6',bw:'1 Gbps',color:'',label:'',len:''});sel={t:'e',id}}
  conn=null;draw()}drag=null});
cv.addEventListener('wheel',e=>{e.preventDefault();const r=cv.getBoundingClientRect(),mx=e.clientX-r.left,my=e.clientY-r.top,k=Math.min(3,Math.max(.2,V.k*(e.deltaY<0?1.1:.9)));
  V.x=mx-(mx-V.x)*k/V.k;V.y=my-(my-V.y)*k/V.k;V.k=k;draw()},{passive:false});
cv.addEventListener('dragover',e=>e.preventDefault());
cv.addEventListener('drop',e=>{e.preventDefault();const i=+e.dataTransfer.getData('text');if(!isNaN(i)){const[x,y]=w(e);addNode(i,x-60,y-32)}});

function lib(){const q=$('q').value.toLowerCase();let o='',c='';LIB.forEach((d,i)=>{if(q&&!(d[2]+d[0]).toLowerCase().includes(q))return;if(d[0]!=c){c=d[0];o+='<h4>'+c+'</h4>'}o+='<div class="it" draggable="true" data-i="'+i+'"><span>'+ico(d[1])+'</span>'+d[2]+'</div>'});$('lib').innerHTML=o;
  $('lib').querySelectorAll('.it').forEach(el=>{el.ondragstart=e=>e.dataTransfer.setData('text',el.dataset.i);el.onclick=()=>{const r=cv.getBoundingClientRect();addNode(+el.dataset.i,(r.width/2-V.x)/V.k-60+Math.random()*80,(r.height/2-V.y)/V.k-32+Math.random()*80)}})}
$('q').oninput=lib;

// ── Properties panel ─────────────────────────────────────────────────────
function fld(l,k,o,t){return'<label>'+l+'</label>'+(t=='s'?'<select data-k="'+k+'">'+o.map(v=>'<option '+(o.v==v?'selected':'')+'>'+v+'</option>')+'</select>':'<input data-k="'+k+'" value="'+esc(o)+'" '+(t=='c'?'type="color"':'')+'>')}
function extra(n){let o='';if(isCam(n))o=fld('Resolution (MP)','mp',A(['1','2','4','5','8','12'],String(n.mp||'4')),'s')+fld('FPS','fps',n.fps||'15')+fld('Codec','codec',A(Object.keys(CF),n.codec||'H.265'),'s')+fld('Bitrate override (Mbps)','bitrate',n.bitrate||'')+fld('Power (W)','watts',n.watts??wDef(n));
  else if(isRec(n))o=fld('Storage (TB)','tb',n.tb||'8')+fld('Retention (days)','days',n.days||'30')+fld('AI analytics streams','ai',n.ai||'0');
  else if(inG(n,'sto'))o=fld('Capacity (TB)','tb',n.tb||'8');
  else if(n.kind=='Network')o=fld('Location','loc',A(['Indoor','Outdoor'],n.loc||'Indoor'),'s')+fld('PoE budget (W)','poe',n.poe??(n.icon=='🔀'?'120':'0'));
  const t=CI.info[n.id];return o+(t?'<p class="hint">'+esc(t)+'</p>':'')}
function panel(){const p=$('pp'),a=document.activeElement;if(a&&p.contains(a))return;let o,it;
  if(sel&&sel.t=='n'){it=S.nodes.find(n=>n.id==sel.id);o='<h4>Device</h4>'+fld('Icon (any emoji)','icon',it.icon)+fld('Name','label',it.label)+fld('Fill color','fill',it.fill||'#ffffff','c')+fld('Shape','shape',A(['round','pill','sharp'],it.shape||'round'),'s')+fld('IP address','ip',it.ip)+fld('Make / Model','model',it.model)+extra(it)+'<label>Notes</label><textarea data-k="notes" rows="3">'+esc(it.notes)+'</textarea><p><button id="dup">Duplicate</button> <button id="del">Delete</button></p>'}
  else if(sel&&sel.t=='e'){it=S.edges.find(e=>e.id==sel.id);const ct=['Cat5e','Cat6','Cat6a','Fiber SM','Fiber MM','Coax','Power','Wireless'];ct.v=it.cable;
    o='<h4>Connection</h4>'+fld('Label','label',it.label)+fld('Cable type','cable',ct,'s')+fld('Bandwidth','bw',it.bw)+fld('Length (m)','len',it.len)+fld('Color','color',it.color||'#4f46e5','c')+'<p><button id="del">Delete</button></p>'}
  else{p.innerHTML='<h4>System summary</h4><p class="hint">'+CI.sum.n+' cameras · '+CI.sum.m.toFixed(1)+' Mbps · '+(CI.sum.m*10.8).toFixed(0)+' GB/day · '+CI.sum.w+' W PoE<br>'+Object.values(CI.info).filter(t=>/⚠|lasts/.test(t)).join('<br>')+'</p><h4>Properties</h4><p class="hint">Drag or click a device to add it. Hover a device and drag from a dot to connect. Scroll to zoom, drag empty space to pan. Del removes selection; Ctrl+Z / Ctrl+Y undo/redo. Changes autosave to server.</p>'+(WM?'<p class="hint" style="margin-top:8px;color:#f59e0b">⚠ Watermark active — upgrade to remove.</p>':'');return}
  p.innerHTML=o;p.querySelectorAll('[data-k]').forEach(i=>{i.onfocus=()=>commit();i.oninput=()=>{it[i.dataset.k]=i.value;CI=calc();more();cv.querySelector('g').innerHTML=body(false);debouncedSave()}});
  const d=$('del');if(d)d.onclick=del;const u=$('dup');if(u)u.onclick=()=>{commit();const n={...it,id:uid('n'),x:it.x+40,y:it.y+40};S.nodes.push(n);sel={t:'n',id:n.id};draw()}}
function del(){if(!sel)return;commit();if(sel.t=='n'){S.nodes=S.nodes.filter(n=>n.id!=sel.id);S.edges=S.edges.filter(e=>e.s!=sel.id&&e.t!=sel.id)}else S.edges=S.edges.filter(e=>e.id!=sel.id);sel=null;draw()}
function doUndo(){if(!undo.length)return;redo.push(snap());const s=JSON.parse(undo.pop());S={name:s.name,nodes:s.nodes,edges:s.edges};sel=null;draw()}
function doRedo(){if(!redo.length)return;undo.push(snap());const s=JSON.parse(redo.pop());S={name:s.name,nodes:s.nodes,edges:s.edges};sel=null;draw()}
$('un').onclick=doUndo;$('re').onclick=doRedo;
addEventListener('keydown',e=>{if(/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))return;
  if(e.key=='Delete'||e.key=='Backspace')del();
  else if((e.ctrlKey||e.metaKey)&&e.key=='z'){e.preventDefault();doUndo()}
  else if((e.ctrlKey||e.metaKey)&&e.key=='y'){e.preventDefault();doRedo()}
  else if((e.ctrlKey||e.metaKey)&&e.key=='d'&&sel&&sel.t=='n'){e.preventDefault();commit();const it=S.nodes.find(n=>n.id==sel.id);if(it){S.nodes.push({...it,id:uid('n'),x:it.x+40,y:it.y+40});draw()}}
  else if((e.ctrlKey||e.metaKey)&&e.key=='c'&&sel&&sel.t=='n'){e.preventDefault();const it=S.nodes.find(n=>n.id==sel.id);if(it)window._cb=JSON.stringify(it)}
  else if((e.ctrlKey||e.metaKey)&&e.key=='v'&&window._cb){e.preventDefault();commit();const n={...JSON.parse(window._cb),id:uid('n')};n.x+=40;n.y+=40;S.nodes.push(n);sel={t:'n',id:n.id};draw()}
});

function fit(){if(!S.nodes.length){V={x:0,y:0,k:1};draw();return}const r=cv.getBoundingClientRect(),xs=S.nodes.map(n=>n.x),ys=S.nodes.map(n=>n.y),x0=Math.min(...xs),y0=Math.min(...ys),x1=Math.max(...xs)+W,y1=Math.max(...ys)+H+20;
  const k=Math.min(2,Math.max(.2,Math.min(r.width/(x1-x0+80),r.height/(y1-y0+80))));V={k,x:(r.width-(x1-x0)*k)/2-x0*k,y:(r.height-(y1-y0)*k)/2-y0*k};draw()}
$('fit').onclick=fit;
function dl(name,blob){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click()}

// ── Export functions (watermark in PNG/PDF if WM is true) ──────────────────
function svgStr(){
  const xs=S.nodes.map(n=>n.x),ys=S.nodes.map(n=>n.y);
  const x0=Math.min(0,...xs)-40,y0=Math.min(0,...ys)-70;
  const x1=Math.max(...xs,0)+W+40,y1=Math.max(...ys,0)+H+60;
  let wmStr='';
  ${watermark ? `if(WM){wmStr='<g opacity="0.06" transform="rotate(-25 '+(x1-x0)/2+' '+(y1-y0)/2+')">';for(let wx=x0;wx<x1;wx+=200){for(let wy=y0;wy<y1;wy+=120){wmStr+='<text x="'+wx+'" y="'+wy+'" font-size="18" font-weight="600" fill="#6755f6">'+WM_TEXT+'</text>'}}wmStr+='</g>'}` : ''}
  return'<svg xmlns="http://www.w3.org/2000/svg" width="'+(x1-x0)+'" height="'+(y1-y0)+'" viewBox="'+x0+' '+y0+' '+(x1-x0)+' '+(y1-y0)+'" font-family="system-ui,sans-serif"><rect x="'+x0+'" y="'+y0+'" width="'+(x1-x0)+'" height="'+(y1-y0)+'" fill="#fff"/><text x="'+(x0+20)+'" y="'+(y0+34)+'" font-size="20" font-weight="700" fill="#1b1f27">'+esc(S.name||'')+'</text>'+body(true)+wmStr+'</svg>'
}
$('ex1').onclick=()=>dl('diagram.json',new Blob([JSON.stringify({schemaVersion:1,pages:[{id:DIAGRAM_ID||'page-1',name:'Page 1',...S}]},null,2)],{type:'application/json'}));
$('ex2').onclick=()=>dl('diagram.svg',new Blob([svgStr()],{type:'image/svg+xml'}));
$('ex3').onclick=()=>{const s=svgStr(),im=new Image();im.onload=()=>{const c=document.createElement('canvas');c.width=im.width*2;c.height=im.height*2;const x=c.getContext('2d');x.scale(2,2);x.drawImage(im,0,0);c.toBlob(b=>dl('diagram.png',b))};im.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(s)};
function png(cb,sc){const im=new Image();im.onload=()=>{const c=document.createElement('canvas');c.width=im.width*sc;c.height=im.height*sc;const x=c.getContext('2d');x.scale(sc,sc);x.drawImage(im,0,0);cb(c)};im.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svgStr())}
$('ex4').onclick=()=>png(c=>{const J=window.jspdf&&window.jspdf.jsPDF;if(!J)return alert('PDF library failed to load');const w=c.width/2,h=c.height/2,p=new J({orientation:w>h?'l':'p',unit:'px',format:[w,h]});p.addImage(c.toDataURL('image/png'),'PNG',0,0,w,h);p.save('diagram.pdf')},2);
$('imp').onclick=()=>$('fi').click();
$('fi').onchange=e=>{const f=e.target.files[0];if(!f)return;f.text().then(t=>{try{const j=JSON.parse(t),p=j.pages?j.pages[0]:j;commit();S={name:p.name||j.name||'',nodes:p.nodes||[],edges:p.edges||[]};sel=null;fit()}catch(x){alert('Invalid file')}})};
$('clr').onclick=()=>{if(confirm('Clear the canvas?')){commit();S.nodes=[];S.edges=[];sel=null;draw()}};
$('th').onclick=()=>{const r=document.documentElement,d=r.dataset.theme?r.dataset.theme=='dark':matchMedia('(prefers-color-scheme:dark)').matches;r.dataset.theme=d?'light':'dark'};

function nearPort(q,ex){let b=null,d=60;for(const n of S.nodes){if(n.id==ex)continue;for(const k in P){const a=pt(n,k),m=Math.hypot(a[0]-q[0],a[1]-q[1]);if(m<d){d=m;b={n:n.id,p:k}}}}return b}
function layout(){const L={},N=S.nodes.length;S.nodes.forEach(n=>L[n.id]=0);for(let i=0;i<N;i++)S.edges.forEach(e=>{if(L[e.s]<N&&L[e.t]<L[e.s]+1)L[e.t]=L[e.s]+1});const c={};S.nodes.forEach(n=>{const l=Math.min(L[n.id],N);c[l]=c[l]||0;n.x=l*220;n.y=c[l]++*120});S.edges.forEach(e=>{e.sp='r';e.tp='l'})}
function iconIdx(s){s=(s||'').toLowerCase();let i=LIB.findIndex(d=>d[2].toLowerCase()==s);if(i<0)i=LIB.findIndex(d=>s&&(d[2].toLowerCase().includes(s)||s.includes(d[2].toLowerCase().split(' ')[0])));return i<0?21:i}
function parseDSL(t){const N=[],E=[],M={};const get=(name,a)=>{let n=M[name];if(!n){const i=iconIdx(a.icon||a.type||name);n=M[name]={id:uid('n'),icon:LIB[i][1],label:name,kind:LIB[i][0],x:0,y:0,ip:'',model:'',notes:''};N.push(n)}if(a.ip)n.ip=a.ip;['mp','fps','codec','bitrate','watts','tb','days','poe'].forEach(k=>{if(a[k])n[k]=a[k]});if(a.model)n.model=a.model;if(a.icon||a.type){const i=iconIdx(a.icon||a.type);n.icon=LIB[i][1];n.kind=LIB[i][0]}return n};
  t.split('\\n').forEach(l=>{l=l.trim();if(!l||l[0]=='#')return;let prev=null;l.split('>').forEach(sg=>{const m=sg.match(/^\\s*([^\\[:]+?)\\s*(?:\\[(.*?)\\])?\\s*(?::\\s*(.*))?$/);if(!m)return;const a={};(m[2]||'').split(',').forEach(p=>{const q=p.split(':');if(q[1])a[q[0].trim().toLowerCase()]=q.slice(1).join(':').trim()});const n=get(m[1].trim(),a);if(prev)E.push({id:uid('e'),s:prev.id,sp:'r',t:n.id,tp:'l',cable:'',bw:/bps/i.test(m[3]||'')?m[3]:'',color:'',label:/bps/i.test(m[3]||'')?'':m[3]||'',len:''});prev=n})});return{nodes:N,edges:E}}
function toDSL(){return S.nodes.map(n=>n.label+' [icon: '+(LIB.find(d=>d[1]==n.icon)||[0,0,'Process'])[2].toLowerCase()+['ip','mp','fps','codec','bitrate','watts','tb','days','poe'].filter(k=>n[k]).map(k=>', '+k+': '+n[k]).join('')+']').concat(S.edges.map(e=>{const a=S.nodes.find(n=>n.id==e.s),b=S.nodes.find(n=>n.id==e.t);return a&&b?a.label+' > '+b.label+(e.label||e.bw?': '+(e.bw||e.label):''):''}).filter(Boolean)).join('\\n')}

const zz=f=>{const r=cv.getBoundingClientRect(),k=Math.min(3,Math.max(.2,V.k*f)),mx=r.width/2,my=r.height/2;V.x=mx-(mx-V.x)*k/V.k;V.y=my-(my-V.y)*k/V.k;V.k=k;draw()};
$('zi').onclick=()=>zz(1.2);$('zo').onclick=()=>zz(1/1.2);
$('tt').oninput=e=>{S.name=e.target.value;debouncedSave()};
$('sg').onclick=()=>{CI=calc();more();const L=suggest();$('mb').innerHTML=L.length?'<p class="hint">'+esc(S.name||'Untitled')+' · '+CI.sum.n+' cameras · '+CI.sum.m.toFixed(1)+' Mbps · '+CI.sum.w+' W PoE</p>'+L.map((x,i)=>'<label style="display:flex;gap:8px;margin:9px 0;color:var(--tx);font-size:13px"><input type="checkbox" checked data-i="'+i+'" style="width:auto">'+esc(x.t)+'</label>').join(''):'<p class="hint">Nothing to improve yet. Add cameras, a switch and a recorder (or use ✨ AI) first.</p>';$('md').hidden=false;$('md').L=L};
$('mc').onclick=()=>$('md').hidden=true;
$('ma').onclick=()=>{const L=$('md').L||[],ck=[...$('mb').querySelectorAll('input:checked')].map(i=>+i.dataset.i);if(ck.length){commit();ck.forEach(i=>L[i].ap())}$('md').hidden=true;draw()};
$('fw').onclick=()=>{FLOW=!FLOW;$('fw').textContent='Flow: '+(FLOW?'on':'off');draw()};
$('aib').onclick=()=>{$('code').hidden=false;$('ct').value=toDSL();$('ai').focus()};
$('gen').onclick=()=>{$('ct').value=aiGen($('ai').value);$('ap').onclick()};
$('lay').onclick=()=>{commit();layout();fit()};
$('cd').onclick=()=>{const c=$('code');c.hidden=!c.hidden;if(!c.hidden)$('ct').value=toDSL();setTimeout(fit,30)};
$('ap').onclick=()=>{const r=parseDSL($('ct').value);commit();S.nodes=r.nodes;S.edges=r.edges;layout();sel=null;fit()};

// ── AI generator ──────────────────────────────────────────────────────────
function aiGen(p){p=p.toLowerCase();const g=(re,d)=>{const m=p.match(re);return m?+m[1]:d};const n=Math.min(64,g(/(\\d+)\\s*(?:ip\\s*)?(?:cam|ptz)/,4)),mp=g(/(\\d+)\\s*mp/,4),fps=g(/(\\d+)\\s*fps/,15),days=g(/(\\d+)\\s*days?/,30),tb=g(/(\\d+)\\s*tb/,16),pt=g(/(\\d+)\\s*-?\\s*port/,8),cd=/265\\s*\\+/.test(p)?'H.265+':/264/.test(p)?'H.264':'H.265',sw=Math.ceil(n/pt),b=pt<=8?120:pt<=16?230:370,L=[];
  for(let s=1;s<=sw;s++)L.push('PoE Switch '+s+' [icon: poe switch, poe: '+b+']');
  for(let i=1;i<=n;i++)L.push('Camera '+i+' [icon: ip camera, mp: '+mp+', fps: '+fps+', codec: '+cd+'] > PoE Switch '+Math.ceil(i/pt));
  const nv='NVR [icon: nvr, tb: '+tb+', days: '+days+']';if(sw>1){L.push('Core Switch [icon: l3 switch]');for(let s=1;s<=sw;s++)L.push('PoE Switch '+s+' > Core Switch: 1 Gbps');L.push('Core Switch > '+nv+': 10 Gbps')}else L.push('PoE Switch 1 > '+nv+': 1 Gbps');return L.join('\\n')}

// ── Init ──────────────────────────────────────────────────────────────────
serverLoad();
</script>
</body></html>`;
}

module.exports = { diagramEditorHTML };

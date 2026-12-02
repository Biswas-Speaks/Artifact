'use strict';
/**
 * server/services/status-pages.js
 * Animated, self-contained pages for sites that cannot be shown: not found,
 * not published yet, offline (plan ended), archived, under review, removed.
 * Pure HTML + inline SVG/CSS: no scripts, works with strict CSPs, light and
 * dark mode, phone-sized screens, and honours prefers-reduced-motion.
 */
const C = require('../config');
const { esc } = require('./html');

/* Each illustration is a 220×160 viewBox; classes animate via the shared CSS. */
const ART = {
  'not-found': `
    <circle cx="110" cy="82" r="34" class="planet"/>
    <ellipse cx="110" cy="82" rx="62" ry="16" class="ring" />
    <circle cx="48" cy="82" r="5" class="moon orbit"/>
    <g class="scan"><circle cx="150" cy="44" r="18" class="lens"/><path d="M163 57 L182 76" class="handle"/></g>
    <circle cx="30" cy="30" r="2" class="star s1"/><circle cx="190" cy="120" r="2.5" class="star s2"/><circle cx="60" cy="135" r="1.8" class="star s3"/>`,
  unpublished: `
    <path d="M24 120 C70 120 80 70 120 70 S180 40 200 30" class="trail"/>
    <g class="float"><path d="M92 92 L150 64 L116 108 L110 92 Z" class="plane"/><path d="M110 92 L150 64 L104 98 Z" class="plane-fold"/></g>
    <rect x="36" y="124" width="148" height="8" rx="4" class="runway"/>
    <circle cx="190" cy="26" r="3" class="star s1"/><circle cx="40" cy="40" r="2" class="star s2"/>`,
  offline: `
    <g class="float"><path d="M62 104 a26 26 0 0 1 6-51 a34 34 0 0 1 64-6 a24 24 0 0 1 26 46 Z" class="cloud"/></g>
    <path d="M78 122 L142 46" class="slash"/>
    <g class="plug"><rect x="96" y="124" width="28" height="18" rx="4" class="socket"/><path d="M104 124 v-8 M116 124 v-8" class="pins"/></g>
    <circle cx="110" cy="112" r="3" class="spark s1"/><circle cx="122" cy="108" r="2" class="spark s2"/>`,
  archived: `
    <g class="float"><rect x="58" y="70" width="104" height="66" rx="8" class="box"/>
    <rect x="50" y="52" width="120" height="24" rx="6" class="lid"/>
    <rect x="94" y="88" width="32" height="10" rx="5" class="slot"/></g>
    <circle cx="44" cy="44" r="2" class="dust s1"/><circle cx="176" cy="40" r="2.5" class="dust s2"/><circle cx="160" cy="24" r="1.6" class="dust s3"/>`,
  review: `
    <g class="flip"><path d="M80 30 H140 M80 130 H140" class="frame"/>
    <path d="M86 32 C86 64 134 64 134 80 C134 96 86 96 86 128 H134 C134 96 86 96 86 80 C86 64 134 64 134 32 Z" class="glass"/>
    <path d="M96 118 H124 L110 100 Z" class="sand"/></g>
    <circle cx="110" cy="84" r="2" class="drip"/>`,
  removed: `
    <g class="float"><path d="M110 28 L160 46 V84 C160 112 138 130 110 140 C82 130 60 112 60 84 V46 Z" class="shield"/>
    <path d="M94 70 L126 102 M126 70 L94 102" class="cross"/></g>`,
};

const CSS = `
:root{--bg:#f6f7fb;--card:#ffffff;--fg:#151a2d;--muted:#5d6580;--line:#e3e6ef;--accent:#6755f6;--accent2:#e84fb0;--warm:#f59e0b}
@media (prefers-color-scheme:dark){:root{--bg:#0a0c14;--card:#121626;--fg:#eef0f8;--muted:#97a0b8;--line:#242a3d}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;background:
  radial-gradient(60% 50% at 50% 0%,color-mix(in srgb,var(--accent) 14%,transparent),transparent),var(--bg);
  color:var(--fg);font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;text-align:center;padding:24px}
main{width:100%;max-width:440px;animation:rise .7s cubic-bezier(.2,.8,.2,1) both}
svg{width:min(240px,70vw);height:auto;overflow:visible;margin-bottom:8px}
h1{font-size:clamp(22px,5.5vw,28px);line-height:1.2;margin:4px 0 10px;letter-spacing:-.01em}
p{color:var(--muted);margin:0 auto 6px;max-width:36ch}
.name{display:inline-block;margin-bottom:6px;padding:3px 10px;border:1px solid var(--line);border-radius:99px;font-size:12px;color:var(--muted);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.actions{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin-top:22px}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:10px 18px;border-radius:12px;font-weight:600;font-size:14px;text-decoration:none;border:1px solid var(--line);color:var(--fg);background:var(--card)}
.btn.primary{background:var(--accent);border-color:var(--accent);color:#fff}
.btn:focus-visible{outline:3px solid color-mix(in srgb,var(--accent) 45%,transparent);outline-offset:2px}
footer{margin-top:34px;font-size:12px;color:var(--muted)}footer a{color:inherit}
/* illustration parts */
.planet{fill:color-mix(in srgb,var(--accent) 22%,var(--card));stroke:var(--accent);stroke-width:3}
.ring{fill:none;stroke:var(--accent2);stroke-width:3;stroke-dasharray:6 8;animation:dash 6s linear infinite}
.moon{fill:var(--warm)}.orbit{transform-origin:110px 82px;animation:orbit 5s linear infinite}
.lens{fill:color-mix(in srgb,var(--card) 70%,transparent);stroke:var(--fg);stroke-width:4}.handle{stroke:var(--fg);stroke-width:6;stroke-linecap:round}
.scan{animation:scan 4s ease-in-out infinite;transform-origin:150px 44px}
.star,.dust,.spark{fill:var(--accent2);animation:twinkle 2.4s ease-in-out infinite}.s2{animation-delay:-.8s}.s3{animation-delay:-1.6s}
.dust{fill:var(--muted)}.spark{fill:var(--warm)}
.trail{fill:none;stroke:var(--line);stroke-width:3;stroke-dasharray:4 8;animation:dash 3s linear infinite}
.plane{fill:var(--accent)}.plane-fold{fill:color-mix(in srgb,var(--accent) 60%,#000)}
.runway{fill:color-mix(in srgb,var(--line) 70%,transparent)}
.float{animation:float 3.2s ease-in-out infinite}
.cloud{fill:color-mix(in srgb,var(--muted) 22%,var(--card));stroke:var(--muted);stroke-width:3}
.slash{stroke:var(--accent2);stroke-width:6;stroke-linecap:round;stroke-dasharray:110;animation:draw 1.2s .3s both}
.socket{fill:var(--card);stroke:var(--fg);stroke-width:3}.pins{stroke:var(--fg);stroke-width:4;stroke-linecap:round}
.plug{animation:jiggle 2.8s ease-in-out infinite;transform-origin:110px 133px}
.box{fill:color-mix(in srgb,var(--warm) 18%,var(--card));stroke:var(--warm);stroke-width:3}
.lid{fill:color-mix(in srgb,var(--warm) 30%,var(--card));stroke:var(--warm);stroke-width:3;transform-origin:60px 64px;animation:lid 3.2s ease-in-out infinite}
.slot{fill:var(--warm);opacity:.6}
.frame{stroke:var(--fg);stroke-width:6;stroke-linecap:round}.glass{fill:color-mix(in srgb,var(--accent) 10%,transparent);stroke:var(--accent);stroke-width:3}
.sand{fill:var(--warm)}.flip{transform-origin:110px 80px;animation:flip 4s ease-in-out infinite}
.drip{fill:var(--warm);animation:drip 1.2s linear infinite}
.shield{fill:color-mix(in srgb,#ef4444 12%,var(--card));stroke:#ef4444;stroke-width:3}.cross{stroke:#ef4444;stroke-width:7;stroke-linecap:round}
@keyframes rise{from{opacity:0;transform:translateY(12px)}}
@keyframes float{50%{transform:translateY(-6px)}}
@keyframes orbit{to{transform:rotate(360deg)}}
@keyframes dash{to{stroke-dashoffset:-56}}
@keyframes scan{0%,100%{transform:translate(0,0) rotate(0)}35%{transform:translate(-70px,8px) rotate(-8deg)}70%{transform:translate(-20px,48px) rotate(6deg)}}
@keyframes twinkle{0%,100%{opacity:.25}50%{opacity:1}}
@keyframes draw{from{stroke-dashoffset:110}}
@keyframes jiggle{0%,80%,100%{transform:rotate(0)}85%{transform:rotate(-6deg)}90%{transform:rotate(5deg)}95%{transform:rotate(-3deg)}}
@keyframes lid{0%,60%,100%{transform:rotate(0)}75%{transform:rotate(-12deg) translateY(-4px)}}
@keyframes flip{0%,40%{transform:rotate(0)}50%,90%{transform:rotate(180deg)}100%{transform:rotate(360deg)}}
@keyframes drip{from{transform:translateY(-6px);opacity:1}to{transform:translateY(16px);opacity:0}}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important}}`;

/**
 * @param {object} o
 * @param {keyof ART} o.kind
 * @param {string} o.title       heading
 * @param {string} o.message     one or two sentences (plain text)
 * @param {string} [o.name]      site/artifact name chip
 * @param {{href:string,label:string,primary?:boolean}[]} [o.actions]
 */
function statusPage({ kind, title, message, name, actions = [] }) {
  const art = ART[kind] || ART['not-found'];
  const site = C.SITE_URL;
  const buttons = actions.map(a => `<a class="btn${a.primary ? ' primary' : ''}" href="${esc(a.href)}">${esc(a.label)}</a>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<meta name="color-scheme" content="light dark"><title>${esc(title)}</title><style>${CSS}</style></head>
<body><main>
<svg viewBox="0 0 220 160" role="img" aria-label="${esc(title)}" fill="none">${art}</svg>
${name ? `<div class="name">${esc(name)}</div>` : ''}
<h1>${esc(title)}</h1><p>${esc(message)}</p>
${buttons ? `<div class="actions">${buttons}</div>` : ''}
<footer>Made with <a href="${esc(site)}">Biswa Artifacts</a></footer>
</main></body></html>`;
}

/** Ready-made pages for artifact and notebook sites. */
const PAGES = {
  notFound: () => statusPage({
    kind: 'not-found', title: 'Nothing here yet',
    message: 'No site lives at this address. It might be free for you to claim.',
    actions: [{ href: C.SITE_URL, label: 'Build your own site', primary: true }],
  }),
  notPublished: name => statusPage({
    kind: 'unpublished', name, title: 'This site isn’t published yet',
    message: 'It exists, but its owner hasn’t put it online. Check back soon.',
    actions: [{ href: `${C.SITE_URL}/artifacts`, label: 'Owner? Publish it in Studio', primary: true }],
  }),
  offline: name => statusPage({
    kind: 'offline', name, title: 'This site is offline',
    message: 'The owner’s plan has ended, so the site was taken offline. Nothing was deleted; it returns as soon as the plan is renewed.',
    actions: [{ href: `${C.SITE_URL}/billing`, label: 'Owner? Renew to restore', primary: true }],
  }),
  archived: name => statusPage({
    kind: 'archived', name, title: 'This site has been archived',
    message: 'It was archived after the owner’s plan ended. The owner can renew or contact support to restore it.',
    actions: [{ href: `${C.SITE_URL}/pricing`, label: 'Owner? Renew to restore', primary: true }],
  }),
  review: name => statusPage({
    kind: 'review', name, title: 'Under review',
    message: 'This page is being checked and will be available shortly.',
  }),
  removed: () => statusPage({
    kind: 'removed', title: 'This page has been removed',
    message: 'It was found to violate our content guidelines.',
  }),
};

module.exports = { statusPage, PAGES, KINDS: Object.keys(ART) };

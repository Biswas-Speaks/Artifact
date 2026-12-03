import { useState, type ReactNode } from 'react';
import { BookOpen, Check, ChevronDown, Copy, ShieldAlert } from 'lucide-react';

/**
 * In-page guide on the Secrets page: how a published HTML/CSS/JS project uses a
 * stored key (through the Secret Proxy), and how to declare non-secret settings
 * ("environment variables") in script.js, style.css and HTML.
 */

const OPEN_KEY = 'biswa-secrets-guide-open';

function CodeBlock({ code, label }: { code: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
  };
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-background">
      <div className="flex items-center justify-between border-b border-border px-3 py-1.5">
        <span className="font-mono text-[11px] text-muted-foreground">{label}</span>
        <button type="button" onClick={copy} className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-secondary hover:text-foreground" aria-label={`Copy ${label}`}>
          {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-foreground"><code>{code}</code></pre>
    </div>
  );
}

function Part({ id, title, children, defaultOpen = false }: { id: string; title: string; children: ReactNode; defaultOpen?: boolean }) {
  return (
    <details id={id} open={defaultOpen} className="group rounded-xl border border-border bg-card">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 text-sm font-semibold text-foreground">
        {title}
        <ChevronDown size={16} className="shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-3 border-t border-border p-4 text-sm leading-relaxed text-muted-foreground">{children}</div>
    </details>
  );
}

const C = (s: string) => <code className="rounded bg-secondary px-1 font-mono text-[0.85em] text-foreground">{s}</code>;

const WEATHER_HTML = `<!-- index.html -->
<p>Pune right now: <strong id="temp">loading…</strong></p>`;

const WEATHER_JS = `// script.js — runs on every page of the project
async function loadWeather() {
  // "weather" is the proxy name. The server adds your key; the browser never sees it.
  const res = await fetch("/__proxy/weather/weather?q=Pune&units=metric");
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    document.querySelector("#temp").textContent = "unavailable (" + (err.code || res.status) + ")";
    return;
  }
  const data = await res.json();
  document.querySelector("#temp").textContent = Math.round(data.main.temp) + " °C";
}
loadWeather();`;

const OPENAI_JS = `// script.js — POST through a proxy named "openai"
// Proxy settings: base URL https://api.openai.com/v1,
// header  Authorization: Bearer {{secret}},  methods: POST
async function ask(question) {
  const res = await fetch("/__proxy/openai/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      messages: [{ role: "user", content: question }],
    }),
  });
  const data = await res.json();
  return data.choices?.[0]?.message?.content ?? "";
}`;

const ENV_JS = `// script.js — put this at the very top
// Your project's "environment variables": one place for settings.
// Everything here is PUBLIC (visitors can read it). Never put a key here.
const ENV = Object.freeze({
  API: "/__proxy/weather",   // a Secret Proxy, not a key
  CITY: "Pune",
  UNITS: "metric",
  SHOW_BANNER: true,
});

// use it anywhere below
fetch(\`\${ENV.API}/weather?q=\${encodeURIComponent(ENV.CITY)}&units=\${ENV.UNITS}\`);
if (ENV.SHOW_BANNER) document.body.classList.add("has-banner");`;

const ENV_CSS = `/* style.css — design variables (CSS custom properties) */
:root {
  --brand: #6d28d9;
  --text: #111827;
  --radius: 12px;
}
@media (prefers-color-scheme: dark) {
  :root { --text: #f3f4f6; }
}
.button { background: var(--brand); border-radius: var(--radius); }
.card   { color: var(--text); }`;

const ENV_CSS_JS = `// read or change a CSS variable from script.js
const brand = getComputedStyle(document.documentElement).getPropertyValue("--brand").trim();
document.documentElement.style.setProperty("--brand", "#0ea5e9");`;

const ENV_HTML = `<!-- index.html — a different value per page -->
<main id="app" data-city="Mumbai" data-units="metric"> … </main>`;

const ENV_HTML_JS = `// script.js — read the page's values, fall back to ENV
const app = document.querySelector("#app");
const city = app?.dataset.city ?? ENV.CITY;     // "Mumbai" on this page
const units = app?.dataset.units ?? ENV.UNITS;`;

export function SecretsGuide() {
  const [open, setOpen] = useState(() => {
    try { return localStorage.getItem(OPEN_KEY) !== '0'; } catch { return true; }
  });
  const toggle = () => setOpen(o => {
    try { localStorage.setItem(OPEN_KEY, o ? '0' : '1'); } catch { /* private mode */ }
    return !o;
  });

  return (
    <section className="mt-10 rounded-2xl border border-accent/30 bg-accent/5" aria-labelledby="secrets-guide-title">
      <button type="button" onClick={toggle} aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 p-4 text-left sm:p-5">
        <span className="flex items-center gap-2">
          <BookOpen size={18} className="shrink-0 text-accent" />
          <span id="secrets-guide-title" className="font-display text-base font-semibold text-foreground sm:text-lg">
            How to use secrets and variables in your HTML, CSS and JS
          </span>
        </span>
        <ChevronDown size={18} className={`shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="space-y-3 px-4 pb-5 sm:px-5">
          <div className="flex gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-foreground">
            <ShieldAlert size={18} className="mt-0.5 shrink-0 text-amber-600" />
            <div className="space-y-1">
              <p className="font-semibold">The one rule: never put a key in HTML, CSS or JS.</p>
              <p className="text-muted-foreground">
                Every visitor downloads your pages, {C('style.css')} and {C('script.js')}, so anything written there is public
                (view source shows it). That's why there is no {C('process.env')} in a published page. Keys stay here, encrypted,
                and your page reaches them only through a <strong>Secret Proxy</strong>: the server adds the key on its way to the API.
              </p>
            </div>
          </div>

          <Part id="guide-steps" title="1. Use a secret in 4 steps (Secret Proxy)" defaultOpen>
            <ol className="list-decimal space-y-2 pl-5">
              <li><strong className="text-foreground">Save the key here.</strong> Click <em>Add secret</em>, e.g. name {C('OPENWEATHER_KEY')}, paste the key. Once saved it's encrypted (AES-256-GCM).</li>
              <li><strong className="text-foreground">Create a proxy in your project.</strong> Open the project in the editor → <em>Secrets</em> button (key icon, top bar) → <em>Add a proxy</em>:
                <ul className="mt-1 list-disc space-y-0.5 pl-5">
                  <li>Name: {C('weather')} (becomes {C('/__proxy/weather/')})</li>
                  <li>API base URL: {C('https://api.openweathermap.org/data/2.5')}</li>
                  <li>Secret: {C('OPENWEATHER_KEY')}</li>
                  <li>Key goes in: query parameter {C('appid')} (or a header such as {C('Authorization: Bearer {{secret}}')})</li>
                </ul>
              </li>
              <li><strong className="text-foreground">Call it from your JavaScript</strong> with a relative URL. No key anywhere in the code:</li>
            </ol>
            <CodeBlock label="index.html" code={WEATHER_HTML} />
            <CodeBlock label="script.js" code={WEATHER_JS} />
            <ol start={4} className="list-decimal space-y-2 pl-5">
              <li><strong className="text-foreground">Publish and open your site</strong> ({C('https://<name>.biswa.io')}). The proxy answers on your published site only (password-protected sites after unlocking).
                The editor preview can't reach it, so use the proxy's <em>Test</em> button while building.</li>
            </ol>
          </Part>

          <Part id="guide-post" title="2. Example: POST to an AI API with a Bearer header">
            <p>Same steps, with the key sent in a header. Allow the {C('POST')} method on the proxy.</p>
            <CodeBlock label="script.js" code={OPENAI_JS} />
            <p>Presets for Bearer, {C('X-API-Key')}, {C('?key=')}, OpenAI, Gemini and OpenWeather are in the editor's Secret Proxy panel.</p>
          </Part>

          <Part id="guide-env" title="3. Declare “environment variables” (settings that are not secret)">
            <p>
              For settings like a city, a feature switch, colours or the proxy path, keep the values in one place so you change them once.
              These are public, which is fine for anything that isn't a key.
            </p>
            <p className="font-semibold text-foreground">In JavaScript: one {C('ENV')} object at the top of script.js</p>
            <CodeBlock label="script.js" code={ENV_JS} />
            <p className="font-semibold text-foreground">In CSS: custom properties on {C(':root')}</p>
            <CodeBlock label="style.css" code={ENV_CSS} />
            <CodeBlock label="script.js" code={ENV_CSS_JS} />
            <p className="font-semibold text-foreground">In HTML: a value for one page, with data attributes</p>
            <CodeBlock label="index.html" code={ENV_HTML} />
            <CodeBlock label="script.js" code={ENV_HTML_JS} />
          </Part>

          <Part id="guide-rules" title="4. Where does each thing go?">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[28rem] text-left text-xs">
                <thead className="text-foreground"><tr><th className="py-1.5 pr-3">What</th><th className="py-1.5 pr-3">Where</th><th className="py-1.5">Visible to visitors?</th></tr></thead>
                <tbody className="divide-y divide-border">
                  <tr><td className="py-1.5 pr-3">API key, token, password</td><td className="py-1.5 pr-3">This page (Secrets) + a Secret Proxy</td><td className="py-1.5 text-emerald-600">No</td></tr>
                  <tr><td className="py-1.5 pr-3">Proxy path, city, flags, limits</td><td className="py-1.5 pr-3">{C('ENV')} in script.js</td><td className="py-1.5">Yes</td></tr>
                  <tr><td className="py-1.5 pr-3">Colours, spacing, fonts</td><td className="py-1.5 pr-3">{C(':root')} variables in style.css</td><td className="py-1.5">Yes</td></tr>
                  <tr><td className="py-1.5 pr-3">A value for one page only</td><td className="py-1.5 pr-3">{C('data-*')} attribute in that page's HTML</td><td className="py-1.5">Yes</td></tr>
                </tbody>
              </table>
            </div>
          </Part>

          <Part id="guide-faq" title="5. Questions and errors">
            <ul className="list-disc space-y-1.5 pl-5">
              <li><strong className="text-foreground">Can my JavaScript read a secret's value?</strong> No, by design. If it could, every visitor could too.</li>
              <li><strong className="text-foreground">Does it work in the editor preview?</strong> No: publish first, or use the proxy's <em>Test</em> button.</li>
              <li><strong className="text-foreground">Can another website use my proxy?</strong> No. Only your own site can, plus any https sites you list under “Other websites allowed to call it”.</li>
              <li><strong className="text-foreground">Errors</strong> come back as JSON {C('{ error, code }')}: {C('NO_SECRET')} (the secret was deleted),
                {' '}{C('RATE_MINUTE')} / {C('RATE_DAY')} (limit reached), {C('ORIGIN')} (called from another site), {C('UPSTREAM')} / {C('TIMEOUT')} (the API failed).</li>
              <li><strong className="text-foreground">Changing a key</strong>: edit the secret here. Proxies use the new value at once, with no code changes.</li>
              <li><strong className="text-foreground">Building with an AI assistant?</strong> Ask it to call {C('/__proxy/<name>/…')}. It can list your proxies, but it can never see or create keys.</li>
            </ul>
          </Part>
        </div>
      )}
    </section>
  );
}

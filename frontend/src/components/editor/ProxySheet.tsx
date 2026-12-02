import { useCallback, useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Check, ChevronDown, Copy, KeyRound, Loader2, Pencil, Play, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface Proxy {
  id: string; name: string; upstream: string; secret_id: string | null; secret_name: string | null;
  inject_type: 'header' | 'query'; inject_name: string; inject_template: string; methods: string[];
  per_minute: number; per_day: number; allowed_origins: string[]; enabled: boolean;
  calls_today: number; calls_7d: number; errors_7d: number; blocked_7d: number;
}
interface ListResponse { proxies: Proxy[]; site: string | null; published: boolean; limits: { routes: number; callsPerDay: number; used: number } }
interface Secret { id: string; name: string }
interface TestResult { ok: boolean; status?: number; ms?: number; body?: string; truncated?: boolean; redacted?: boolean; error?: string }

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const PRESETS = [
  { label: 'Bearer token', inject_type: 'header', inject_name: 'Authorization', inject_template: 'Bearer {{secret}}' },
  { label: 'X-API-Key header', inject_type: 'header', inject_name: 'X-API-Key', inject_template: '{{secret}}' },
  { label: 'Query ?key=', inject_type: 'query', inject_name: 'key', inject_template: '{{secret}}' },
  { label: 'OpenAI', inject_type: 'header', inject_name: 'Authorization', inject_template: 'Bearer {{secret}}', upstream: 'https://api.openai.com/v1', methods: ['POST'] },
  { label: 'Gemini', inject_type: 'header', inject_name: 'x-goog-api-key', inject_template: '{{secret}}', upstream: 'https://generativelanguage.googleapis.com/v1beta', methods: ['POST'] },
  { label: 'OpenWeather', inject_type: 'query', inject_name: 'appid', inject_template: '{{secret}}', upstream: 'https://api.openweathermap.org/data/2.5', methods: ['GET'] },
] as const;

const EMPTY = { name: '', upstream: '', secret_id: '', inject_type: 'header' as 'header' | 'query', inject_name: 'Authorization', inject_template: 'Bearer {{secret}}', methods: ['GET'], per_minute: 30, per_day: 200, allowed_origins: '', enabled: true };
type Form = typeof EMPTY;

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { credentials: 'include', headers: { 'Content-Type': 'application/json' }, ...init });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data as T;
}
const field = 'mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-base outline-none focus:border-accent focus:ring-2 focus:ring-accent/30 sm:text-sm';

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" onClick={() => void navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); })}
      className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs hover:bg-secondary" aria-label="Copy code">
      {done ? <Check size={12} /> : <Copy size={12} />} {done ? 'Copied' : 'Copy'}
    </button>
  );
}

const snippet = (p: Pick<Proxy, 'name' | 'methods'>) => p.methods.includes('GET') && p.methods.length === 1
  ? `const res = await fetch("/__proxy/${p.name}/path?city=Pune");\nconst data = await res.json();`
  : `const res = await fetch("/__proxy/${p.name}/path", {\n  method: "${p.methods.find(m => m !== 'GET') || 'GET'}",\n  headers: { "Content-Type": "application/json" },\n  body: JSON.stringify({ /* … */ }),\n});\nconst data = await res.json();`;

export function ProxySheet({ artifactId, onClose }: { artifactId: string; onClose: () => void }) {
  const [data, setData] = useState<ListResponse | null>(null);
  const [secrets, setSecrets] = useState<Secret[]>([]);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<{ id: string | null; form: Form } | null>(null);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState<{ id: string; method: string; path: string; body: string; result?: TestResult; running?: boolean } | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const [list, sec] = await Promise.all([
        call<ListResponse>(`/api/artifacts/${artifactId}/proxies`),
        call<{ secrets: Secret[] }>('/api/secrets'),
      ]);
      setData(list); setSecrets(sec.secrets);
      if (!list.proxies.length) setHelpOpen(true);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load'); }
  }, [artifactId]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !editing) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, editing]);

  const startNew = () => setEditing({ id: null, form: { ...EMPTY, per_day: Math.min(200, data?.limits.callsPerDay ?? 200), secret_id: secrets[0]?.id ?? '' } });
  const startEdit = (p: Proxy) => setEditing({ id: p.id, form: {
    name: p.name, upstream: p.upstream, secret_id: p.secret_id ?? '', inject_type: p.inject_type, inject_name: p.inject_name,
    inject_template: p.inject_template, methods: p.methods, per_minute: p.per_minute, per_day: p.per_day,
    allowed_origins: p.allowed_origins.join('\n'), enabled: p.enabled,
  } });
  const setF = <K extends keyof Form>(k: K, v: Form[K]) => setEditing(e => e && { ...e, form: { ...e.form, [k]: v } });

  const save = async () => {
    if (!editing) return;
    setBusy(true); setError('');
    const f = editing.form;
    const body = {
      ...f, secret_id: f.secret_id || null, per_minute: Number(f.per_minute), per_day: Number(f.per_day),
      allowed_origins: f.allowed_origins.split(/\s+/).map(s => s.trim()).filter(Boolean),
    };
    try {
      if (editing.id) await call(`/api/proxies/${editing.id}`, { method: 'PATCH', body: JSON.stringify(body) });
      else await call(`/api/artifacts/${artifactId}/proxies`, { method: 'POST', body: JSON.stringify(body) });
      setEditing(null); await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save'); }
    finally { setBusy(false); }
  };
  const remove = async (p: Proxy) => {
    if (!window.confirm(`Delete the "${p.name}" proxy? Code that calls /__proxy/${p.name}/ will stop working.`)) return;
    try { await call(`/api/proxies/${p.id}`, { method: 'DELETE' }); await load(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not delete'); }
  };
  const toggle = async (p: Proxy) => {
    try { await call(`/api/proxies/${p.id}`, { method: 'PATCH', body: JSON.stringify({ enabled: !p.enabled }) }); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not change'); }
  };
  const runTest = async () => {
    if (!testing) return;
    setTesting(t => t && { ...t, running: true, result: undefined });
    try {
      const result = await call<TestResult>(`/api/proxies/${testing.id}/test`, { method: 'POST', body: JSON.stringify({ method: testing.method, path: testing.path, body: testing.body || undefined }) });
      setTesting(t => t && { ...t, running: false, result });
    } catch (e) { setTesting(t => t && { ...t, running: false, result: { ok: false, error: e instanceof Error ? e.message : 'Failed' } }); }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50" onClick={onClose}>
      <aside role="dialog" aria-modal="true" aria-label="Secret Proxy" onClick={e => e.stopPropagation()}
        className="flex h-full w-full max-w-xl flex-col overflow-hidden border-l border-border bg-card shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-border p-5">
          <div>
            <h2 className="flex items-center gap-2 font-display text-xl font-semibold"><KeyRound size={18} className="text-accent" /> Secret Proxy</h2>
            <p className="mt-1 text-sm text-muted-foreground">Call APIs that need a key, without putting the key in your code.</p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="rounded p-1 text-muted-foreground hover:bg-secondary"><X size={18} /></button>
        </header>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          <section className="rounded-xl border border-accent/30 bg-accent/5">
            <button type="button" onClick={() => setHelpOpen(o => !o)} className="flex w-full items-center justify-between p-4 text-left text-sm font-semibold" aria-expanded={helpOpen}>
              <span className="flex items-center gap-2"><ShieldCheck size={16} className="text-accent" /> How it works</span>
              <ChevronDown size={16} className={`transition-transform ${helpOpen ? 'rotate-180' : ''}`} />
            </button>
            {helpOpen && (
              <div className="space-y-3 px-4 pb-4 text-sm text-muted-foreground">
                <ol className="list-decimal space-y-1.5 pl-5">
                  <li>Save the API key in <Link to="/secrets" className="text-accent hover:underline">Secrets</Link>. It's stored encrypted and never sent to browsers.</li>
                  <li>Add a proxy here: give it a name, the API's base URL, and say where the key goes (a header or the query string).</li>
                  <li>In your page's JavaScript, call <code className="rounded bg-secondary px-1">/__proxy/&lt;name&gt;/…</code> on your own site. We add the key and forward the call.</li>
                </ol>
                <pre className="overflow-x-auto rounded-lg bg-secondary p-3 text-xs text-foreground"><code>{snippet({ name: 'weather', methods: ['GET'] })}</code></pre>
                <ul className="list-disc space-y-1 pl-5 text-xs">
                  <li>Works on your <b className="text-foreground">published</b> site (and password-protected ones after unlocking). Use <b className="text-foreground">Test</b> before publishing.</li>
                  <li>Only your own site can call it. Each visitor is limited per minute, and each proxy per day.</li>
                  <li>The API must be a public https address. Redirects aren't followed. If the API ever sends your key back, it's hidden from visitors.</li>
                  <li>AI assistants can see your proxies to write code for them, but only you can add or change them.</li>
                </ul>
              </div>
            )}
          </section>

          {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}

          {!data ? <div className="flex justify-center py-10"><Loader2 className="animate-spin text-muted-foreground" /></div> : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>{data.limits.used} of {data.limits.routes} {data.limits.routes === 1 ? 'proxy' : 'proxies'} on your plan · up to {data.limits.callsPerDay.toLocaleString('en-IN')} calls a day each</span>
                {!data.published && <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-amber-700 dark:text-amber-400">Site not published yet</span>}
              </div>

              {data.proxies.map(p => (
                <article key={p.id} className={`rounded-xl border border-border p-4 ${p.enabled ? '' : 'opacity-70'}`}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-sm font-semibold">/__proxy/{p.name}/</p>
                      <p className="truncate text-xs text-muted-foreground" title={p.upstream}>→ {p.upstream}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {p.methods.join(', ')} · key in {p.inject_type === 'header' ? `${p.inject_name} header` : `?${p.inject_name}=`} · {p.secret_name
                          ? <>secret <b className="text-foreground">{p.secret_name}</b></>
                          : <span className="text-destructive">no secret chosen</span>}
                      </p>
                    </div>
                    <label className="flex items-center gap-2 text-xs">
                      <input type="checkbox" checked={p.enabled} onChange={() => void toggle(p)} className="h-4 w-4 accent-[var(--accent)]" /> On
                    </label>
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">Today {p.calls_today} / {p.per_day} · last 7 days {p.calls_7d} calls{p.errors_7d ? `, ${p.errors_7d} errors` : ''}{p.blocked_7d ? `, ${p.blocked_7d} blocked` : ''}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => setTesting({ id: p.id, method: p.methods[0], path: '', body: '' })}><Play size={13} /> Test</Button>
                    <Button size="sm" variant="outline" onClick={() => startEdit(p)}><Pencil size={13} /> Edit</Button>
                    <Button size="sm" variant="ghost" onClick={() => void remove(p)}><Trash2 size={13} /> Delete</Button>
                    <CopyButton text={snippet(p)} />
                  </div>
                  {testing?.id === p.id && (
                    <div className="mt-3 space-y-2 rounded-lg bg-secondary/60 p-3">
                      <div className="flex gap-2">
                        <select value={testing.method} onChange={e => setTesting(t => t && { ...t, method: e.target.value })} className="rounded-md border border-input bg-background px-2 text-sm">
                          {p.methods.map(m => <option key={m}>{m}</option>)}
                        </select>
                        <input value={testing.path} onChange={e => setTesting(t => t && { ...t, path: e.target.value })} placeholder="path?query (after the base URL)" className="min-w-0 flex-1 rounded-md border border-input bg-background px-2 py-1.5 font-mono text-sm" />
                        <Button size="sm" onClick={() => void runTest()} disabled={testing.running}>{testing.running ? <Loader2 size={13} className="animate-spin" /> : 'Send'}</Button>
                      </div>
                      {testing.method !== 'GET' && <textarea value={testing.body} onChange={e => setTesting(t => t && { ...t, body: e.target.value })} rows={3} placeholder='{"json": "body"}' className="w-full rounded-md border border-input bg-background p-2 font-mono text-xs" />}
                      {testing.result && (testing.result.ok
                        ? <div className="text-xs"><p className={testing.result.status! < 400 ? 'text-emerald-600' : 'text-amber-600'}>HTTP {testing.result.status} · {testing.result.ms} ms{testing.result.redacted ? ' · key hidden from the response' : ''}</p>
                            <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded bg-background p-2">{testing.result.body}{testing.result.truncated ? '\n…' : ''}</pre></div>
                        : <p className="text-xs text-destructive">{testing.result.error}</p>)}
                    </div>
                  )}
                </article>
              ))}

              {!editing && (
                <Button className="w-full" onClick={startNew} disabled={data.limits.used >= data.limits.routes}>
                  <Plus size={15} /> {data.limits.used >= data.limits.routes ? 'Proxy limit reached: upgrade for more' : 'Add a proxy'}
                </Button>
              )}
            </>
          )}

          {editing && (
            <form onSubmit={e => { e.preventDefault(); void save(); }} className="space-y-4 rounded-xl border border-border p-4">
              <h3 className="font-semibold">{editing.id ? 'Edit proxy' : 'New proxy'}</h3>
              <div className="flex flex-wrap gap-1.5">
                {PRESETS.map(pr => (
                  <button key={pr.label} type="button" className="rounded-full border border-border px-2.5 py-1 text-xs hover:border-accent/50"
                    onClick={() => setEditing(e => e && { ...e, form: { ...e.form, inject_type: pr.inject_type, inject_name: pr.inject_name, inject_template: pr.inject_template,
                      ...('upstream' in pr ? { upstream: pr.upstream, methods: [...pr.methods], name: e.form.name || pr.label.toLowerCase() } : {}) } })}>
                    {pr.label}
                  </button>
                ))}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-sm font-medium">Name<input required value={editing.form.name} onChange={e => setF('name', e.target.value.toLowerCase())} maxLength={40} placeholder="weather" className={`${field} font-mono`} /></label>
                <label className="text-sm font-medium">Secret
                  <select value={editing.form.secret_id} onChange={e => setF('secret_id', e.target.value)} className={field}>
                    <option value="">Choose…</option>
                    {secrets.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                  {!secrets.length && <span className="mt-1 block text-xs font-normal text-muted-foreground">No secrets yet. <Link to="/secrets" className="text-accent hover:underline">Add one</Link>.</span>}
                </label>
              </div>
              <label className="block text-sm font-medium">API base URL<input required value={editing.form.upstream} onChange={e => setF('upstream', e.target.value)} placeholder="https://api.example.com/v1" className={`${field} font-mono`} inputMode="url" /></label>
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="text-sm font-medium">Key goes in
                  <select value={editing.form.inject_type} onChange={e => setF('inject_type', e.target.value as 'header' | 'query')} className={field}>
                    <option value="header">Header</option><option value="query">Query string</option>
                  </select></label>
                <label className="text-sm font-medium">{editing.form.inject_type === 'header' ? 'Header name' : 'Parameter'}<input value={editing.form.inject_name} onChange={e => setF('inject_name', e.target.value)} className={`${field} font-mono`} /></label>
                {editing.form.inject_type === 'header' && <label className="text-sm font-medium">Value<input value={editing.form.inject_template} onChange={e => setF('inject_template', e.target.value)} className={`${field} font-mono`} /></label>}
              </div>
              <fieldset>
                <legend className="text-sm font-medium">Allowed methods</legend>
                <div className="mt-1 flex flex-wrap gap-3">
                  {METHODS.map(m => (
                    <label key={m} className="flex items-center gap-1.5 text-sm">
                      <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={editing.form.methods.includes(m)}
                        onChange={e => setF('methods', e.target.checked ? [...editing.form.methods, m] : editing.form.methods.filter(x => x !== m))} /> {m}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-sm font-medium">Calls per visitor per minute<input type="number" min={1} max={600} value={editing.form.per_minute} onChange={e => setF('per_minute', Number(e.target.value))} className={field} /></label>
                <label className="text-sm font-medium">Calls per day (max {data?.limits.callsPerDay.toLocaleString('en-IN')})<input type="number" min={1} max={data?.limits.callsPerDay} value={editing.form.per_day} onChange={e => setF('per_day', Number(e.target.value))} className={field} /></label>
              </div>
              <label className="block text-sm font-medium">Other websites allowed to call it <span className="font-normal text-muted-foreground">(optional, one https origin per line)</span>
                <textarea rows={2} value={editing.form.allowed_origins} onChange={e => setF('allowed_origins', e.target.value)} placeholder="https://www.mysite.com" className={`${field} font-mono`} /></label>
              <div className="flex gap-2">
                <Button type="button" variant="outline" className="flex-1" onClick={() => setEditing(null)}>Cancel</Button>
                <Button type="submit" className="flex-1" disabled={busy}>{busy && <Loader2 className="animate-spin" />} {editing.id ? 'Save changes' : 'Create proxy'}</Button>
              </div>
            </form>
          )}
        </div>
      </aside>
    </div>
  );
}

import { createFileRoute, Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, CircleHelp, ExternalLink, Info, LifeBuoy, Loader2, Plug, Send, Stethoscope, XCircle } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { Button } from '@/components/ui/button';
import { CopyButton } from '@/components/AiConnections';
import { ClaudeMark, OpenAIMark } from '@/components/svg/brand-marks';

export const Route = createFileRoute('/help/connect-ai')({ component: HelpConnectAi });

type Guide = { id: string; title: string; time: string; needs: string; steps: { title: string; text: string }[] };
type Help = {
  mcpUrl: string; siteUrl: string; https: boolean; guides: Guide[]; faq: { id: string; q: string; a: string }[];
  prompts: { system: string; connection: string; starters: { id: string; title: string; prompt: string }[] };
};
type Check = { id: string; status: 'pass' | 'warn' | 'fail' | 'info'; title: string; detail: string; fix?: string };

const STATUS = {
  pass: { icon: CheckCircle2, cls: 'text-emerald-500', label: 'OK' },
  warn: { icon: AlertTriangle, cls: 'text-amber-500', label: 'Check' },
  fail: { icon: XCircle, cls: 'text-destructive', label: 'Problem' },
  info: { icon: Info, cls: 'text-sky-500', label: 'Note' },
} as const;

const guideIcon = (id: string) => (id === 'chatgpt' ? <OpenAIMark size={16} /> : id === 'other' ? <Plug size={16} /> : <ClaudeMark size={16} />);

/** Browser-side reachability checks (what Claude/ChatGPT will hit). */
async function browserChecks(mcpUrl: string): Promise<Check[]> {
  const out: Check[] = [];
  try {
    const r = await fetch(new URL('/.well-known/oauth-protected-resource/mcp', mcpUrl), { cache: 'no-store' });
    const d = r.ok ? await r.json() : null;
    out.push(d?.resource ? { id: 'metadata', status: 'pass', title: 'Sign-in discovery works', detail: 'Assistants can find how to sign in.' }
      : { id: 'metadata', status: 'fail', title: 'Sign-in discovery failed', detail: `HTTP ${r.status}.`, fix: 'Ask the site owner to check the server and proxy configuration.' });
  } catch { out.push({ id: 'metadata', status: 'fail', title: 'Sign-in discovery unreachable', detail: 'The request did not complete.', fix: 'Check your connection and that the site is online.' }); }
  try {
    const r = await fetch(mcpUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }) });
    out.push(r.status === 401 && (r.headers.get('www-authenticate') ?? '').includes('resource_metadata')
      ? { id: 'mcp', status: 'pass', title: 'MCP server answers', detail: `${mcpUrl} is online and asks assistants to sign in.` }
      : { id: 'mcp', status: 'fail', title: 'MCP server did not answer as expected', detail: `HTTP ${r.status}.`, fix: 'Ask the site owner to check that /mcp is routed to the app.' });
  } catch { out.push({ id: 'mcp', status: 'fail', title: 'MCP server unreachable', detail: 'The request did not complete.', fix: 'Check your connection and that the site is online.' }); }
  return out;
}

function HelpConnectAi() {
  const { user } = useAuth();
  const [help, setHelp] = useState<Help | null>(null);
  const [tab, setTab] = useState('claude');
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Connect Claude & ChatGPT — Help';
    fetch('/api/help').then(r => r.json()).then(setHelp).catch(() => {});
    const hash = window.location.hash.slice(1);
    if (hash) setOpen(hash);
  }, []);

  const runCheck = async () => {
    if (!help) return;
    setChecking(true);
    try {
      const [browser, server] = await Promise.all([
        browserChecks(help.mcpUrl),
        user ? fetch('/api/help/check', { credentials: 'include' }).then(r => (r.ok ? r.json() : { checks: [] })).then(d => d.checks as Check[]) : Promise.resolve([] as Check[]),
      ]);
      setChecks([...browser, ...server]);
    } finally { setChecking(false); }
  };

  const guide = help?.guides.find(g => g.id === tab) ?? help?.guides[0];
  return (
    <div className="mx-auto max-w-5xl px-4 pb-24 pt-28 sm:px-6">
      <header className="max-w-3xl">
        <p className="inline-flex items-center gap-2 font-mono text-xs tracking-[0.25em] text-accent"><LifeBuoy size={14} /> HELP CENTER</p>
        <h1 className="mt-3 font-display text-4xl font-semibold tracking-tight md:text-5xl">Connect Claude &amp; ChatGPT</h1>
        <p className="mt-4 text-lg text-muted-foreground">Step-by-step setup, a connection test, fixes for common problems and ready-made prompts.</p>
      </header>

      <section aria-label="Your connection address" className="mt-8 flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card p-3 pl-4">
        <span className="text-xs font-medium text-muted-foreground">Connection address</span>
        <code className="min-w-0 flex-1 break-all font-mono text-sm">{help?.mcpUrl ?? '…'}</code>
        {help && <CopyButton value={help.mcpUrl} />}
      </section>
      {help && !help.https && (
        <p className="mt-3 flex gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-500" />
          This server isn’t on HTTPS, so Claude.ai and ChatGPT can’t reach it. Claude Code and the local connector (Other apps) still work.
        </p>
      )}

      {/* Guides */}
      <section className="mt-12" aria-labelledby="guides-title">
        <h2 id="guides-title" className="font-display text-2xl font-semibold">Set it up</h2>
        <div role="tablist" className="mt-4 flex flex-wrap gap-2">
          {help?.guides.map(g => (
            <button key={g.id} role="tab" aria-selected={tab === g.id} onClick={() => setTab(g.id)}
              className={`inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-sm ${tab === g.id ? 'border-foreground bg-foreground text-background' : 'border-border text-muted-foreground hover:text-foreground'}`}>
              {guideIcon(g.id)}{g.title}
            </button>
          ))}
        </div>
        {guide && (
          <div role="tabpanel" className="mt-5 rounded-2xl border border-border bg-card p-6">
            <p className="text-sm text-muted-foreground"><span className="font-medium text-foreground">About {guide.time}.</span> You need: {guide.needs}</p>
            <ol className="mt-5 space-y-4">
              {guide.steps.map((s, i) => (
                <li key={s.title} className="flex gap-4">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent/15 font-display text-sm font-bold text-accent">{i + 1}</span>
                  <div className="min-w-0">
                    <p className="font-medium">{s.title}</p>
                    <p className="mt-0.5 break-words text-sm text-muted-foreground">{s.text}</p>
                    {/claude mcp add/.test(s.text) && help && (
                      <div className="mt-2 flex items-center gap-2 rounded-lg bg-secondary p-2 pl-3">
                        <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-xs">claude mcp add --transport http biswa {help.mcpUrl}</code>
                        <CopyButton value={`claude mcp add --transport http biswa ${help.mcpUrl}`} />
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        )}
      </section>

      {/* Connection checker */}
      <section className="mt-12 rounded-2xl border border-border bg-secondary/30 p-6" aria-labelledby="check-title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="check-title" className="flex items-center gap-2 font-display text-2xl font-semibold"><Stethoscope size={22} className="text-accent" /> Test my connection</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {user ? 'Checks the server, your account and your connected apps.' : 'Checks the server. Sign in to also check your account and connected apps.'}
            </p>
          </div>
          <div className="flex gap-2">
            {!user && <Button asChild variant="outline"><a href={`/login?next=${encodeURIComponent('/help/connect-ai')}`}>Sign in</a></Button>}
            <Button onClick={() => void runCheck()} disabled={checking || !help}>{checking ? <Loader2 className="animate-spin" /> : <Stethoscope size={16} />} Run test</Button>
          </div>
        </div>
        {checks && (
          <ul className="mt-5 divide-y divide-border rounded-xl border border-border bg-background" aria-live="polite">
            {checks.map(c => {
              const S = STATUS[c.status];
              return (
                <li key={c.id} className="flex gap-3 p-3">
                  <S.icon size={18} className={`mt-0.5 shrink-0 ${S.cls}`} aria-label={S.label} />
                  <div className="min-w-0 text-sm">
                    <p className="font-medium">{c.title}</p>
                    <p className="text-muted-foreground">{c.detail}</p>
                    {c.fix && <p className="mt-1"><span className="font-medium">Fix: </span>{c.fix}</p>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Troubleshooting */}
      <section className="mt-12" aria-labelledby="faq-title">
        <h2 id="faq-title" className="flex items-center gap-2 font-display text-2xl font-semibold"><CircleHelp size={22} className="text-accent" /> Troubleshooting</h2>
        <div className="mt-4 divide-y divide-border rounded-2xl border border-border">
          {help?.faq.map(f => (
            <div key={f.id} id={f.id} className="scroll-mt-28">
              <button className="flex w-full items-center justify-between gap-3 p-4 text-left font-medium" aria-expanded={open === f.id} onClick={() => setOpen(o => (o === f.id ? null : f.id))}>
                {f.q}<ChevronDown size={16} className={`shrink-0 transition-transform ${open === f.id ? 'rotate-180' : ''}`} />
              </button>
              {open === f.id && <p className="px-4 pb-4 text-sm text-muted-foreground">{f.a}</p>}
            </div>
          ))}
        </div>
      </section>

      {/* Prompts */}
      {help && (
        <section className="mt-12" aria-labelledby="prompts-title">
          <h2 id="prompts-title" className="font-display text-2xl font-semibold">Copy-ready prompts</h2>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <PromptCard title="Connection check prompt" text={help.prompts.connection} hint="Paste this first to confirm the assistant can see your studio." links />
            <PromptCard title="System prompt" text={help.prompts.system} hint="For a custom GPT’s Instructions or a Claude Project. Connected assistants already get this." />
          </div>
          <h3 className="mt-8 font-display text-lg font-semibold">Starter prompts</h3>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            {help.prompts.starters.map(s => <PromptCard key={s.id} title={s.title} text={s.prompt} links />)}
          </div>
        </section>
      )}

      <StillStuck checks={checks} />

      <p className="mt-10 text-sm text-muted-foreground">
        Developers: the full API, MCP and OAuth reference is on the <Link to="/developers" className="underline">developer page</Link>.
      </p>
    </div>
  );
}

function PromptCard({ title, text, hint, links }: { title: string; text: string; hint?: string; links?: boolean }) {
  return (
    <div className="flex flex-col rounded-2xl border border-border bg-card p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="font-medium">{title}</p>
        <CopyButton value={text} />
      </div>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      <pre className="mt-3 max-h-48 flex-1 overflow-auto whitespace-pre-wrap rounded-lg bg-secondary/60 p-3 font-sans text-xs leading-relaxed">{text}</pre>
      {links && (
        <div className="mt-3 flex flex-wrap gap-3 text-xs">
          <a className="inline-flex items-center gap-1 underline" target="_blank" rel="noreferrer" href={`https://claude.ai/new?q=${encodeURIComponent(text)}`}><ClaudeMark size={13} /> Open in Claude <ExternalLink size={11} /></a>
          <a className="inline-flex items-center gap-1 underline" target="_blank" rel="noreferrer" href={`https://chatgpt.com/?q=${encodeURIComponent(text)}`}><OpenAIMark size={13} /> Open in ChatGPT <ExternalLink size={11} /></a>
        </div>
      )}
    </div>
  );
}

/** Sends a help request with the test results (no tokens or secrets). */
function StillStuck({ checks }: { checks: Check[] | null }) {
  const { user } = useAuth();
  const [name, setName] = useState(user?.full_name || user?.username || '');
  const [email, setEmail] = useState(user?.email || '');
  const [message, setMessage] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [error, setError] = useState('');
  useEffect(() => { if (user) { setName(n => n || user.full_name || user.username); setEmail(e => e || user.email); } }, [user]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setState('sending'); setError('');
    const summary = checks?.length ? `\n\nConnection test:\n${checks.map(c => `- [${c.status}] ${c.title}: ${c.detail}`).join('\n')}` : '\n\n(Connection test not run.)';
    const ua = `\nBrowser: ${navigator.userAgent.slice(0, 160)}`;
    const r = await fetch('/api/contact', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, topic: 'ai-connection', message: (message + summary + ua).slice(0, 4000) }) });
    const d = await r.json().catch(() => ({}));
    if (r.ok) setState('sent'); else { setState('error'); setError(d.error || 'Could not send. Try again.'); }
  };

  return (
    <section className="mt-12 rounded-2xl border border-border bg-card p-6" aria-labelledby="stuck-title">
      <h2 id="stuck-title" className="font-display text-2xl font-semibold">Still stuck?</h2>
      <p className="mt-1 text-sm text-muted-foreground">Tell us what happened. {checks ? 'Your test results are attached.' : 'Run the test above first so we can see what’s wrong.'} We never ask for passwords or tokens.</p>
      {state === 'sent' ? (
        <p role="status" className="mt-4 flex items-center gap-2 text-sm text-emerald-600"><CheckCircle2 size={16} /> Sent — we’ll reply by email.</p>
      ) : (
        <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={e => void send(e)}>
          <label className="text-sm">Name<input required maxLength={80} value={name} onChange={e => setName(e.target.value)} className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2" /></label>
          <label className="text-sm">Email<input required type="email" maxLength={254} value={email} onChange={e => setEmail(e.target.value)} className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2" /></label>
          <label className="text-sm sm:col-span-2">What happened?<textarea required minLength={10} maxLength={3000} rows={4} value={message} onChange={e => setMessage(e.target.value)}
            placeholder="Which assistant, what you clicked, and the exact error message." className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2" /></label>
          {error && <p role="alert" className="text-sm text-destructive sm:col-span-2">{error}</p>}
          <div className="sm:col-span-2"><Button disabled={state === 'sending'}>{state === 'sending' ? <Loader2 className="animate-spin" /> : <Send size={15} />} Send</Button></div>
        </form>
      )}
    </section>
  );
}

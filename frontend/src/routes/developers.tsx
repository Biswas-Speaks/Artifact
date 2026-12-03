import { createFileRoute, Link } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'react';
import { BookOpen, KeyRound, Lock, Plug, ShieldCheck, Terminal, Wand2 } from 'lucide-react';
import { CopyButton } from '@/components/AiConnections';
import { ClaudeMark, OpenAIMark } from '@/components/svg/brand-marks';

export const Route = createFileRoute('/developers')({ component: Developers });

type Tool = { name: string; method: string; path: string; scope: string | null; description: string; readOnly: boolean; destructive: boolean;
  inputSchema: { properties: Record<string, { type?: string; description?: string }>; required: string[] } };
type Catalogue = { siteUrl: string; mcpUrl: string; openapiUrl: string; scopes: Record<string, string>; tools: Tool[]; instructions: string;
  oauth: { metadata: string; authorize: string; token: string; register: string } };

const SECTIONS = [
  ['connect', 'Connect Claude & ChatGPT'], ['auth', 'Authentication'], ['mcp', 'MCP server'], ['tools', 'Tool reference'],
  ['rest', 'REST API'], ['instructions', 'AI instructions'], ['security', 'Data isolation'], ['proxy', 'Secret Proxy'], ['errors', 'Errors & limits'],
] as const;

function Code({ children, copy }: { children: string; copy?: boolean }) {
  return (
    <div className="relative">
      <pre className="overflow-x-auto rounded-xl border border-border bg-secondary/40 p-4 font-mono text-xs leading-relaxed">{children}</pre>
      {copy && <div className="absolute right-2 top-2"><CopyButton value={children} /></div>}
    </div>
  );
}

function Section({ id, icon, title, children }: { id: string; icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-28 border-t border-border pt-10">
      <h2 className="mb-4 flex items-center gap-2 font-display text-2xl font-semibold">{icon}{title}</h2>
      <div className="space-y-4 text-sm leading-relaxed text-muted-foreground [&_strong]:text-foreground">{children}</div>
    </section>
  );
}

/** Decorative network illustration (custom SVG). */
function HeroArt() {
  return (
    <svg viewBox="0 0 320 160" className="h-auto w-full max-w-sm" aria-hidden="true">
      <defs>
        <linearGradient id="dev-line" x1="0" x2="1"><stop offset="0" stopColor="var(--shape-blue)" /><stop offset="1" stopColor="var(--shape-coral)" /></linearGradient>
      </defs>
      <path d="M60 80 C120 20 200 140 260 80" fill="none" stroke="url(#dev-line)" strokeWidth="3" strokeDasharray="6 8" className="dev-flow" />
      <rect x="20" y="52" width="80" height="56" rx="14" fill="var(--card)" stroke="currentColor" strokeOpacity=".2" strokeWidth="2" />
      <circle cx="44" cy="80" r="10" fill="var(--shape-coral)" /><circle cx="76" cy="80" r="10" fill="var(--shape-mint)" />
      <rect x="220" y="44" width="84" height="72" rx="14" fill="var(--card)" stroke="currentColor" strokeOpacity=".2" strokeWidth="2" />
      <rect x="234" y="60" width="56" height="8" rx="4" fill="var(--shape-blue)" />
      <rect x="234" y="76" width="40" height="6" rx="3" fill="currentColor" opacity=".2" />
      <rect x="234" y="90" width="48" height="12" rx="6" fill="var(--shape-yellow)" />
      <circle cx="160" cy="80" r="16" fill="var(--shape-violet)" className="dev-pulse" />
      <path d="M154 80l4 4 8-9" fill="none" stroke="var(--background)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Developers() {
  const [cat, setCat] = useState<Catalogue | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    document.title = 'Developers — Biswa Artifacts';
    fetch('/api/integration').then(r => r.json()).then(setCat).catch(() => setError('Could not load the API catalogue.'));
  }, []);
  const groups = useMemo(() => {
    const g: Record<string, Tool[]> = {};
    // Tools without a scope (e.g. get_help) are available to every connection.
    for (const t of cat?.tools ?? []) (g[t.scope ? t.scope.split(':')[0] : 'public'] ||= []).push(t);
    return g;
  }, [cat]);
  const mcp = cat?.mcpUrl ?? 'https://YOUR-DOMAIN/mcp';
  const site = cat?.siteUrl ?? 'https://YOUR-DOMAIN';

  return (
    <div className="mx-auto max-w-6xl px-4 pb-24 pt-28 sm:px-6">
      <header className="grid items-center gap-8 md:grid-cols-[1fr_auto]">
        <div>
          <p className="font-mono text-xs text-muted-foreground">DEVELOPERS</p>
          <h1 className="mt-2 font-display text-4xl font-semibold sm:text-5xl">Build with Biswa</h1>
          <p className="mt-3 max-w-2xl text-muted-foreground">
            Connect Claude, ChatGPT or your own code to a user’s studio. Every connection is scoped to one user, limited to the
            permissions they approve, and can be revoked at any time.
          </p>
        </div>
        <HeroArt />
      </header>

      <div className="mt-12 grid gap-10 lg:grid-cols-[200px_minmax(0,1fr)]">
        <nav aria-label="On this page" className="hidden lg:block">
          <ul className="sticky top-28 space-y-1 text-sm">
            {SECTIONS.map(([id, label]) => <li key={id}><a href={`#${id}`} className="block rounded px-2 py-1 text-muted-foreground hover:bg-secondary hover:text-foreground">{label}</a></li>)}
          </ul>
        </nav>

        <div className="min-w-0 space-y-10">
          {error && <p role="alert" className="text-destructive">{error}</p>}

          <Section id="connect" icon={<Plug size={20} className="text-accent" />} title="Connect Claude & ChatGPT">
            <p>Users connect from <Link to="/settings" className="underline">Settings → Connect Claude &amp; ChatGPT</Link>. All they need is the MCP server URL:</p>
            <Code copy>{mcp}</Code>
            <div className="grid gap-4 md:grid-cols-3">
              {[
                [<ClaudeMark size={18} />, 'Claude (web & desktop)', 'Settings → Connectors → Add custom connector → paste the URL → Connect.'],
                [<ClaudeMark size={18} />, 'Claude Code', `claude mcp add --transport http biswa ${mcp}  then /mcp → Authenticate.`],
                [<OpenAIMark size={18} />, 'ChatGPT', 'Settings → Apps & Connectors → Advanced → Developer mode → Create → paste the URL, choose OAuth.'],
              ].map(([icon, title, text]) => (
                <div key={title as string} className="rounded-xl border border-border bg-card p-4">
                  <p className="flex items-center gap-2 font-medium text-foreground">{icon}{title}</p>
                  <p className="mt-2 text-xs">{text}</p>
                </div>
              ))}
            </div>
            <p>The assistant opens a Biswa sign-in page, the user picks the permissions, and the assistant can then list, create and update their artifacts, notebooks and diagrams. Publishing needs a separate permission and is off by default.</p>
          </Section>

          <Section id="auth" icon={<KeyRound size={20} className="text-accent" />} title="Authentication">
            <p><strong>OAuth 2.1 (recommended for apps).</strong> Authorization code with PKCE (S256, required for public clients) and rotating refresh tokens. Clients can register themselves with Dynamic Client Registration (RFC 7591). Metadata:</p>
            <Code>{`${cat?.oauth.metadata ?? `${site}/.well-known/oauth-authorization-server`}
${site}/.well-known/oauth-protected-resource/mcp

authorize: ${cat?.oauth.authorize ?? ''}
token:     ${cat?.oauth.token ?? ''}
register:  ${cat?.oauth.register ?? ''}`}</Code>
            <p><strong>Personal API tokens (scripts).</strong> Create one in Settings → AI and API access, choose scopes, and send it as <code>Authorization: Bearer biswa_…</code>. Tokens are shown once and stored hashed.</p>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead><tr className="border-b border-border text-foreground"><th className="py-2 pr-4 font-medium">Scope</th><th className="py-2 font-medium">Allows</th></tr></thead>
                <tbody>{Object.entries(cat?.scopes ?? {}).map(([s, d]) => (
                  <tr key={s} className="border-b border-border/60"><td className="py-2 pr-4 font-mono text-xs text-foreground">{s}</td><td className="py-2">{d}</td></tr>
                ))}</tbody>
              </table>
            </div>
          </Section>

          <Section id="mcp" icon={<Terminal size={20} className="text-accent" />} title="MCP server">
            <p>Streamable HTTP transport (protocol 2025-06-18; 2025-03-26 and 2024-11-05 accepted). Stateless JSON responses, no server-initiated streams. Requests without a valid token get <code>401</code> with a <code>WWW-Authenticate</code> header pointing to the protected-resource metadata.</p>
            <Code copy>{`curl -s ${mcp} \\
  -H "Authorization: Bearer $BISWA_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_notebooks","arguments":{}}}'`}</Code>
            <p><strong>Sign-in link (device flow, RFC 8628).</strong> Tools that can’t open a browser redirect start a sign-in with <code>POST /oauth/device_authorization</code> (client <code>biswa-cli</code>), show the returned link and code, and poll <code>/oauth/token</code> with the device code until the user approves at <code>/device</code>. The token is captured automatically — nothing to copy.</p>
            <p>Local adapter for Claude Desktop, Cursor and other stdio MCP apps. Without a token it offers a <code>sign_in</code> tool that returns the link, then saves the sign-in to <code>~/.config/biswa/credentials.json</code> (or run <code>node scripts/mcp-server.js login</code> in a terminal):</p>
            <Code>{`{
  "mcpServers": {
    "biswa": {
      "command": "node",
      "args": ["/path/to/Biswa-Artifact/scripts/mcp-server.js"],
      "env": { "BISWA_API_URL": "${site}" }
    }
  }
}`}</Code>
          </Section>

          <Section id="tools" icon={<BookOpen size={20} className="text-accent" />} title="Tool reference">
            <p>Each tool maps to one REST endpoint and one scope. A connection only sees the tools its scopes allow.</p>
            {Object.entries(groups).map(([group, list]) => (
              <div key={group} className="space-y-2">
                <h3 className="font-display text-lg font-semibold capitalize text-foreground">{group}</h3>
                {list.map(t => (
                  <details key={t.name} className="rounded-xl border border-border bg-card">
                    <summary className="flex cursor-pointer flex-wrap items-center gap-2 p-3">
                      <code className="font-mono text-sm text-foreground">{t.name}</code>
                      <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${t.readOnly ? 'bg-emerald-500/15 text-emerald-600' : t.destructive ? 'bg-destructive/15 text-destructive' : 'bg-amber-500/15 text-amber-600'}`}>
                        {t.readOnly ? 'read' : t.destructive ? 'destructive' : 'write'}
                      </span>
                      <span className="ml-auto font-mono text-[11px]">{t.method} {t.path}</span>
                    </summary>
                    <div className="space-y-2 border-t border-border p-3 text-xs">
                      <p>{t.description}</p>
                      <p>Scope: <code className="text-foreground">{t.scope ?? 'none (available to every connection)'}</code></p>
                      {Object.keys(t.inputSchema.properties).length > 0 && (
                        <ul className="space-y-1">
                          {Object.entries(t.inputSchema.properties).map(([k, v]) => (
                            <li key={k}><code className="text-foreground">{k}</code>{t.inputSchema.required.includes(k) && <span className="text-destructive">*</span>} <span className="opacity-70">({v.type ?? 'any'})</span>{v.description ? ` — ${v.description}` : ''}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </details>
                ))}
              </div>
            ))}
          </Section>

          <Section id="rest" icon={<Wand2 size={20} className="text-accent" />} title="REST API">
            <p>The same operations are plain JSON endpoints, described by an OpenAPI 3.1 schema (import it into ChatGPT Actions or any client generator):</p>
            <Code copy>{cat?.openapiUrl ?? `${site}/api/openapi.json`}</Code>
            <Code copy>{`# Create a private notebook, then write Markdown into it
curl -s -X POST ${site}/api/notes/notebooks \\
  -H "Authorization: Bearer $BISWA_TOKEN" -H "Content-Type: application/json" \\
  -d '{"title":"Meeting notes"}'

curl -s -X PUT ${site}/api/notes/notebooks/<id> \\
  -H "Authorization: Bearer $BISWA_TOKEN" -H "Content-Type: application/json" \\
  -d '{"title":"Meeting notes","slug":"<slug>","body":"# Agenda\\n- Launch","revision":1}'`}</Code>
          </Section>

          <Section id="instructions" icon={<Wand2 size={20} className="text-accent" />} title="AI instructions">
            <p>Connected MCP clients receive these instructions automatically. When you build a custom GPT with Actions, paste them into its Instructions field.</p>
            <Code copy>{cat?.instructions ?? ''}</Code>
          </Section>

          <Section id="security" icon={<Lock size={20} className="text-accent" />} title="Data isolation">
            <ul className="list-disc space-y-1.5 pl-5">
              <li><strong>One user per connection.</strong> Every token belongs to exactly one user; every endpoint filters by that user. Other users’ artifacts, notes and diagrams return 404.</li>
              <li><strong>Sharing is explicit.</strong> The only cross-user access is an artifact its owner shared as viewer/editor; owner-only actions stay owner-only.</li>
              <li><strong>Allowlist.</strong> Tokens reach only the tools above — never passwords, secrets, billing, admin, AI keys or token management.</li>
              <li><strong>Same rules as the app.</strong> MCP calls run through the regular API, so quotas, plan rules, revision checks and email verification all apply.</li>
              <li><strong>Revocable.</strong> Disconnecting an app or revoking a token takes effect on the next request. Banned or deactivated accounts lose all access.</li>
            </ul>
          </Section>

          <Section id="proxy" icon={<ShieldCheck size={20} className="text-accent" />} title="Secret Proxy">
            <p>Call an API that needs a key from a published HTML/CSS/JS project <strong>without putting the key in your code</strong>. The key stays encrypted in <Link to="/secrets" className="text-accent hover:underline">Secrets</Link>; your page calls its own <code>/__proxy/&lt;name&gt;/…</code> and the server adds the key before forwarding the call.</p>
            <Code copy>{`// in your page's JavaScript (on https://<your-site>.biswa.io)
const res = await fetch("/__proxy/weather/weather?q=Pune&units=metric");
const data = await res.json();`}</Code>
            <p>Set it up in the editor with the <strong>Secrets</strong> button: give the proxy a name, the API's https base URL, the secret to use, and where the key goes (a header such as <code>Authorization: Bearer {'{{secret}}'}</code>, or a query parameter such as <code>?key=</code>). Use <strong>Test</strong> to try it before publishing.</p>
            <ul className="list-disc space-y-1 pl-5">
              <li>Only public <code>https</code> APIs; private, internal and cloud-metadata addresses are refused, even through DNS tricks.</li>
              <li>Calls stay below the base path; visitors can't change where the key goes; redirects aren't followed.</li>
              <li>Only your site may call it from a browser. Limits per visitor per minute and per proxy per day (plan-based: Free 1 proxy × 200 calls/day, up to Business 100 × 100 000).</li>
              <li>If an API echoes your key back, it's replaced with <code>[redacted]</code>.</li>
              <li>AI assistants get the read-only <code>list_secret_proxies</code> tool to write code for your proxies; only you can add or change them.</li>
            </ul>
          </Section>

          <Section id="errors" icon={<BookOpen size={20} className="text-accent" />} title="Errors & limits">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <tbody>
                  {[['400', 'Invalid input — fix the request.'], ['401', 'Missing, expired or revoked token — reconnect.'], ['402', 'Needs a paid plan or a higher limit.'],
                    ['403', 'The connection lacks a permission, or you are not the owner.'], ['404', 'Not found — or not yours.'],
                    ['409', 'Revision conflict, name taken or quota reached — re-read, then retry.'], ['429', 'Rate limited (120 API calls/min per user) — slow down.']]
                    .map(([c, d]) => <tr key={c} className="border-b border-border/60"><td className="py-2 pr-4 font-mono text-foreground">{c}</td><td className="py-2">{d}</td></tr>)}
                </tbody>
              </table>
            </div>
            <p>Plan limits (artifacts, live sites, diagrams, notebooks, storage, AI generations) are listed on the <Link to="/pricing" className="underline">pricing page</Link>; <code>get_usage</code> returns the current user’s values.</p>
          </Section>
        </div>
      </div>
    </div>
  );
}

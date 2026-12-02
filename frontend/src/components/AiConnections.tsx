import { useCallback, useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Check, Copy, Plug, Unplug } from 'lucide-react';
import { request, errorMessage } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { ClaudeMark, OpenAIMark } from '@/components/svg/brand-marks';

type Connection = { clientId: string; name: string; scopes: string[]; connectedAt: string; lastUsedAt: string | null };
type Tab = 'claude' | 'claude-code' | 'chatgpt' | 'local';

/** Copy-to-clipboard button with a short confirmation. */
export function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button type="button" size="sm" variant="outline" onClick={() => {
      void navigator.clipboard?.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); });
    }}>
      {done ? <Check size={14} /> : <Copy size={14} />} {done ? 'Copied' : label}
    </Button>
  );
}

const STEPS: Record<Tab, (url: string) => React.ReactNode> = {
  claude: url => (
    <ol className="list-decimal space-y-1.5 pl-5">
      <li>In Claude (web or desktop) open <strong>Settings → Connectors</strong>.</li>
      <li>Choose <strong>Add custom connector</strong>, name it “Biswa Artifacts” and paste <code className="break-all">{url}</code>.</li>
      <li>Click <strong>Connect</strong>, sign in to Biswa and choose what Claude may do.</li>
      <li>In a chat, enable the connector and ask e.g. “Create a notebook with my meeting notes”.</li>
    </ol>
  ),
  'claude-code': url => (
    <ol className="list-decimal space-y-1.5 pl-5">
      <li>Run in your terminal:
        <pre className="mt-1 overflow-x-auto rounded bg-secondary p-2 text-xs">claude mcp add --transport http biswa {url}</pre>
      </li>
      <li>Start Claude Code, run <code>/mcp</code> and choose <strong>Authenticate</strong> — a browser window opens to sign in.</li>
    </ol>
  ),
  chatgpt: url => (
    <ol className="list-decimal space-y-1.5 pl-5">
      <li>In ChatGPT open <strong>Settings → Apps &amp; Connectors → Advanced</strong> and turn on <strong>Developer mode</strong> (available on supported plans).</li>
      <li>Choose <strong>Create</strong>, name it “Biswa Artifacts”, paste <code className="break-all">{url}</code> and pick <strong>OAuth</strong>.</li>
      <li>Sign in to Biswa when asked and choose what ChatGPT may do.</li>
      <li>In a chat, select the connector from the tools menu.</li>
    </ol>
  ),
  local: url => (
    <ol className="list-decimal space-y-1.5 pl-5">
      <li>For apps that run MCP servers locally (Claude Desktop, Cursor, …) add this server (from the repository’s <code>scripts/</code> folder):
        <pre className="mt-1 overflow-x-auto rounded bg-secondary p-2 text-xs">{`{ "mcpServers": { "biswa": {
  "command": "node",
  "args": ["/path/to/scripts/mcp-server.js"],
  "env": { "BISWA_API_URL": "${url.replace(/\/mcp$/, '')}" } } } }`}</pre>
      </li>
      <li>Ask the assistant to do something in Biswa. It replies with a <strong>sign-in link and code</strong>.</li>
      <li>Open the link, approve — the connector picks up the sign-in by itself. No token to copy.</li>
    </ol>
  ),
};

/** Settings panel: connect Claude / ChatGPT through the hosted MCP server. */
export function AiConnections() {
  const [mcpUrl, setMcpUrl] = useState('');
  const [connections, setConnections] = useState<Connection[]>([]);
  const [tab, setTab] = useState<Tab>('claude');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const data = await request<{ connections: Connection[]; mcpUrl: string }>('/api/connections');
    setConnections(data.connections); setMcpUrl(data.mcpUrl);
  }, []);
  useEffect(() => { void load().catch(e => setError(errorMessage(e))); }, [load]);

  const disconnect = async (c: Connection) => {
    if (!window.confirm(`Disconnect ${c.name}? It will immediately lose access to your studio.`)) return;
    setBusy(c.clientId); setError('');
    try { await request(`/api/connections/${encodeURIComponent(c.clientId)}`, { method: 'DELETE' }); await load(); }
    catch (e) { setError(errorMessage(e)); }
    finally { setBusy(null); }
  };

  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: 'claude', label: 'Claude', icon: <ClaudeMark size={16} /> },
    { id: 'claude-code', label: 'Claude Code', icon: <ClaudeMark size={16} /> },
    { id: 'chatgpt', label: 'ChatGPT', icon: <OpenAIMark size={16} /> },
    { id: 'local', label: 'Other apps', icon: <Plug size={16} /> },
  ];

  return (
    <section className="rounded-2xl border border-border bg-card p-6" aria-labelledby="ai-connect-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="ai-connect-title" className="flex items-center gap-2 font-display text-xl font-semibold"><Plug size={18} className="text-accent" /> Connect Claude &amp; ChatGPT</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Let an AI assistant create and update your artifacts, notebooks and diagrams. It only ever sees your own studio,
            only with the permissions you approve, and you can disconnect it at any time.
          </p>
        </div>
        <div className="flex gap-1">
          <Button asChild variant="outline" size="sm"><Link to="/help/connect-ai">Need help?</Link></Button>
          <Button asChild variant="ghost" size="sm"><Link to="/developers">Developer docs →</Link></Button>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-background p-2 pl-3">
        <span className="text-xs font-medium text-muted-foreground">MCP server URL</span>
        <code className="min-w-0 flex-1 break-all font-mono text-sm">{mcpUrl || '…'}</code>
        {mcpUrl && <CopyButton value={mcpUrl} />}
      </div>

      <div role="tablist" aria-label="Choose your assistant" className="mt-5 flex flex-wrap gap-1">
        {tabs.map(t => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={`flex items-center gap-2 rounded-md px-3 py-1.5 text-sm ${tab === t.id ? 'bg-secondary font-medium' : 'text-muted-foreground hover:text-foreground'}`}>
            {t.icon}{t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="mt-3 text-sm leading-relaxed">{STEPS[tab](mcpUrl || 'https://YOUR-DOMAIN/mcp')}</div>

      <h3 className="mt-6 text-sm font-semibold">Connected apps</h3>
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
      {connections.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">No apps connected yet.</p>
      ) : (
        <ul className="mt-2 divide-y divide-border rounded-lg border border-border">
          {connections.map(c => (
            <li key={c.clientId} className="flex flex-wrap items-center justify-between gap-3 p-3">
              <div className="min-w-0">
                <p className="font-medium">{c.name}</p>
                <p className="text-xs text-muted-foreground">
                  Connected {new Date(c.connectedAt).toLocaleDateString()}
                  {c.lastUsedAt ? ` · last used ${new Date(c.lastUsedAt).toLocaleString()}` : ' · not used yet'}
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {c.scopes.map(s => <span key={s} className="rounded bg-secondary px-1.5 py-0.5 font-mono text-[10px]">{s}</span>)}
                </div>
              </div>
              <Button variant="outline" size="sm" disabled={busy === c.clientId} onClick={() => void disconnect(c)}>
                <Unplug size={14} /> Disconnect
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

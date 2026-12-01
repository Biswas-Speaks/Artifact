import { useEffect, useState } from 'react';
import { request, errorMessage } from '@/lib/api';
import { Button } from '@/components/ui/button';
type Token = { id: string; name: string; scopes: string[]; expires_at: string; revoked_at: string | null; client_id: string | null };
export function ApiTokens() {
  const [tokens, setTokens] = useState<Token[]>([]), [available, setAvailable] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>(['artifacts:read', 'notes:read']);
  const [name, setName] = useState(''), [secret, setSecret] = useState(''), [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = async () => { const data = await request<{ tokens: Token[]; availableScopes: string[] }>('/api/tokens'); setTokens(data.tokens.filter(t => !t.client_id)); /* connected apps are listed in AiConnections */ setAvailable(data.availableScopes); };
  useEffect(() => { void load().catch(e => setError(errorMessage(e))); }, []);
  return <section className="mt-8 space-y-3 rounded border p-4"><h2 className="text-xl font-semibold">AI and API access</h2>
    <p className="text-sm text-muted-foreground">Create a separate token for each integration. Publishing and deleting content require explicit permissions. <a className="underline" href="/api/openapi.json" target="_blank" rel="noreferrer">API schema</a></p>
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {secret && <div className="rounded border p-3"><p>Copy this token now; it is shown only once.</p><input aria-label="New API token" readOnly value={secret} className="w-full bg-background font-mono text-xs" onFocus={e => e.target.select()} /><Button variant="outline" onClick={() => setSecret('')}>I have saved it</Button></div>}
    <form className="space-y-3" onSubmit={e => { e.preventDefault(); setBusy(true); setError(''); void request<{ token: string }>('/api/tokens', { method: 'POST', body: JSON.stringify({ name, scopes: selected, expiresInDays: 90 }) })
      .then(async result => { setSecret(result.token); setName(''); await load(); }).catch(e => setError(errorMessage(e))).finally(() => setBusy(false)); }}>
      <input aria-label="Integration name" required value={name} maxLength={80} onChange={e => setName(e.target.value)} placeholder="Claude or ChatGPT" className="w-full rounded border bg-background p-2" />
      <div className="flex flex-wrap gap-3">{available.map(scope => <label key={scope} className="flex gap-1 text-sm"><input type="checkbox" checked={selected.includes(scope)} onChange={e => setSelected(e.target.checked ? [...selected, scope] : selected.filter(s => s !== scope))} />{scope}</label>)}</div>
      <Button disabled={busy || !selected.length}>Create token · expires in 90 days</Button>
    </form>
    {tokens.map(t => <div key={t.id} className="flex items-center justify-between gap-2 border-t py-2 text-sm"><span>{t.name} · {t.revoked_at ? 'Revoked' : `Expires ${new Date(t.expires_at).toLocaleDateString()}`}</span><Button disabled={busy || !!t.revoked_at} variant="outline" onClick={() => { if (!window.confirm(`Revoke access for ${t.name}?`)) return; setBusy(true); void request(`/api/tokens/${t.id}`, { method: 'DELETE' }).then(load).catch(e => setError(errorMessage(e))).finally(() => setBusy(false)); }}>Revoke</Button></div>)}
  </section>;
}

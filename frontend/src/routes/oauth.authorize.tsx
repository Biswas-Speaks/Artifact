import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Loader2, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { Button } from '@/components/ui/button';
import { BrandMark } from '@/components/svg';

export const Route = createFileRoute('/oauth/authorize')({ component: Authorize });

type ClientInfo = { id: string; name: string; dynamic: boolean; redirectHost: string };
const GROUPS: { label: string; prefix: string }[] = [
  { label: 'Artifacts', prefix: 'artifacts:' }, { label: 'Neronote', prefix: 'notes:' }, { label: 'Diagrams', prefix: 'diagrams:' },
];

/** OAuth consent screen: the signed-in user approves an app and picks its permissions. */
function Authorize() {
  const { user, loading } = useAuth();
  const params = useMemo(() => Object.fromEntries(new URLSearchParams(window.location.search)), []);
  const [client, setClient] = useState<ClientInfo | null>(null);
  const [allScopes, setAllScopes] = useState<Record<string, string>>({});
  const [chosen, setChosen] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user) return;
    fetch(`/api/oauth/client?${new URLSearchParams(params)}`, { credentials: 'include' })
      .then(async r => { const d = await r.json(); if (!r.ok) throw new Error(d.error || 'Invalid request'); return d; })
      .then(d => { setClient(d.client); setAllScopes(d.allScopes); setChosen(d.scopes); })
      .catch(e => setError(e instanceof Error ? e.message : 'Invalid request'));
  }, [user, params]);

  const toggle = (s: string, on: boolean) => setChosen(prev => on ? [...new Set([...prev, s])] : prev.filter(x => x !== s));

  const decide = async (approve: boolean) => {
    setBusy(true); setError('');
    try {
      const r = await fetch('/api/oauth/authorize', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...params, approve, ...(approve ? { scopes: chosen } : {}) }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Authorization failed');
      window.location.assign(d.redirect);
    } catch (e) { setError(e instanceof Error ? e.message : 'Authorization failed'); setBusy(false); }
  };

  const next = `/oauth/authorize${window.location.search}`;
  return (
    <div className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-4 pb-16 pt-28">
      <div className="rounded-2xl border border-border bg-card p-7 shadow-sm">
        <div className="mb-5 flex items-center gap-3">
          <BrandMark size={36} />
          <ShieldCheck className="text-muted-foreground" size={18} />
        </div>
        {loading ? <Loader2 className="animate-spin text-muted-foreground" /> : !user ? (
          <>
            <h1 className="font-display text-xl font-semibold">Sign in to continue</h1>
            <p className="mt-2 text-sm text-muted-foreground">An application wants to connect to your Biswa studio.</p>
            <Button asChild className="mt-5 w-full"><a href={`/login?next=${encodeURIComponent(next)}`}>Sign in</a></Button>
          </>
        ) : error && !client ? (
          <>
            <h1 className="font-display text-xl font-semibold">Can’t connect this application</h1>
            <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>
          </>
        ) : !client ? <Loader2 className="animate-spin text-muted-foreground" /> : (
          <>
            <h1 className="font-display text-xl font-semibold"><span className="text-accent">{client.name}</span> wants to connect to your studio</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Signed in as <strong>{user.username}</strong>. It will only see your own artifacts, notebooks and diagrams.
            </p>
            {client.dynamic && (
              <p className="mt-3 flex gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs">
                <AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber-500" />
                <span>This app registered itself and will return you to <strong>{client.redirectHost}</strong>. Only allow it if you just started connecting it (for example from Claude or ChatGPT).</span>
              </p>
            )}

            <fieldset className="mt-5 space-y-4">
              <legend className="mb-2 text-sm font-medium">Allow it to:</legend>
              {GROUPS.map(g => (
                <div key={g.prefix}>
                  <p className="mb-1 font-mono text-[10px] uppercase text-muted-foreground">{g.label}</p>
                  {Object.entries(allScopes).filter(([s]) => s.startsWith(g.prefix)).map(([s, text]) => (
                    <label key={s} className="flex cursor-pointer items-start gap-2 py-1 text-sm">
                      <input type="checkbox" className="mt-1" checked={chosen.includes(s)} onChange={e => toggle(s, e.target.checked)} />
                      <span>{text}{s.endsWith(':publish') && <span className="ml-1 text-xs text-amber-600">(public)</span>}</span>
                    </label>
                  ))}
                </div>
              ))}
            </fieldset>
            <p className="mt-4 text-xs text-muted-foreground">
              It can never see your password, secrets, billing or AI keys, or other people’s data. Disconnect it any time in Settings.
            </p>
            {!user.email_verified && <p className="mt-3 text-sm text-destructive">Verify your email address before connecting applications.</p>}
            {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
            <div className="mt-6 grid grid-cols-2 gap-3">
              <Button variant="outline" disabled={busy} onClick={() => void decide(false)}>Deny</Button>
              <Button disabled={busy || !user.email_verified || !chosen.length} onClick={() => void decide(true)}>
                {busy && <Loader2 className="animate-spin" />} Allow
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

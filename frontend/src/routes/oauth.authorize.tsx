import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { Button } from '@/components/ui/button';
import { BrandMark } from '@/components/svg';

export const Route = createFileRoute('/oauth/authorize')({ component: Authorize });

const SCOPE_TEXT: Record<string, string> = {
  'artifacts:read': 'Read your artifacts and their drafts',
  'artifacts:write': 'Create, edit and delete your artifacts',
  'artifacts:publish': 'Publish and unpublish artifacts on public URLs',
  'notes:read': 'Read your notes workspace and notebooks',
  'notes:write': 'Create, edit and delete notebooks',
  'notes:publish': 'Publish and unpublish notebooks on public URLs',
};

/** OAuth consent screen: the signed-in user approves a registered client. */
function Authorize() {
  const { user, loading } = useAuth();
  const params = useMemo(() => Object.fromEntries(new URLSearchParams(window.location.search)), []);
  const [client, setClient] = useState<{ name: string } | null>(null);
  const [scopes, setScopes] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user) return;
    const query = new URLSearchParams(params).toString();
    fetch(`/api/oauth/client?${query}`, { credentials: 'include' })
      .then(async r => { const d = await r.json(); if (!r.ok) throw new Error(d.error || 'Invalid request'); return d; })
      .then(d => { setClient(d.client); setScopes(d.scopes); })
      .catch(e => setError(e instanceof Error ? e.message : 'Invalid request'));
  }, [user, params]);

  const decide = async (approve: boolean) => {
    setBusy(true); setError('');
    try {
      const r = await fetch('/api/oauth/authorize', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...params, approve }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Authorization failed');
      window.location.assign(d.redirect);
    } catch (e) { setError(e instanceof Error ? e.message : 'Authorization failed'); setBusy(false); }
  };

  const next = `/oauth/authorize${window.location.search}`;
  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 pb-16 pt-28">
      <div className="rounded-2xl border border-border bg-card p-7 shadow-sm">
        <div className="mb-5 flex items-center gap-3">
          <BrandMark size={36} />
          <ShieldCheck className="text-muted-foreground" size={18} />
        </div>
        {loading ? <Loader2 className="animate-spin text-muted-foreground" /> : !user ? (
          <>
            <h1 className="font-display text-xl font-semibold">Sign in to continue</h1>
            <p className="mt-2 text-sm text-muted-foreground">An application wants to connect to your Biswa account.</p>
            <Button asChild className="mt-5 w-full"><a href={`/login?next=${encodeURIComponent(next)}`}>Sign in</a></Button>
          </>
        ) : error && !client ? (
          <>
            <h1 className="font-display text-xl font-semibold">Can’t connect this application</h1>
            <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>
          </>
        ) : !client ? <Loader2 className="animate-spin text-muted-foreground" /> : (
          <>
            <h1 className="font-display text-xl font-semibold"><span className="text-accent">{client.name}</span> wants access to your account</h1>
            <p className="mt-2 text-sm text-muted-foreground">Signed in as <strong>{user.username}</strong>. It will be able to:</p>
            <ul className="mt-4 space-y-2 text-sm">
              {scopes.map(s => (
                <li key={s} className="flex items-start gap-2"><Check size={15} className="mt-0.5 shrink-0 text-accent" />{SCOPE_TEXT[s] ?? s}</li>
              ))}
            </ul>
            <p className="mt-4 text-xs text-muted-foreground">
              It cannot see your password, secrets, billing or AI keys. You can disconnect it any time in Settings → AI and API access.
            </p>
            {!user.email_verified && <p className="mt-3 text-sm text-destructive">Verify your email address before connecting applications.</p>}
            {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
            <div className="mt-6 grid grid-cols-2 gap-3">
              <Button variant="outline" disabled={busy} onClick={() => void decide(false)}>Deny</Button>
              <Button disabled={busy || !user.email_verified} onClick={() => void decide(true)}>
                {busy && <Loader2 className="animate-spin" />} Allow
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

import { createFileRoute, Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, MonitorSmartphone } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { Button } from '@/components/ui/button';
import { BrandMark } from '@/components/svg';

export const Route = createFileRoute('/device')({ component: DeviceSignIn });

type Pending = { code: string; client: { name: string }; scopes: string[]; allScopes: Record<string, string> };

/**
 * Device sign-in (RFC 8628): an app (e.g. the Biswa MCP connector in Claude
 * Desktop or a terminal) shows a link + code; the user approves it here and the
 * app picks up its token automatically — nothing to copy back.
 */
function DeviceSignIn() {
  const { user, loading } = useAuth();
  const initial = new URLSearchParams(window.location.search).get('code') ?? '';
  const [code, setCode] = useState(initial);
  const [pending, setPending] = useState<Pending | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<'approved' | 'denied' | null>(null);

  const lookup = async (value: string) => {
    setBusy(true); setError('');
    try {
      const r = await fetch(`/api/oauth/device?code=${encodeURIComponent(value)}`, { credentials: 'include' });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Invalid code');
      setPending(d); setChosen(d.scopes); setCode(d.code);
    } catch (e) { setPending(null); setError(e instanceof Error ? e.message : 'Invalid code'); }
    finally { setBusy(false); }
  };
  useEffect(() => { if (user && initial) void lookup(initial); }, [user]); // eslint-disable-line react-hooks/exhaustive-deps

  const decide = async (approve: boolean) => {
    setBusy(true); setError('');
    try {
      const r = await fetch('/api/oauth/device', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, approve, ...(approve ? { scopes: chosen } : {}) }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Could not complete sign-in');
      setDone(approve ? 'approved' : 'denied');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not complete sign-in'); }
    finally { setBusy(false); }
  };

  const next = `/device${initial ? `?code=${encodeURIComponent(initial)}` : ''}`;
  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 pb-16 pt-28">
      <div className="rounded-2xl border border-border bg-card p-7 shadow-sm">
        <div className="mb-5 flex items-center gap-3"><BrandMark size={36} /><MonitorSmartphone size={18} className="text-muted-foreground" /></div>
        {loading ? <Loader2 className="animate-spin text-muted-foreground" /> : !user ? (
          <>
            <h1 className="font-display text-xl font-semibold">Sign in to connect your app</h1>
            <p className="mt-2 text-sm text-muted-foreground">Sign in once; your app will be connected automatically.</p>
            <Button asChild className="mt-5 w-full"><a href={`/login?next=${encodeURIComponent(next)}`}>Sign in</a></Button>
          </>
        ) : done ? (
          <div className="text-center">
            <CheckCircle2 className={`mx-auto mb-3 ${done === 'approved' ? 'text-emerald-500' : 'text-muted-foreground'}`} size={40} />
            <h1 className="font-display text-xl font-semibold">{done === 'approved' ? 'Connected!' : 'Request denied'}</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {done === 'approved' ? 'Go back to your app — it has signed in automatically. You can close this tab.' : 'The app was not given access.'}
            </p>
            <Button asChild variant="outline" className="mt-5"><Link to="/settings">Manage connected apps</Link></Button>
          </div>
        ) : !pending ? (
          <form onSubmit={e => { e.preventDefault(); void lookup(code); }}>
            <h1 className="font-display text-xl font-semibold">Enter the code from your app</h1>
            <p className="mt-2 text-sm text-muted-foreground">It looks like <span className="font-mono">ABCD-EFGH</span>.</p>
            <input autoFocus value={code} onChange={e => setCode(e.target.value.toUpperCase())} maxLength={9} placeholder="XXXX-XXXX" aria-label="Code"
              className="mt-4 w-full rounded-lg border border-input bg-background px-3 py-3 text-center font-mono text-2xl tracking-[0.3em] outline-none focus:border-accent" />
            {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
            <Button className="mt-4 w-full" disabled={busy || code.replace(/\W/g, '').length < 8}>{busy && <Loader2 className="animate-spin" />} Continue</Button>
          </form>
        ) : (
          <>
            <h1 className="font-display text-xl font-semibold"><span className="text-accent">{pending.client.name}</span> wants to connect</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Code <span className="font-mono font-semibold text-foreground">{pending.code}</span> · signed in as <strong>{user.username}</strong>.
              Only approve if this code is shown in your own app.
            </p>
            <fieldset className="mt-4 space-y-1">
              <legend className="mb-1 text-sm font-medium">Allow it to:</legend>
              {Object.entries(pending.allScopes).map(([s, text]) => (
                <label key={s} className="flex cursor-pointer items-start gap-2 py-0.5 text-sm">
                  <input type="checkbox" className="mt-1" checked={chosen.includes(s)} onChange={e => setChosen(c => e.target.checked ? [...new Set([...c, s])] : c.filter(x => x !== s))} />
                  <span>{text}{s.endsWith(':publish') && <span className="ml-1 text-xs text-amber-600">(public)</span>}</span>
                </label>
              ))}
            </fieldset>
            {!user.email_verified && <p className="mt-3 text-sm text-destructive">Verify your email address before connecting apps.</p>}
            {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
            <div className="mt-6 grid grid-cols-2 gap-3">
              <Button variant="outline" disabled={busy} onClick={() => void decide(false)}>Deny</Button>
              <Button disabled={busy || !chosen.length || !user.email_verified} onClick={() => void decide(true)}>{busy && <Loader2 className="animate-spin" />} Approve</Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

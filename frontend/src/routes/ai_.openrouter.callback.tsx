import { createFileRoute, Link } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';

export const Route = createFileRoute('/ai_/openrouter/callback')({ component: OpenRouterCallback });

/** OpenRouter sends the user back here with ?code&state; the server swaps the code for their key. */
function OpenRouterCallback() {
  const [state, setState] = useState<{ status: 'working' | 'ok' | 'error'; text: string }>({ status: 'working', text: 'Connecting your OpenRouter account…' });
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code'), st = params.get('state');
    // Drop the one-time code from the address bar and history.
    window.history.replaceState(null, '', '/ai/openrouter/callback');
    if (!code || !st) { setState({ status: 'error', text: 'OpenRouter did not send a sign-in code — you may have cancelled. Try again from AI Settings.' }); return; }
    fetch('/api/ai/openrouter/finish', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, state: st }) })
      .then(async r => { const d = await r.json().catch(() => ({}));
        setState(r.ok ? { status: 'ok', text: `Connected. AI now runs on your OpenRouter account (model: ${d.model}).` } : { status: 'error', text: d.error || 'Sign-in failed. Try again.' }); })
      .catch(() => setState({ status: 'error', text: 'Network error. Try again.' }));
  }, []);
  const Icon = state.status === 'working' ? Loader2 : state.status === 'ok' ? CheckCircle2 : XCircle;
  return (
    <div className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center px-4 text-center">
      <Icon size={44} className={state.status === 'working' ? 'animate-spin text-accent' : state.status === 'ok' ? 'text-emerald-500' : 'text-destructive'} />
      <h1 className="mt-4 font-display text-2xl font-semibold">Sign in with OpenRouter</h1>
      <p role="status" className="mt-2 text-muted-foreground">{state.text}</p>
      {state.status !== 'working' && <Button asChild className="mt-6"><Link to="/ai">Back to AI Settings</Link></Button>}
    </div>
  );
}

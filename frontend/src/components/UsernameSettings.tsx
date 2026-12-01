import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import { request, errorMessage } from '@/lib/api';
import { Button } from '@/components/ui/button';
export function UsernameSettings() {
  const { user, refresh } = useAuth();
  const [username, setUsername] = useState(user?.username || ''), [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  return <form className="mb-5 space-y-2 rounded border p-4" onSubmit={e => { e.preventDefault(); setBusy(true); setMessage(''); void request('/api/settings/username', { method: 'PUT', body: JSON.stringify({ username }) })
    .then(async () => { await refresh(); setMessage('Username changed. Use your new username or email next time you sign in.'); }).catch(e => setMessage(errorMessage(e))).finally(() => setBusy(false)); }}>
    <label className="block">Username<input required className="mt-1 w-full rounded border bg-background p-2" value={username} pattern="[a-zA-Z0-9_.-]{3,30}" onChange={e => setUsername(e.target.value)} /></label>
    <p className="text-sm text-muted-foreground">Changing your username does not change notebook or artifact URLs.</p><Button disabled={busy}>Update username</Button>{message && <p role="status">{message}</p>}
  </form>;
}

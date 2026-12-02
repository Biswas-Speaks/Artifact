import { createFileRoute, Link } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Clock, Loader2, Mail, MapPin, Phone, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth';
import { useTurnstile } from '@/hooks/use-turnstile';
import { BUSINESS } from '@/lib/business';
import { LEGAL_LINKS } from '@/components/legal/LegalPage';

export const Route = createFileRoute('/contact')({ component: ContactPage });

const TOPICS = [
  ['general', 'General question'], ['billing', 'Billing or payments'], ['refund', 'Refund request'],
  ['technical', 'Technical problem'], ['abuse', 'Report abuse'], ['privacy', 'Privacy or data request'],
  ['partnership', 'Partnership or press'],
] as const;

const field = 'mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-base outline-none focus:border-accent focus:ring-2 focus:ring-accent/30 sm:text-sm';

function ContactPage() {
  const { user } = useAuth();
  const [form, setForm] = useState({ name: '', email: '', topic: 'general', message: '', company_site: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState<string | null>(null);
  const captchaRef = useRef<HTMLDivElement>(null);
  const captcha = useTurnstile(captchaRef, !sent);

  useEffect(() => { document.title = `Contact — ${BUSINESS.brand}`; }, []);
  useEffect(() => {
    const topic = new URLSearchParams(window.location.search).get('topic');
    if (topic && TOPICS.some(([id]) => id === topic)) setForm(f => ({ ...f, topic }));
  }, []);
  useEffect(() => {
    if (user) setForm(f => ({ ...f, name: f.name || user.full_name || user.username, email: f.email || user.email }));
  }, [user]);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm(f => ({ ...f, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const token = captcha.getToken();
    if (captcha.required && !token) { setError('Please complete the verification check.'); return; }
    setBusy(true);
    try {
      const res = await fetch('/api/contact', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, turnstileToken: token }),
      });
      const data = await res.json().catch(() => ({})) as { error?: string; reference?: string };
      if (!res.ok) { setError(data.error || 'Could not send your message. Please email us instead.'); captcha.reset(); return; }
      setSent(data.reference || 'sent');
    } catch {
      setError('Could not reach the server. Check your connection, or email us instead.');
    } finally { setBusy(false); }
  };

  return (
    <div className="min-h-screen pb-24 pt-28">
      <div className="mx-auto grid max-w-6xl gap-10 px-5 sm:px-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <main className="min-w-0">
          <h1 className="font-display text-3xl font-bold sm:text-4xl">Contact us</h1>
          <p className="mt-2 max-w-xl text-muted-foreground">Questions, billing, refunds, a problem with your site, or something to report. A real person reads every message, and we usually reply within 2 working days.</p>

          {sent ? (
            <div role="status" className="mt-8 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-6">
              <CheckCircle2 className="text-emerald-500" />
              <h2 className="mt-2 font-display text-xl font-semibold">Message sent</h2>
              <p className="mt-1 text-sm text-muted-foreground">Thanks, {form.name.split(' ')[0]}. We'll reply to <b className="text-foreground">{form.email}</b>.{sent !== 'sent' && <> Your reference is <b className="font-mono text-foreground">{sent}</b>.</>}</p>
              <Button className="mt-4" variant="outline" onClick={() => { setSent(null); setForm(f => ({ ...f, message: '' })); }}>Send another message</Button>
            </div>
          ) : (
            <form onSubmit={e => void submit(e)} className="mt-8 max-w-xl space-y-5" noValidate>
              <div className="grid gap-5 sm:grid-cols-2">
                <div>
                  <label htmlFor="c-name" className="text-sm font-medium">Your name</label>
                  <input id="c-name" required maxLength={80} autoComplete="name" value={form.name} onChange={set('name')} className={field} />
                </div>
                <div>
                  <label htmlFor="c-email" className="text-sm font-medium">Email for our reply</label>
                  <input id="c-email" type="email" required maxLength={254} autoComplete="email" value={form.email} onChange={set('email')} className={field} />
                </div>
              </div>
              <div>
                <label htmlFor="c-topic" className="text-sm font-medium">What is it about?</label>
                <select id="c-topic" value={form.topic} onChange={set('topic')} className={field}>
                  {TOPICS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </select>
                {(form.topic === 'billing' || form.topic === 'refund') && (
                  <p className="mt-1.5 text-xs text-muted-foreground">Include the payment reference from your <Link to="/billing" className="text-accent hover:underline">Billing</Link> page so we can find it quickly.</p>
                )}
              </div>
              <div>
                <label htmlFor="c-message" className="text-sm font-medium">Message</label>
                <textarea id="c-message" required minLength={10} maxLength={4000} rows={7} value={form.message} onChange={set('message')} className={`${field} resize-y`} />
                <p className="mt-1 text-right text-xs text-muted-foreground">{form.message.length}/4000</p>
              </div>
              {/* Honeypot: hidden from people and screen readers; bots fill it. */}
              <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
                <label htmlFor="c-site">Leave this empty</label>
                <input id="c-site" tabIndex={-1} autoComplete="off" value={form.company_site} onChange={set('company_site')} />
              </div>
              <div ref={captchaRef} />
              {captcha.error && <p className="text-sm text-destructive">{captcha.error}</p>}
              {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
              <Button type="submit" disabled={busy} className="w-full sm:w-auto">
                {busy ? <Loader2 className="animate-spin" /> : <Send size={16} />} {busy ? 'Sending…' : 'Send message'}
              </Button>
              <p className="text-xs text-muted-foreground">We use what you send only to reply. See the <Link to="/privacy" className="text-accent hover:underline">Privacy Policy</Link>.</p>
            </form>
          )}
        </main>

        <aside className="space-y-4">
          <div className="rounded-2xl border border-border bg-card p-5">
            <h2 className="font-display text-lg font-semibold">Other ways to reach us</h2>
            <ul className="mt-4 space-y-4 text-sm">
              <li className="flex gap-3"><Mail size={18} className="mt-0.5 shrink-0 text-accent" />
                <div><p className="font-medium">Email</p><a href={`mailto:${BUSINESS.email}`} className="text-muted-foreground hover:text-foreground">{BUSINESS.email}</a></div></li>
              {BUSINESS.phone && <li className="flex gap-3"><Phone size={18} className="mt-0.5 shrink-0 text-accent" />
                <div><p className="font-medium">Phone</p><a href={`tel:${BUSINESS.phone.replace(/[^\d+]/g, '')}`} className="text-muted-foreground hover:text-foreground">{BUSINESS.phone}</a></div></li>}
              <li className="flex gap-3"><Clock size={18} className="mt-0.5 shrink-0 text-accent" />
                <div><p className="font-medium">Support hours</p><p className="text-muted-foreground">{BUSINESS.supportHours}</p></div></li>
              {BUSINESS.address.length > 0 && <li className="flex gap-3"><MapPin size={18} className="mt-0.5 shrink-0 text-accent" />
                <div><p className="font-medium">{BUSINESS.legalName || 'Address'}</p><address className="not-italic text-muted-foreground">{BUSINESS.address.map(l => <span key={l} className="block">{l}</span>)}</address></div></li>}
            </ul>
          </div>
          <div className="rounded-2xl border border-border p-5">
            <h2 className="text-sm font-semibold">Policies</h2>
            <ul className="mt-3 space-y-1.5 text-sm">
              {LEGAL_LINKS.filter(l => l.to !== '/contact').map(l => (
                <li key={l.to}><Link to={l.to} className="text-muted-foreground hover:text-foreground">{l.label}</Link></li>
              ))}
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}

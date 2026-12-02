import { useEffect, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { BUSINESS } from '@/lib/business';

export interface LegalSection { id: string; title: string; body: ReactNode }

export const LEGAL_LINKS = [
  { to: '/terms', label: 'Terms of Service' },
  { to: '/privacy', label: 'Privacy Policy' },
  { to: '/payment-terms', label: 'Payment Terms' },
  { to: '/refund', label: 'Refunds & Cancellation' },
  { to: '/shipping', label: 'Shipping & Delivery' },
  { to: '/contact', label: 'Contact' },
] as const;

/**
 * Shared layout for policy pages: title, summary box, section links (sticky on
 * wide screens, a wrapping row on phones), numbered sections and links to the
 * other policies. Section ids make every heading linkable.
 */
export function LegalPage({ title, summary, sections, current }: {
  title: string; summary: ReactNode; sections: LegalSection[]; current: string;
}) {
  useEffect(() => { document.title = `${title} — ${BUSINESS.brand}`; }, [title]);
  return (
    <div className="min-h-screen pb-24 pt-28">
      <div className="mx-auto grid max-w-6xl gap-10 px-5 sm:px-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        <aside className="lg:sticky lg:top-28 lg:self-start">
          <p className="mb-2 text-xs font-medium text-muted-foreground">On this page</p>
          <nav aria-label="Sections" className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm lg:flex-col">
            {sections.map((s, i) => (
              <a key={s.id} href={`#${s.id}`} className="text-muted-foreground hover:text-foreground">{i + 1}. {s.title}</a>
            ))}
          </nav>
        </aside>
        <main className="min-w-0 max-w-3xl">
          <h1 className="font-display text-3xl font-bold leading-tight sm:text-4xl" style={{ textWrap: 'balance' }}>{title}</h1>
          <p className="mt-2 text-sm text-muted-foreground">Effective {BUSINESS.policiesUpdated}</p>
          <div className="mt-6 rounded-2xl border border-accent/30 bg-accent/5 p-5 text-[15px] leading-relaxed">
            <p className="mb-1 text-sm font-semibold text-foreground">In short</p>
            {summary}
          </div>
          <div className="legal-body mt-10 space-y-10 text-[15px] leading-relaxed text-muted-foreground">
            {sections.map((s, i) => (
              <section key={s.id} id={s.id} className="scroll-mt-28">
                <h2 className="font-display text-xl font-semibold text-foreground">
                  <a href={`#${s.id}`} className="hover:underline">{i + 1}. {s.title}</a>
                </h2>
                <div className="mt-3 space-y-3">{s.body}</div>
              </section>
            ))}
          </div>
          <nav aria-label="Other policies" className="mt-16 flex flex-wrap gap-2 border-t border-border pt-6">
            {LEGAL_LINKS.filter(l => l.to !== current).map(l => (
              <Link key={l.to} to={l.to} className="rounded-full border border-border px-3 py-1.5 text-sm text-muted-foreground hover:border-accent/50 hover:text-foreground">{l.label}</Link>
            ))}
          </nav>
        </main>
      </div>
    </div>
  );
}

/** Contact block reused by several policies; hides fields not filled in. */
export function ContactDetails() {
  return (
    <ul className="list-none space-y-1 pl-0">
      {BUSINESS.legalName && <li><b className="text-foreground">Operator:</b> {BUSINESS.legalName}</li>}
      <li><b className="text-foreground">Email:</b> <a className="text-accent hover:underline" href={`mailto:${BUSINESS.email}`}>{BUSINESS.email}</a></li>
      {BUSINESS.phone && <li><b className="text-foreground">Phone:</b> <a className="text-accent hover:underline" href={`tel:${BUSINESS.phone.replace(/[^\d+]/g, '')}`}>{BUSINESS.phone}</a></li>}
      {BUSINESS.address.length > 0 && <li><b className="text-foreground">Address:</b> {BUSINESS.address.join(', ')}</li>}
      <li><b className="text-foreground">Contact form:</b> <Link to="/contact" className="text-accent hover:underline">biswa.io/contact</Link></li>
    </ul>
  );
}

export const Ul = ({ children }: { children: ReactNode }) => <ul className="list-disc space-y-1.5 pl-5">{children}</ul>;
export const B = ({ children }: { children: ReactNode }) => <b className="font-semibold text-foreground">{children}</b>;

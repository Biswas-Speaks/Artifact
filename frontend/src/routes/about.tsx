import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";
import { AboutBlock } from "@/components/AboutBlock";
import { Link } from "@tanstack/react-router";
import { ContactDetails, LEGAL_LINKS } from "@/components/legal/LegalPage";
import { BUSINESS } from "@/lib/business";

export const Route = createFileRoute("/about")({
  component: About,
});

function About() {
  useEffect(() => {
    document.title = "About — Biswa Artifacts";
  }, []);

  return (
    <div className="pt-16">
      <AboutBlock />
      <section className="mx-auto max-w-6xl px-5 pb-24 sm:px-6">
        <div className="grid gap-8 rounded-3xl border border-border bg-card p-6 sm:p-10 md:grid-cols-3">
          <div className="md:col-span-2">
            <h2 className="font-display text-2xl font-semibold">What we do</h2>
            <p className="mt-3 text-muted-foreground">{BUSINESS.brand} is a studio for making things on the web: build HTML, CSS and JavaScript pages with or without AI, draw diagrams, write notes, and publish them on your own <b className="text-foreground">yourname.biswa.io</b> address in one click. Connect AI assistants through MCP or API tokens and let them build with you.</p>
            <p className="mt-3 text-muted-foreground">There's a free plan to start. Paid plans are simple 30-day passes, paid in rupees through Razorpay, with <b className="text-foreground">no automatic renewal</b>: you only pay when you choose to.</p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Link to="/pricing" className="rounded-full bg-foreground px-4 py-2 text-sm font-semibold text-background hover:opacity-85">See plans</Link>
              <Link to="/contact" className="rounded-full border border-border px-4 py-2 text-sm hover:border-accent/50">Contact us</Link>
            </div>
          </div>
          <div>
            <h2 className="font-display text-lg font-semibold">Company</h2>
            <div className="mt-3 text-sm text-muted-foreground"><ContactDetails /></div>
            <ul className="mt-4 space-y-1 text-sm">
              {LEGAL_LINKS.filter(l => l.to !== "/contact").map(l => (
                <li key={l.to}><Link to={l.to} className="text-muted-foreground hover:text-foreground">{l.label}</Link></li>
              ))}
            </ul>
          </div>
        </div>
        <div className="mt-10 border-t border-border pt-6 text-xs text-muted-foreground">
          <h2 className="font-display text-sm font-semibold text-foreground">Open-source credits</h2>
          <p className="mt-2 max-w-3xl">
            Neronote's rich editor is built on <a className="underline hover:text-foreground" href="https://github.com/toeverything/blocksuite" target="_blank" rel="noreferrer">BlockSuite</a> and
            the <a className="underline hover:text-foreground" href="https://github.com/toeverything/AFFiNE" target="_blank" rel="noreferrer">AFFiNE</a> theme by toeverything, licensed under MPL-2.0.
            Icons by <a className="underline hover:text-foreground" href="https://lucide.dev" target="_blank" rel="noreferrer">Lucide</a> (ISC).
          </p>
        </div>
      </section>
    </div>
  );
}

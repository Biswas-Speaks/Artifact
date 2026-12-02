import type { ReactNode } from 'react';
import { Avatar } from '@/components/profile/Avatar';
import { Link, useNavigate } from '@tanstack/react-router';
import {
  ArrowLeft, Bot, CreditCard, Files, Image, KeyRound, Layers,
  LogOut, NotebookPen, Pencil, Send, Settings, ShieldCheck, Workflow,
} from 'lucide-react';
import { BrandMark, UsageGauge } from '@/components/svg';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth';
import { useEffect, useState } from 'react';
import { LifecycleBanner, type Lifecycle } from '@/components/billing/LifecycleBanner';

// ── Usage (mirrors GET /api/usage) ───────────────────────────────────────
interface UsageData {
  plan:       { id: string; active: boolean };
  published:  { used: number; max: number };
  artifacts:  { used: number; max: number };
  diagrams:   { used: number; max: number };
  images:     { used: number; max: number; usedBytes: number; maxBytes: number };
  files:      { usedBytes: number; maxBytes: number };
  lifecycle?: Lifecycle;
}

function fmtBytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(mb >= 10240 ? 0 : 1)} GB`;
  return mb < 0.1 ? '0 MB' : mb < 10 ? `${mb.toFixed(1)} MB` : `${Math.round(mb)} MB`;
}

// ── Studio tabs ────────────────────────────────────────────────────────────
export const STUDIO_TABS = [
  { to: '/artifacts', title: 'All',       heading: 'My artifacts', icon: Layers,      group: 'artifacts' },
  { to: '/published', title: 'Published', heading: 'Published',    icon: Send,        group: 'artifacts' },
  { to: '/drafts',    title: 'Drafts',    heading: 'Drafts',       icon: Pencil,      group: 'artifacts' },
  { to: '/images',    title: 'Images',    heading: 'Images',       icon: Image,       group: 'media'     },
  { to: '/files',     title: 'Files',     heading: 'Files',        icon: Files,       group: 'media'     },
  { to: '/notes',     title: 'Notes',     heading: 'My notebooks', icon: NotebookPen, group: 'create'    },
  { to: '/diagrams',  title: 'Diagrams',  heading: 'Diagrams',     icon: Workflow,    group: 'create'    },
  { to: '/settings',  title: 'Settings',  heading: 'Settings',     icon: Settings,    group: 'account'   },
  { to: '/billing',   title: 'Billing',   heading: 'Billing',      icon: CreditCard,  group: 'account'   },
  { to: '/secrets',   title: 'Secrets',   heading: 'Secret Keeper', icon: KeyRound,    group: 'account'   },
  { to: '/ai',        title: 'AI',        heading: 'AI Settings',  icon: Bot,         group: 'account'   },
  { to: '/admin',     title: 'Admin',     heading: 'Admin',        icon: ShieldCheck, group: 'admin'     },
] as const;

type StudioTab = typeof STUDIO_TABS[number];

export function StudioShell({ view, children }: { view: string; children: ReactNode }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [usage, setUsage] = useState<UsageData | null>(null);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    fetch('/api/usage', { credentials: 'include' })
      .then(r => (r.ok ? r.json() : null))
      .then((d: UsageData | null) => { if (!cancelled && d) setUsage(d); })
      .catch(() => { /* meters are optional */ });
    return () => { cancelled = true; };
  }, [user]);

  const handleLogout = async () => {
    await logout();
    void navigate({ to: '/' });
  };

  const navLink = (tab: StudioTab, indent: boolean) => (
    <Button
      key={tab.to}
      asChild
      variant="ghost"
      className={`studio-nav-link ${indent ? 'lg:pl-7' : ''} ${tab.to === `/${view}` ? 'studio-nav-active' : ''}`}
    >
      <Link to={tab.to} aria-current={tab.to === `/${view}` ? 'page' : undefined}>
        <tab.icon size={16} />
        <span>{tab.title}</span>
      </Link>
    </Button>
  );

  const artifactTabs = STUDIO_TABS.filter(t => t.group === 'artifacts');
  const createTabs   = STUDIO_TABS.filter(t => t.group === 'create');
  const mediaTabs    = STUDIO_TABS.filter(t => t.group === 'media');
  const accountTabs  = STUDIO_TABS.filter(t => t.group === 'account');
  const adminTabs    = STUDIO_TABS.filter(t => t.group === 'admin');

  return (
    <div className="studio-shell mx-auto max-w-[1440px] px-4 pb-24 pt-28 sm:px-6">
      <aside className="studio-sidebar flex flex-col border-border lg:border-r">

        {/* Brand */}
        <div className="mb-8 hidden items-center gap-3 lg:flex">
          <BrandMark size={36} />
          <div className="min-w-0">
            <p className="font-display text-lg font-semibold leading-none">
              Studio<span className="text-shape-coral">.</span>
            </p>
            {user && (
              <p className="mt-1 truncate font-mono text-[10px] text-muted-foreground">
                {user.username.toUpperCase()}
              </p>
            )}
          </div>
          {user && (
            <Link to="/settings" aria-label="Your profile" title={user.full_name || user.username} className="ml-auto rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
              <Avatar user={user} size={32} />
            </Link>
          )}
        </div>

        {/* Navigation */}
        <nav aria-label="Studio navigation" className="studio-navigation">
          <p className="hidden px-3 pb-1 font-mono text-[10px] text-muted-foreground lg:block">ARTIFACTS</p>
          {artifactTabs.map(t => navLink(t, false))}

          <p className="hidden px-3 pb-1 pt-4 font-mono text-[10px] text-muted-foreground lg:block">CREATE</p>
          {createTabs.map(t => navLink(t, false))}

          <p className="hidden px-3 pb-1 pt-4 font-mono text-[10px] text-muted-foreground lg:block">MEDIA</p>
          {mediaTabs.map(t => navLink(t, false))}

          <p className="hidden px-3 pb-1 pt-4 font-mono text-[10px] text-muted-foreground lg:block">ACCOUNT</p>
          {accountTabs.map(t => navLink(t, false))}

          {user?.role === 'admin' && (
            <>
              <p className="hidden px-3 pb-1 pt-4 font-mono text-[10px] text-muted-foreground lg:block">ADMIN</p>
              {adminTabs.map(t => navLink(t, false))}
            </>
          )}
        </nav>

        {/* Usage gauges */}
        {usage && (
          <section aria-label="Plan usage" className="mt-6 hidden rounded-xl border border-border bg-secondary/30 p-3 lg:block">
            <div className="mb-3 flex items-center justify-between">
              <p className="font-mono text-[10px] text-muted-foreground">USAGE</p>
              <Link to="/pricing" className="rounded-full bg-background px-2 py-0.5 font-mono text-[10px] uppercase text-muted-foreground hover:text-foreground">
                {usage.plan.active ? usage.plan.id.replace('_', ' ') : 'Free'}
              </Link>
            </div>
            <div className="grid gap-3">
              <UsageGauge label="Artifacts" used={usage.artifacts.used} max={usage.artifacts.max} display={`${usage.artifacts.used} of ${usage.artifacts.max}`} />
              <UsageGauge label="Published" used={usage.published.used} max={usage.published.max} display={`${usage.published.used} of ${usage.published.max}`} />
              <UsageGauge label="Images" used={usage.images.usedBytes} max={usage.images.maxBytes} display={`${fmtBytes(usage.images.usedBytes)} of ${fmtBytes(usage.images.maxBytes)}`} />
              <UsageGauge label="Files" used={usage.files.usedBytes} max={usage.files.maxBytes} display={`${fmtBytes(usage.files.usedBytes)} of ${fmtBytes(usage.files.maxBytes)}`} />
            </div>
          </section>
        )}

        {/* Bottom actions */}
        <div className="mt-auto hidden pt-6 lg:block">
          <Button asChild variant="ghost" className="w-full justify-start text-muted-foreground">
            <Link to="/"><ArrowLeft />Back to gallery</Link>
          </Button>
          {user && (
            <Button variant="ghost" className="w-full justify-start text-muted-foreground" onClick={() => void handleLogout()}>
              <LogOut />Sign out
            </Button>
          )}
        </div>
      </aside>

      <section className="studio-content min-w-0">
        <LifecycleBanner lifecycle={usage?.lifecycle} />
        {children}
      </section>
    </div>
  );
}

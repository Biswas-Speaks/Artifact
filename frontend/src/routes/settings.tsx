import { ApiTokens } from '@/components/ApiTokens';
import { PageLoader } from "@/components/loading/BrandLoader";
import { AiConnections } from '@/components/AiConnections';
import { UsernameSettings } from '@/components/UsernameSettings';
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Check, KeyRound, Loader2, User, CreditCard, Crown, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { StudioShell } from "@/components/StudioShell";
import { AvatarEditor } from "@/components/profile/AvatarEditor";

export const Route = createFileRoute("/settings")({
  component: SettingsPage,
});

async function apiFetch<T>(path: string, opts?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(opts?.headers ?? {}) },
    ...opts,
  });
  return res.json() as Promise<T>;
}

interface SubInfo {
  planId: string;
  active: boolean;
  expiresAt: string | null;
  watermarkExempt: boolean;
  usage: { diagrams: number; artifacts: number; published: number; images: number; imageBytes: number; fileBytes: number };
  limits: { diagrams: number; artifacts: number; published: number; images: number; imageMB: number; fileMB: number };
}

function fmtMB(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb < 1 ? '0 MB' : mb < 10 ? `${mb.toFixed(1)} MB` : `${Math.round(mb)} MB`;
}

function UsageBar({ label, used, max, unit }: { label: string; used: number; max: number; unit?: 'bytes' | 'count' }) {
  const pct = max > 0 ? Math.min(100, Math.round((used / max) * 100)) : 0;
  const displayUsed = unit === 'bytes' ? fmtMB(used) : used;
  const displayMax = unit === 'bytes' ? fmtMB(max) : max;
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs text-muted-foreground">
        <span>{label}</span>
        <span>{displayUsed} / {displayMax}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-secondary">
        <div className={`h-full rounded-full ${pct >= 80 ? 'bg-amber-500' : 'bg-accent'}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function SettingsPage() {
  const { user, loading, refresh } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!loading && !user) void navigate({ to: "/login" });
    document.title = "Settings — Biswa Artifacts";
  }, [user, loading, navigate]);

  /* ── Subscription tracking ──────────────────────────────────────────── */
  const [sub, setSub] = useState<SubInfo | null>(null);
  const [subLoading, setSubLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    apiFetch<SubInfo>("/api/subscriptions/current")
      .then(setSub)
      .catch(() => {})
      .finally(() => setSubLoading(false));
  }, [user]);

  /* ── Profile form ──────────────────────────────────────────────────── */
  const [fullName, setFullName]   = useState("");
  const [email, setEmail]         = useState("");
  const [details, setDetails] = useState({ bio: "", phone: "", company: "", location: "", website: "" });
  const setDetail = (k: keyof typeof details) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setDetails(d => ({ ...d, [k]: e.target.value }));
  const [profileMsg, setProfileMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    if (user) {
      setFullName(user.full_name); setEmail(user.email);
      setDetails({ bio: user.bio ?? "", phone: user.phone ?? "", company: user.company ?? "", location: user.location ?? "", website: user.website ?? "" });
    }
  }, [user]);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileMsg(null);
    const res = await apiFetch<{ error?: string; id?: string }>("/api/settings/profile", {
      method: "PUT",
      body: JSON.stringify({ full_name: fullName, email, ...details }),
    });
    setSavingProfile(false);
    if (res.error) setProfileMsg({ ok: false, text: res.error });
    else { setProfileMsg({ ok: true, text: "Profile updated." }); void refresh(); }
  };

  /* ── Password form ─────────────────────────────────────────────────── */
  const [currentPw, setCurrentPw]   = useState("");
  const [newPw, setNewPw]           = useState("");
  const [confirmPw, setConfirmPw]   = useState("");
  const [pwMsg, setPwMsg]           = useState<{ ok: boolean; text: string } | null>(null);
  const [savingPw, setSavingPw]     = useState(false);

  const savePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPw !== confirmPw) { setPwMsg({ ok: false, text: "Passwords do not match." }); return; }
    if (newPw.length < 8)   { setPwMsg({ ok: false, text: "Password must be at least 8 characters." }); return; }
    setSavingPw(true);
    setPwMsg(null);
    const res = await apiFetch<{ ok?: boolean; error?: string }>("/api/settings/password", {
      method: "PUT",
      body: JSON.stringify({ current_password: currentPw, new_password: newPw }),
    });
    setSavingPw(false);
    if (res.error) setPwMsg({ ok: false, text: res.error });
    else { setPwMsg({ ok: true, text: "Password changed successfully." }); setCurrentPw(""); setNewPw(""); setConfirmPw(""); }
  };

  if (loading || !user) return <PageLoader />;

  const planName = sub?.planId ? sub.planId.replace(/_/g, " ") : "free";
  const planNameCap = planName.charAt(0).toUpperCase() + planName.slice(1);

  return (
    <StudioShell view="settings">
      <h1 className="font-display text-3xl font-semibold sm:text-4xl">Settings</h1>
      <p className="mt-2 text-sm text-muted-foreground">Manage your profile, subscription, and account security.</p>

      <div className="mt-10 grid gap-8 lg:grid-cols-2">
        {/* ── Subscription ─────────────────────────────────────────────── */}
        <section className="rounded-2xl border border-border bg-card p-6 lg:col-span-2">
          <div className="mb-5 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CreditCard size={18} className="text-accent" />
              <h2 className="font-display text-xl font-semibold">Subscription</h2>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => void navigate({ to: "/billing" })}>Billing & history</Button>
              <Button size="sm" onClick={() => void navigate({ to: "/pricing" })}>
                {sub?.active ? "Change plan" : "View plans"}
              </Button>
            </div>
          </div>

          {subLoading ? (
            <div className="flex justify-center py-6"><Loader2 className="animate-spin text-muted-foreground" /></div>
          ) : sub ? (
            <>
              <div className="mb-5 flex flex-wrap items-center gap-3">
                <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-medium ${
                  sub.active ? "bg-accent/15 text-accent" : "bg-secondary text-muted-foreground"
                }`}>
                  <Crown size={14} />
                  {planNameCap}
                </span>
                {sub.active && sub.expiresAt && (
                  <span className="text-sm text-muted-foreground">
                    Ends: {new Date(sub.expiresAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                  </span>
                )}
                {!sub.active && (
                  <span className="text-sm text-muted-foreground">Free tier — upgrade to remove watermarks and increase limits.</span>
                )}
                {sub.watermarkExempt && (
                  <span className="text-sm text-green-500">Watermark exempt</span>
                )}
              </div>

              {/* Usage meters */}
              <div className="grid gap-3 sm:grid-cols-3">
                <UsageBar label="Diagrams" used={sub.usage.diagrams} max={sub.limits.diagrams} unit="count" />
                <UsageBar label="Artifacts" used={sub.usage.artifacts} max={sub.limits.artifacts} unit="count" />
                <UsageBar label="Images" used={sub.usage.imageBytes} max={sub.limits.imageMB * 1024 * 1024} unit="bytes" />
                <UsageBar label="File storage" used={sub.usage.fileBytes} max={sub.limits.fileMB * 1024 * 1024} unit="bytes" />
                <UsageBar label="Published" used={sub.usage.published} max={sub.limits.published} unit="count" />
                <UsageBar label="Images count" used={sub.usage.images} max={sub.limits.images} unit="count" />
              </div>
            </>
          ) : (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <AlertCircle size={14} /> Could not load subscription info.
            </div>
          )}
        </section>

        {/* ── Profile ──────────────────────────────────────────────── */}
        <section className="rounded-2xl border border-border bg-card p-6">
          <div className="mb-5 flex items-center gap-2">
            <User size={18} className="text-accent" />
            <h2 className="font-display text-xl font-semibold">Profile</h2>
          </div>

          <div className="mb-6"><AvatarEditor user={user} onChanged={refresh} /></div>

          <form onSubmit={e => void saveProfile(e)} className="space-y-4">
            <div>
              <label className="text-sm font-medium">Username</label>
              <input
                value={user.username}
                disabled
                className="mt-1.5 w-full rounded-lg border border-input bg-secondary px-3 py-2.5 text-sm text-muted-foreground"
              />
              <p className="mt-1 text-xs text-muted-foreground">Change your username in the Username section below.</p>
            </div>
            <div>
              <label className="text-sm font-medium">Full name</label>
              <input
                value={fullName}
                onChange={e => setFullName(e.target.value)}
                maxLength={80}
                placeholder="Your full name"
                className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/30"
              />
            </div>
            <div>
              <label className="text-sm font-medium">Email address</label>
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                required
                className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/30"
              />
            </div>
            <div>
              <label htmlFor="p-bio" className="text-sm font-medium">About you <span className="font-normal text-muted-foreground">(optional)</span></label>
              <textarea id="p-bio" value={details.bio} onChange={setDetail("bio")} maxLength={280} rows={3}
                placeholder="A line or two about what you make"
                className="mt-1.5 w-full resize-y rounded-lg border border-input bg-background px-3 py-2.5 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/30" />
              <p className="mt-1 text-right text-xs text-muted-foreground">{details.bio.length}/280</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="p-phone" className="text-sm font-medium">Phone <span className="font-normal text-muted-foreground">(optional)</span></label>
                <input id="p-phone" type="tel" inputMode="tel" autoComplete="tel" value={details.phone} onChange={setDetail("phone")}
                  maxLength={24} placeholder="+91 98765 43210" className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/30" />
              </div>
              <div>
                <label htmlFor="p-company" className="text-sm font-medium">Company <span className="font-normal text-muted-foreground">(optional)</span></label>
                <input id="p-company" autoComplete="organization" value={details.company} onChange={setDetail("company")}
                  maxLength={80} className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/30" />
              </div>
              <div>
                <label htmlFor="p-location" className="text-sm font-medium">Location <span className="font-normal text-muted-foreground">(optional)</span></label>
                <input id="p-location" value={details.location} onChange={setDetail("location")}
                  maxLength={80} placeholder="City, country" className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/30" />
              </div>
              <div>
                <label htmlFor="p-website" className="text-sm font-medium">Website <span className="font-normal text-muted-foreground">(optional)</span></label>
                <input id="p-website" type="url" inputMode="url" autoComplete="url" value={details.website} onChange={setDetail("website")}
                  maxLength={200} placeholder="yoursite.com" className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/30" />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">Your phone number is private: only you and support can see it.</p>
            <div>
              <label className="text-sm font-medium">Role</label>
              <input
                value={user.role}
                disabled
                className="mt-1.5 w-full rounded-lg border border-input bg-secondary px-3 py-2.5 text-sm text-muted-foreground capitalize"
              />
            </div>

            {profileMsg && (
              <p className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
                profileMsg.ok
                  ? "border-green-500/30 bg-green-500/10 text-green-600 dark:text-green-400"
                  : "border-destructive/30 bg-destructive/10 text-destructive"
              }`}>
                {profileMsg.ok && <Check size={14} />}
                {profileMsg.text}
              </p>
            )}

            <Button type="submit" disabled={savingProfile} className="w-full">
              {savingProfile ? <Loader2 className="animate-spin" /> : null}
              {savingProfile ? "Saving…" : "Save profile"}
            </Button>
          </form>
        </section>

        {/* ── Password ─────────────────────────────────────────────── */}
        <section className="rounded-2xl border border-border bg-card p-6">
          <div className="mb-5 flex items-center gap-2">
            <KeyRound size={18} className="text-accent" />
            <h2 className="font-display text-xl font-semibold">Change password</h2>
          </div>

          <form onSubmit={e => void savePassword(e)} className="space-y-4">
            {!user.must_change_password && (
              <div>
                <label className="text-sm font-medium">Current password</label>
                <input
                  type="password"
                  value={currentPw}
                  onChange={e => setCurrentPw(e.target.value)}
                  required
                  placeholder="••••••••"
                  autoComplete="current-password"
                  className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/30"
                />
              </div>
            )}
            <div>
              <label className="text-sm font-medium">New password</label>
              <input
                type="password"
                value={newPw}
                onChange={e => setNewPw(e.target.value)}
                required
                minLength={8}
                placeholder="••••••••"
                autoComplete="new-password"
                className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/30"
              />
            </div>
            <div>
              <label className="text-sm font-medium">Confirm new password</label>
              <input
                type="password"
                value={confirmPw}
                onChange={e => setConfirmPw(e.target.value)}
                required
                placeholder="••••••••"
                autoComplete="new-password"
                className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/30"
              />
            </div>

            {pwMsg && (
              <p className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
                pwMsg.ok
                  ? "border-green-500/30 bg-green-500/10 text-green-600 dark:text-green-400"
                  : "border-destructive/30 bg-destructive/10 text-destructive"
              }`}>
                {pwMsg.ok && <Check size={14} />}
                {pwMsg.text}
              </p>
            )}

            <Button type="submit" disabled={savingPw} className="w-full">
              {savingPw ? <Loader2 className="animate-spin" /> : null}
              {savingPw ? "Saving…" : "Change password"}
            </Button>
          </form>
        </section>
      </div>

      {/* ── Username and API tokens ─────────────────────────────────────── */}
      <div className="mt-8 grid gap-8">
        <AiConnections />
        <UsernameSettings />
        <ApiTokens />
      </div>
    </StudioShell>
  );
}

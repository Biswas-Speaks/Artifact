import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { BrandLoader } from "@/components/loading/BrandLoader";
import { PageLoader } from "@/components/loading/BrandLoader";
import { EmptyState } from '@/components/svg';
import { useEffect, useState } from "react";
import { Loader2, Plus, Share2, Trash2, Workflow } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { StudioShell } from "@/components/StudioShell";

export const Route = createFileRoute("/diagrams")({ component: DiagramsPage });

interface DiagramMeta {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  node_count: number;
  share_enabled: boolean;
}

interface QuotaInfo {
  count: number;
  limit: number;
  plan: string;
  watermark: boolean;
  watermarkText: string;
}

async function apiFetch<T>(path: string, opts?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(opts?.headers ?? {}) },
    ...opts,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data as T;
}

function formatDate(iso: string) {
  const d = new Date(iso);
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function DiagramsPage() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const [diagrams, setDiagrams] = useState<DiagramMeta[]>([]);
  const [quota, setQuota] = useState<QuotaInfo | null>(null);
  const [fetching, setFetching] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    document.title = "Diagrams — Biswa Artifacts";
    if (!loading && !user) void navigate({ to: "/login" });
  }, [user, loading, navigate]);

  const loadData = async () => {
    setFetching(true);
    try {
      const [dRes, qRes] = await Promise.all([
        apiFetch<{ diagrams: DiagramMeta[] }>("/api/diagrams"),
        apiFetch<QuotaInfo>("/api/diagrams/quota"),
      ]);
      setDiagrams(dRes.diagrams ?? []);
      setQuota(qRes);
    } catch {
      setError("Failed to load diagrams");
    } finally {
      setFetching(false);
    }
  };

  useEffect(() => { if (user) void loadData(); }, [user]);

  const createDiagram = async () => {
    setCreating(true); setError("");
    try {
      const res = await apiFetch<{ id: string; error?: string }>("/api/diagrams", {
        method: "POST",
        body: JSON.stringify({ title: "Untitled diagram" }),
      });
      if (res.error) { setError(res.error); return; }
      void navigate({ to: '/diagram/$id', params: { id: res.id } });
    } catch {
      setError("Failed to create diagram");
    } finally {
      setCreating(false);
    }
  };

  const deleteDiagram = async (id: string) => {
    if (!confirm("Delete this diagram? This cannot be undone.")) return;
    try {
      await apiFetch(`/api/diagrams/${id}`, { method: "DELETE" });
      setDiagrams(prev => prev.filter(d => d.id !== id));
      void loadData();
    } catch { setError("Failed to delete diagram. Please retry."); }
  };

  if (loading || !user) return <PageLoader />;

  return (
    <StudioShell view="diagrams">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-display text-3xl font-semibold sm:text-4xl">Diagrams</h1>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            CCTV, IT infrastructure & networking diagram editor with engineering calculators.
          </p>
        </div>
        <Button onClick={() => void createDiagram()} disabled={creating}>
          {creating ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
          {creating ? "Creating…" : "New diagram"}
        </Button>
      </div>

      {/* Quota bar */}
      {quota && (
        <div className="mt-6 flex items-center gap-4 rounded-lg border border-border bg-secondary/30 px-4 py-3 text-sm">
          <span className="font-mono text-xs text-muted-foreground">
            {quota.count} / {quota.limit} diagrams
          </span>
          <div className="flex-1 h-1.5 overflow-hidden rounded-full bg-secondary">
            <div
              className={`h-full rounded-full transition-all ${quota.count >= quota.limit ? "bg-amber-500" : "bg-accent"}`}
              style={{ width: `${Math.min(100, (quota.count / Math.max(1, quota.limit)) * 100)}%` }}
            />
          </div>
          {quota.watermark && (
            <span className="text-xs text-amber-500">Watermark active</span>
          )}
          {quota.count >= quota.limit && (
            <Button size="sm" variant="outline" onClick={() => void navigate({ to: "/pricing" })}>
              Upgrade
            </Button>
          )}
        </div>
      )}

      {error && (
        <div className="mt-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {/* Diagram grid */}
      <div className="mt-8">
        {fetching ? (
          <BrandLoader className="py-20" messages={["Loading your diagrams…", "Almost there…"]} />
        ) : diagrams.length === 0 ? (
          <EmptyState scene="diagrams" title="No diagrams yet"
            action={<Button onClick={() => void createDiagram()} disabled={creating}><Plus size={14} /> Create your first diagram</Button>}>
            Sketch flows, architectures and ideas on an infinite canvas.
          </EmptyState>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {diagrams.map(d => (
              <div
                key={d.id}
                className="group relative rounded-2xl border border-border bg-card p-5 transition-all hover:border-accent/50 hover:shadow-lg"
              >
                <Link to="/diagram/$id" params={{ id: d.id }} className="block">
                  <div className="mb-3 flex items-start gap-3 pr-6">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-accent"><Workflow size={18} /></span>
                    <div className="min-w-0">
                      <h3 className="truncate font-display text-lg font-semibold">{d.title || "Untitled"}</h3>
                      <p className="text-xs text-muted-foreground">{d.node_count} {d.node_count === 1 ? 'shape' : 'shapes'} · updated {formatDate(d.updated_at)}</p>
                    </div>
                  </div>
                  {d.share_enabled && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-600"><Share2 size={11} /> Shared link on</span>}
                </Link>
                <button
                  onClick={(e) => { e.preventDefault(); void deleteDiagram(d.id); }}
                  className="absolute right-3 top-3 rounded-lg p-2 text-muted-foreground opacity-0 transition-all hover:bg-destructive/10 hover:text-destructive group-hover:opacity-100"
                  title="Delete diagram"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </StudioShell>
  );
}

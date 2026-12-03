import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { SecretsGuide } from "@/components/secrets/SecretsGuide";
import { PageLoader } from "@/components/loading/BrandLoader";
import { EmptyState } from '@/components/svg';
import { useEffect, useState } from "react";
import {
  Check,
  Eye,
  EyeOff,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { StudioShell } from "@/components/StudioShell";

export const Route = createFileRoute("/secrets")({ component: SecretsPage });

// ── Types ─────────────────────────────────────────────────────────────────
interface Secret {
  id: string;
  name: string;
  note: string | null;
  updated_at: string;
}

// ── Helpers ───────────────────────────────────────────────────────────────
async function apiFetch<T>(path: string, opts?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(opts?.headers ?? {}) },
    ...opts,
  });
  return res.json() as Promise<T>;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

// ── Add / Edit form ───────────────────────────────────────────────────────
interface SecretFormProps {
  initial?: { name: string; value: string; note: string };
  onSave: (data: { name: string; value: string; note: string }) => Promise<void>;
  onCancel: () => void;
  saving: boolean;
  error: string | null;
  isEdit?: boolean;
}

function SecretForm({ initial, onSave, onCancel, saving, error, isEdit }: SecretFormProps) {
  const [name, setName] = useState(initial?.name ?? "");
  const [value, setValue] = useState(initial?.value ?? "");
  const [note, setNote] = useState(initial?.note ?? "");
  const [showVal, setShowVal] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSave({ name, value, note });
  };

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className="space-y-4 rounded-2xl border border-accent/30 bg-accent/5 p-5"
    >
      <div>
        <label className="text-sm font-medium">Name</label>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          disabled={isEdit}
          placeholder="MY_API_KEY"
          pattern="[A-Za-z0-9_\-]+"
          title="Letters, numbers, underscores, and hyphens only"
          className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 font-mono text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/30 disabled:bg-secondary disabled:text-muted-foreground"
        />
        {!isEdit && (
          <p className="mt-1 text-xs text-muted-foreground">
            Use UPPER_SNAKE_CASE. Letters, numbers, underscores, hyphens.
          </p>
        )}
      </div>
      <div>
        <label className="text-sm font-medium">Value</label>
        <div className="relative mt-1.5">
          <input
            type={showVal ? "text" : "password"}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            required={!isEdit}
            placeholder={isEdit ? "Leave blank to keep current value" : "sk-…"}
            autoComplete="off"
            className="w-full rounded-lg border border-input bg-background px-3 py-2.5 pr-10 font-mono text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/30"
          />
          <button
            type="button"
            onClick={() => setShowVal((v) => !v)}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            aria-label={showVal ? "Hide value" : "Show value"}
          >
            {showVal ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
        </div>
      </div>
      <div>
        <label className="text-sm font-medium">Note <span className="text-muted-foreground">(optional)</span></label>
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={200}
          placeholder="What is this key for?"
          className="mt-1.5 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/30"
        />
      </div>

      {error && (
        <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}

      <div className="flex gap-2">
        <Button type="submit" disabled={saving} className="gap-2">
          {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
          {saving ? "Saving…" : isEdit ? "Update secret" : "Add secret"}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

// ── Secret row ────────────────────────────────────────────────────────────
interface SecretRowProps {
  secret: Secret;
  onDelete: (id: string) => void;
  onEditStart: (secret: Secret) => void;
}

function SecretRow({ secret, onDelete, onEditStart }: SecretRowProps) {
  const [revealed, setRevealed] = useState<string | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const reveal = async () => {
    if (revealed) {
      setRevealed(null);
      return;
    }
    setRevealing(true);
    try {
      const res = await apiFetch<{ value: string }>(`/api/secrets/${secret.id}/value`);
      setRevealed(res.value ?? null);
      // Auto-hide after 30 seconds
      setTimeout(() => setRevealed(null), 30_000);
    } catch {
      // ignore
    } finally {
      setRevealing(false);
    }
  };

  return (
    <div className="rounded-2xl border border-border bg-card p-5 transition-all hover:border-border/80">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-semibold">{secret.name}</span>
            <span className="text-xs text-muted-foreground">Updated {formatDate(secret.updated_at)}</span>
          </div>
          {secret.note && (
            <p className="mt-1 text-sm text-muted-foreground">{secret.note}</p>
          )}

          {/* Revealed value */}
          {revealed !== null ? (
            <div className="mt-3 flex items-center gap-2">
              <code className="max-w-xs overflow-x-auto rounded bg-secondary px-3 py-1.5 font-mono text-sm">
                {revealed}
              </code>
              <button
                onClick={() => setRevealed(null)}
                className="text-muted-foreground hover:text-foreground"
                aria-label="Hide"
              >
                <X size={14} />
              </button>
              <span className="text-xs text-muted-foreground">Auto-hides in 30s</span>
            </div>
          ) : (
            <div className="mt-3 flex items-center gap-1">
              <span className="font-mono text-sm text-muted-foreground tracking-widest">••••••••••••</span>
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void reveal()}
            disabled={revealing}
            className="gap-1.5 text-xs"
            aria-label={revealed ? "Hide value" : "Reveal value"}
          >
            {revealing ? (
              <Loader2 size={13} className="animate-spin" />
            ) : revealed ? (
              <EyeOff size={13} />
            ) : (
              <Eye size={13} />
            )}
            {revealed ? "Hide" : "Reveal"}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onEditStart(secret)}
            aria-label="Edit secret"
          >
            <Pencil size={13} />
          </Button>
          {confirmDelete ? (
            <div className="flex items-center gap-1">
              <Button
                variant="destructive"
                size="sm"
                onClick={() => onDelete(secret.id)}
                className="h-7 text-xs"
              >
                Confirm
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setConfirmDelete(false)}
                className="h-7"
              >
                <X size={13} />
              </Button>
            </div>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setConfirmDelete(true)}
              className="text-muted-foreground hover:text-destructive"
              aria-label="Delete secret"
            >
              <Trash2 size={13} />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────
function SecretsPage() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();

  const [secrets, setSecrets] = useState<Secret[]>([]);
  const [fetching, setFetching] = useState(true);

  // Add form
  const [showAdd, setShowAdd] = useState(false);
  const [addSaving, setAddSaving] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  // Edit form
  const [editSecret, setEditSecret] = useState<Secret | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !user) void navigate({ to: "/login" });
    document.title = "Secrets — Biswa Artifacts";
  }, [user, loading, navigate]);

  const loadSecrets = async () => {
    try {
      const data = await apiFetch<{ secrets?: Secret[] }>("/api/secrets");
      setSecrets(data.secrets ?? []);
    } catch {
      // ignore
    } finally {
      setFetching(false);
    }
  };

  useEffect(() => {
    if (!user) return;
    void loadSecrets();
  }, [user]);

  const handleAdd = async ({ name, value, note }: { name: string; value: string; note: string }) => {
    setAddSaving(true);
    setAddError(null);
    try {
      const res = await apiFetch<{ error?: string; id?: string }>("/api/secrets", {
        method: "POST",
        body: JSON.stringify({ name, value, note }),
      });
      if (res.error) {
        setAddError(res.error);
      } else {
        setShowAdd(false);
        await loadSecrets();
      }
    } catch {
      setAddError("Failed to save secret. Please try again.");
    } finally {
      setAddSaving(false);
    }
  };

  const handleEdit = async ({ name: _, value, note }: { name: string; value: string; note: string }) => {
    if (!editSecret) return;
    setEditSaving(true);
    setEditError(null);
    try {
      const body: Record<string, string> = { note };
      if (value) body.value = value;
      const res = await apiFetch<{ error?: string }>(`/api/secrets/${editSecret.id}`, {
        method: "PUT",
        body: JSON.stringify(body),
      });
      if (res.error) {
        setEditError(res.error);
      } else {
        setEditSecret(null);
        await loadSecrets();
      }
    } catch {
      setEditError("Failed to update secret. Please try again.");
    } finally {
      setEditSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiFetch(`/api/secrets/${id}`, { method: "DELETE" });
      setSecrets((prev) => prev.filter((s) => s.id !== id));
    } catch {
      // ignore
    }
  };

  if (loading || !user) return <PageLoader />;

  return (
    <StudioShell view="secrets">
      <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-semibold sm:text-4xl">Secrets</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Store API keys, tokens, and passwords securely. Values are encrypted with AES-256-GCM.
          </p>
        </div>
        {!showAdd && !editSecret && (
          <Button onClick={() => setShowAdd(true)} className="shrink-0 gap-2">
            <Plus size={15} />
            Add secret
          </Button>
        )}
      </div>

      {/* Add form */}
      {showAdd && (
        <div className="mt-6">
          <SecretForm
            onSave={handleAdd}
            onCancel={() => { setShowAdd(false); setAddError(null); }}
            saving={addSaving}
            error={addError}
          />
        </div>
      )}

      {/* List */}
      <div className="mt-8 space-y-3">
        {fetching ? (
          <>
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="animate-pulse rounded-2xl border border-border bg-card p-5">
                <div className="mb-2 h-4 w-40 rounded bg-secondary" />
                <div className="h-3 w-24 rounded bg-secondary" />
              </div>
            ))}
          </>
        ) : secrets.length === 0 && !showAdd ? (
          <EmptyState scene="secrets" title="No secrets yet"
            action={<Button onClick={() => setShowAdd(true)} className="gap-2"><Plus size={15} /> Add your first secret</Button>}>
            Store API keys, tokens and passwords. Values are encrypted with AES-256-GCM.
          </EmptyState>
        ) : (
          secrets.map((s) =>
            editSecret?.id === s.id ? (
              <div key={s.id} className="mt-2">
                <SecretForm
                  initial={{ name: s.name, value: "", note: s.note ?? "" }}
                  onSave={handleEdit}
                  onCancel={() => { setEditSecret(null); setEditError(null); }}
                  saving={editSaving}
                  error={editError}
                  isEdit
                />
              </div>
            ) : (
              <SecretRow
                key={s.id}
                secret={s}
                onDelete={(id) => void handleDelete(id)}
                onEditStart={(sec) => { setEditSecret(sec); setShowAdd(false); }}
              />
            )
          )
        )}
      </div>

      <SecretsGuide />
    </StudioShell>
  );
}

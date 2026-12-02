import { useEffect, useState } from 'react';
import { Loader2, Trash2 } from 'lucide-react';
import { NOTE_TEMPLATES } from '@shared/note-templates.mjs';
import { request, errorMessage } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { paperStyles, readStyle } from '@/lib/note-style';

export type OwnTemplate = { id: string; name: string; body: string; page_style: unknown; created_at: string };
type Choice = { key: string; name: string; description: string; body: string; style: unknown; own?: boolean };

function Thumb({ choice }: { choice: Choice }) {
  const look = paperStyles(readStyle(choice.style));
  const lines = choice.body.split('\n').filter(l => l.trim()).slice(0, 5);
  return (
    <div className="relative h-24 overflow-hidden rounded-md border border-border" style={{ ...look.paper, maxWidth: undefined }} aria-hidden="true">
      {look.bg && <div style={look.bg} />}
      <div className="relative space-y-0.5 p-2 text-[8px] leading-tight">
        {lines.length ? lines.map((l, i) => <p key={i} className={l.startsWith('#') ? 'font-semibold text-[9px]' : 'opacity-70'}>{l.replace(/^#+\s*/, '').slice(0, 40)}</p>)
          : <p className="opacity-50">Empty page</p>}
      </div>
    </div>
  );
}

/** Pick a template (built-in or your own) and a title for a new notebook. */
export function TemplatePicker({ open, busy, onClose, onCreate }: {
  open: boolean; busy: boolean; onClose: () => void;
  onCreate: (title: string, template: string) => void;
}) {
  const [own, setOwn] = useState<OwnTemplate[] | null>(null);
  const [selected, setSelected] = useState('blank');
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setSelected('blank'); setTitle(''); setError('');
    request<{ templates: OwnTemplate[] }>('/api/notes/templates').then(r => setOwn(r.templates)).catch(() => setOwn([]));
  }, [open]);

  const choices: Choice[] = [
    ...NOTE_TEMPLATES.map(t => ({ ...t })),
    ...(own ?? []).map(t => ({ key: t.id, name: t.name, description: 'Your template', body: t.body, style: t.page_style, own: true })),
  ];
  const chosen = choices.find(c => c.key === selected);

  return (
    <Dialog open={open} onOpenChange={o => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New notebook</DialogTitle>
          <DialogDescription>Start from a template. You can change the text and page style later.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={e => {
          e.preventDefault();
          onCreate(title.trim() || (chosen && chosen.key !== 'blank' ? chosen.name : 'Untitled notebook'), selected);
        }}>
          <label className="block text-xs font-medium">Title
            <input autoFocus maxLength={200} value={title} onChange={e => setTitle(e.target.value)} placeholder={chosen && chosen.key !== 'blank' ? chosen.name : 'Untitled notebook'}
              className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-base outline-none focus:border-accent sm:text-sm" />
          </label>
          <div role="radiogroup" aria-label="Template" className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {choices.map(c => (
              <div key={c.key} className="relative">
                <button type="button" role="radio" aria-checked={selected === c.key} onClick={() => setSelected(c.key)}
                  onDoubleClick={() => onCreate(title.trim() || (c.key !== 'blank' ? c.name : 'Untitled notebook'), c.key)}
                  className="w-full rounded-lg border border-border p-2 text-left ring-accent transition-colors hover:bg-secondary/50 aria-checked:ring-2">
                  <Thumb choice={c} />
                  <span className="mt-2 block truncate text-sm font-medium">{c.name}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">{c.description}</span>
                </button>
                {c.own && (
                  <button type="button" title="Delete template" aria-label={`Delete template ${c.name}`}
                    className="absolute right-3 top-3 rounded bg-background/90 p-1 text-muted-foreground shadow hover:text-destructive"
                    onClick={() => {
                      if (!window.confirm(`Delete the template “${c.name}”? Notebooks made from it stay as they are.`)) return;
                      request(`/api/notes/templates/${c.key}`, { method: 'DELETE' })
                        .then(() => { setOwn(list => (list ?? []).filter(t => t.id !== c.key)); if (selected === c.key) setSelected('blank'); })
                        .catch(err => setError(errorMessage(err)));
                    }}>
                    <Trash2 size={12} />
                  </button>
                )}
              </div>
            ))}
            {own === null && <p className="col-span-full flex items-center gap-2 text-xs text-muted-foreground"><Loader2 size={12} className="animate-spin" /> Loading your templates</p>}
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button disabled={busy}>{busy && <Loader2 size={14} className="animate-spin" />} Create notebook</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

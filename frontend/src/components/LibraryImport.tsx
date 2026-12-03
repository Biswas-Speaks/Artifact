import { useState } from 'react';
import { request, errorMessage } from '@/lib/api';
import { Button } from '@/components/ui/button';

/**
 * Admin → Library: paste the JSON an AI wrote (see docs/LIBRARY-PROMPT.md) and
 * turn it into posts. One post opens in the normal form for review; several can
 * be saved as drafts in one go. The server still validates every field.
 */

export type LibraryPost = { id?: string; title: string; slug: string; excerpt: string; banner_url: string; html_content: string; tags: string[];
  published: boolean; category: string; content_format: 'markdown' | 'html'; demo_url: string };

const CATEGORIES = ['guide', 'tutorial', 'integration', 'ideas', 'news'];
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const slugify = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '');

/** Finds the JSON in an AI answer: accepts ```json fences, text around it, one object or an array. */
export function parseAiJson(text: string): unknown[] {
  let t = text.trim().replace(/^﻿/, '');
  // Only a fence on its own line wraps the JSON; ``` inside html_content sits mid-line in a JSON string.
  if (!/^[[{]/.test(t)) {
    const fence = t.match(/^[ \t]*```[a-z]*[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```[ \t]*$/im);
    if (fence) t = fence[1].trim();
  }
  const start = t.search(/[[{]/);
  if (start < 0) throw new Error('No JSON found. Paste the AI answer that starts with [ or {.');
  const end = Math.max(t.lastIndexOf(']'), t.lastIndexOf('}'));
  const data: unknown = JSON.parse(t.slice(start, end + 1));
  const list = Array.isArray(data) ? data : (data && typeof data === 'object' && Array.isArray((data as { posts?: unknown }).posts)) ? (data as { posts: unknown[] }).posts : [data];
  if (!list.length) throw new Error('The JSON has no posts in it.');
  return list;
}

/** Maps one AI object onto the Library fields (also accepts body/content/markdown and tags as text). */
export function toPost(raw: unknown): LibraryPost {
  if (!raw || typeof raw !== 'object') throw new Error('Each post must be a JSON object.');
  const o = raw as Record<string, unknown>;
  const title = str(o.title);
  const tags = Array.isArray(o.tags) ? o.tags.map(str) : str(o.tags).split(',');
  const category = str(o.category).toLowerCase();
  const format = str(o.content_format).toLowerCase();
  return {
    title,
    slug: slugify(str(o.slug) || title),
    excerpt: str(o.excerpt ?? o.summary ?? o.description),
    banner_url: str(o.banner_url),
    demo_url: str(o.demo_url),
    html_content: str(o.html_content ?? o.body ?? o.content ?? o.markdown),
    tags: tags.map(t => t.trim().toLowerCase().replace(/\s+/g, '-')).filter(Boolean).slice(0, 20),
    category: CATEGORIES.includes(category) ? category : 'guide',
    content_format: format === 'html' ? 'html' : 'markdown',
    published: false, // always a draft first; publish after reading it
  };
}

type Row = { post: LibraryPost; status?: 'saved' | 'error'; message?: string };

export function LibraryImport({ onOpen, onSaved, onClose }: { onOpen: (p: LibraryPost) => void; onSaved: () => void; onClose: () => void }) {
  const [text, setText] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const read = () => {
    setError(''); setRows([]);
    try {
      const posts = parseAiJson(text).map(toPost);
      if (posts.length === 1) { onOpen(posts[0]); return; }
      setRows(posts.map(post => ({ post })));
    } catch (e) {
      setError(e instanceof SyntaxError ? `That isn't valid JSON (${e.message}). Ask the AI to "return only valid JSON" and paste again.` : errorMessage(e));
    }
  };

  const saveAll = async () => {
    setSaving(true);
    const next = [...rows];
    for (let i = 0; i < next.length; i++) {
      if (next[i].status === 'saved') continue;
      const p = next[i].post;
      try {
        await request('/api/library', { method: 'POST', body: JSON.stringify({ ...p, banner_url: p.banner_url || null, demo_url: p.demo_url || null }) });
        next[i] = { ...next[i], status: 'saved', message: undefined };
      } catch (e) {
        next[i] = { ...next[i], status: 'error', message: errorMessage(e) };
      }
      setRows([...next]);
    }
    setSaving(false);
    onSaved();
  };

  const left = rows.filter(r => r.status !== 'saved').length;

  return (
    <div className="space-y-3 rounded-xl border p-4">
      <div>
        <h3 className="font-semibold">Paste JSON from AI</h3>
        <p className="text-sm text-muted-foreground">
          Paste the whole answer (code fences are fine). One post opens in the form so you can check it; several can be saved as drafts at once.
          Posts are never published from here.
        </p>
      </div>
      <textarea aria-label="AI JSON" rows={10} value={text} onChange={e => setText(e.target.value)}
        placeholder='[ { "title": "…", "slug": "…", "category": "tutorial", "excerpt": "…", "tags": ["…"], "content_format": "markdown", "html_content": "…" } ]'
        className="w-full rounded border bg-background p-2 font-mono text-xs" />
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={read} disabled={!text.trim()}>Read JSON</Button>
        <Button type="button" variant="outline" onClick={onClose}>Close</Button>
      </div>

      {rows.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-medium">{rows.length} posts found</p>
          {rows.map((r, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2 rounded border p-2 text-sm">
              <span className="min-w-0 flex-1">
                <span className="font-medium">{r.post.title || '(no title)'}</span>
                <span className="text-muted-foreground"> · {r.post.category} · /library/{r.post.slug || '?'}</span>
                {r.status === 'saved' && <span className="ml-2 text-emerald-600">Saved as draft</span>}
                {r.status === 'error' && <span className="ml-2 text-destructive">{r.message}</span>}
              </span>
              {r.status !== 'saved' && <Button type="button" size="sm" variant="outline" onClick={() => onOpen(r.post)}>Open in form</Button>}
            </div>
          ))}
          {left > 0 && <Button type="button" onClick={() => void saveAll()} disabled={saving}>{saving ? 'Saving…' : `Save ${left} as drafts`}</Button>}
        </div>
      )}
    </div>
  );
}

/**
 * Embedded AFFiNE (BlockSuite 0.19) rich editor for notebooks.
 *
 * This module is large (~6 MB) and is only loaded through a dynamic import
 * when someone opens the Rich editor tab. Notebooks are persisted as Markdown:
 * the editor imports the stored Markdown into a BlockSuite doc and exports it
 * back to Markdown on every change, so the API, public pages and MCP tools are
 * unaffected by which editor was used.
 *
 * AFFiNE / BlockSuite © toeverything, licensed MPL-2.0.
 */
import { effects as blocksEffects } from '@blocksuite/blocks/effects';
import { effects as presetsEffects } from '@blocksuite/presets/effects';
import { AffineSchemas, MarkdownAdapter } from '@blocksuite/blocks';
import { AffineEditorContainer } from '@blocksuite/presets';
import { DocCollection, Job, Schema, type Doc } from '@blocksuite/store';
import '@toeverything/theme/style.css';

let registered = false;
function register() {
  if (registered) return;
  blocksEffects();
  presetsEffects();
  registered = true;
}

export interface RichEditorHandle {
  /** Current content as Markdown. */
  getMarkdown(): Promise<string>;
  setReadonly(readonly: boolean): void;
  destroy(): void;
}

const schema = () => new Schema().register(AffineSchemas);

async function markdownToDoc(collection: DocCollection, markdown: string): Promise<Doc> {
  const job = new Job({ collection });
  const snapshot = await new MarkdownAdapter(job).toDocSnapshot({ file: markdown, assets: job.assetsManager });
  const doc = await job.snapshotToDoc(snapshot);
  if (!doc) throw new Error('Could not open this notebook in the rich editor');
  return doc;
}

async function docToMarkdown(doc: Doc): Promise<string> {
  const job = new Job({ collection: doc.collection });
  const snapshot = job.docToSnapshot(doc);
  if (!snapshot) return '';
  const { file } = await new MarkdownAdapter(job).fromDocSnapshot({ snapshot, assets: job.assetsManager });
  // The editor's page title is hidden (notebooks have their own title field),
  // but BlockSuite still exports it as a leading H1 — strip it.
  return file.replace(/^# [^\n]*\n\n?/, '').replace(/\n+$/, '\n');
}

/**
 * Mount the editor into `host`. `onChange` receives Markdown after user edits
 * (debounced); the initial import never triggers it.
 */
export async function mountRichEditor(
  host: HTMLElement,
  markdown: string,
  onChange: (markdown: string) => void,
): Promise<RichEditorHandle> {
  register();
  const collection = new DocCollection({ schema: schema() });
  collection.meta.initialize();
  const doc = await markdownToDoc(collection, markdown || '\n');

  const editor = new AffineEditorContainer();
  editor.doc = doc;
  editor.classList.add('biswa-affine');
  host.replaceChildren(editor);

  let baseline = await docToMarkdown(doc);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const subscription = doc.slots.blockUpdated.on(() => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const next = await docToMarkdown(doc);
      if (next !== baseline) { baseline = next; onChange(next); }
    }, 300);
  });

  return {
    getMarkdown: () => docToMarkdown(doc),
    setReadonly(readonly) { doc.awarenessStore.setReadonly(doc.blockCollection, readonly); },
    destroy() {
      clearTimeout(timer);
      subscription.dispose();
      editor.remove();
      collection.removeDoc(doc.id);
    },
  };
}
